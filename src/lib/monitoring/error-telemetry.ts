import "server-only";

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { captureError } from "@/lib/monitoring/sentry";
import { redactError } from "@/lib/redact-pii";
import { replacePhoneNumbers } from "@/lib/phone-patterns";
import { dataRoot } from "@/lib/storage/data-root";
import { logger } from "@/lib/logger";

export type TelemetryLayer = "client" | "server" | "sidecar" | "native" | "worker";

export interface TelemetryErrorEvent {
  fingerprint: string;
  layer: TelemetryLayer;
  errorName: string;
  message: string;
  stack?: string;
  route?: string;
  code?: string;
  locale?: string;
  appVersion: string;
  platform: string;
  installationHash?: string;
  occurredAt: string;
  extra?: Record<string, string | number | boolean | null>;
}

const MAX_MESSAGE_LEN = 500;
const MAX_STACK_LEN = 4_000;
const MAX_QUEUED_EVENTS = 50;
const DEDUP_WINDOW_MS = 5 * 60 * 1000;
const INGEST_TIMEOUT_MS = 4_000;
const QUEUE_FILE = "telemetry-queue.json";

const SECRET_PATTERNS: readonly RegExp[] = [
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bgsk_[0-9A-Za-z_-]{16,}\b/g,
  /\bsk-[0-9A-Za-z_-]{16,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
];

const WINDOWS_USER_PATH = /([A-Za-z]:\\Users\\)([^\\\r\n]+)/gi;
const UNIX_USER_PATH = /(\/(?:home|Users)\/)([^/\r\n]+)/g;

const recentFingerprints = new Map<string, number>();
let flushInFlight = false;
let crashHooksInstalled = false;

export function scrubTelemetryText(raw: string, maxLen: number): string {
  let out = replacePhoneNumbers(raw, () => "[PHONE]");
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, "[REDACTED]");
  }
  out = out
    .replace(WINDOWS_USER_PATH, "$1[USER]")
    .replace(UNIX_USER_PATH, "$1[USER]")
    .trim();
  if (out.length > maxLen) {
    out = `${out.slice(0, maxLen - 1)}…`;
  }
  return out;
}

export function computeErrorFingerprint(input: {
  layer: TelemetryLayer;
  errorName: string;
  message: string;
  stack?: string;
  route?: string;
}): string {
  const normalizedMsg = input.message
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<uuid>")
    .replace(/\b\d{4,}\b/g, "<n>")
    .slice(0, 200);
  const topFrames = (input.stack ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("at ") && !line.includes("node:internal/"))
    .slice(0, 3)
    .map((line) => line.replace(/:\d+:\d+\)?$/, ""))
    .join("|");
  return createHash("sha256")
    .update(`${input.layer}\0${input.errorName}\0${input.route ?? ""}\0${normalizedMsg}\0${topFrames}`)
    .digest("hex")
    .slice(0, 16);
}

function appVersion(): string {
  return process.env.APP_VERSION || process.env.NEXT_PUBLIC_APP_VERSION || "1.0.0";
}

function installationHash(): string | undefined {
  const raw = process.env.SF_INSTALLATION_ID || process.env.SF_WORKSPACE_ID;
  if (!raw) return undefined;
  return createHash("sha256").update(`sf.telemetry.inst.v1\0${raw}`).digest("hex").slice(0, 16);
}

function telemetryIngestUrl(): string | null {
  const raw = process.env.SF_TELEMETRY_INGEST_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
      return null;
    }
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function queuePath(): string {
  return join(dataRoot(), "system", QUEUE_FILE);
}

function readQueue(): TelemetryErrorEvent[] {
  const path = queuePath();
  if (!existsSync(path)) return [];
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    return Array.isArray(parsed) ? (parsed as TelemetryErrorEvent[]).slice(-MAX_QUEUED_EVENTS) : [];
  } catch {
    return [];
  }
}

function writeQueue(events: TelemetryErrorEvent[]): void {
  try {
    const path = queuePath();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(events.slice(-MAX_QUEUED_EVENTS)), "utf8");
  } catch {
    // Best-effort offline buffer; never break caller.
  }
}

function isDuplicateRecent(fingerprint: string, nowMs: number): boolean {
  const last = recentFingerprints.get(fingerprint);
  if (last !== undefined && nowMs - last < DEDUP_WINDOW_MS) {
    return true;
  }
  recentFingerprints.set(fingerprint, nowMs);
  if (recentFingerprints.size > 200) {
    for (const [key, ts] of recentFingerprints) {
      if (nowMs - ts >= DEDUP_WINDOW_MS) recentFingerprints.delete(key);
    }
  }
  return false;
}

const SENSITIVE_EXTRA_KEY = /(?:pass|pin|token|secret|key|auth|cookie|phone|mobile|tel|email|address|customer)/i;

function sanitizeExtra(
  extra?: Record<string, unknown>,
): Record<string, string | number | boolean | null> | undefined {
  if (!extra) return undefined;
  const clean: Record<string, string | number | boolean | null> = {};
  let count = 0;
  for (const [key, value] of Object.entries(extra)) {
    if (count >= 16) break;
    if (SENSITIVE_EXTRA_KEY.test(key)) continue;
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      clean[key.slice(0, 64)] =
        typeof value === "string" ? scrubTelemetryText(value, 200) : value;
      count += 1;
    }
  }
  return count > 0 ? clean : undefined;
}

async function sendBatch(ingestUrl: string, events: TelemetryErrorEvent[]): Promise<boolean> {
  if (events.length === 0) return true;
  try {
    const endpoint = ingestUrl.endsWith("/v1/events") ? ingestUrl : `${ingestUrl}/v1/events`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-SahelFlow-Version": appVersion(),
      },
      body: JSON.stringify({ events }),
      cache: "no-store",
      signal: AbortSignal.timeout(INGEST_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function flushQueuedTelemetry(): Promise<number> {
  const ingestUrl = telemetryIngestUrl();
  if (!ingestUrl || flushInFlight) return 0;
  flushInFlight = true;
  try {
    const pending = readQueue();
    if (pending.length === 0) return 0;
    const sent = await sendBatch(ingestUrl, pending);
    if (sent) {
      writeQueue([]);
      return pending.length;
    }
    return 0;
  } finally {
    flushInFlight = false;
  }
}

export async function reportErrorEvent(input: {
  layer: TelemetryLayer;
  error: unknown;
  route?: string;
  code?: string;
  locale?: string;
  extra?: Record<string, unknown>;
}): Promise<TelemetryErrorEvent | null> {
  if (process.env.SF_TELEMETRY_DISABLED === "1") return null;

  try {
    const baseErr =
      input.error instanceof Error
        ? input.error
        : new Error(typeof input.error === "string" ? input.error : "Unexpected error");
    const redactedRaw = redactError(baseErr);
    const redactedErr = redactedRaw instanceof Error ? redactedRaw : baseErr;
    const errorName = scrubTelemetryText(redactedErr.name || "Error", 80);
    const message = scrubTelemetryText(redactedErr.message || "Unexpected error", MAX_MESSAGE_LEN);
    const stack = redactedErr.stack
      ? scrubTelemetryText(redactedErr.stack, MAX_STACK_LEN)
      : undefined;
    const route = input.route ? scrubTelemetryText(input.route, 200) : undefined;
    const fingerprint = computeErrorFingerprint({
      layer: input.layer,
      errorName,
      message,
      stack,
      route,
    });

    const nowMs = Date.now();
    if (isDuplicateRecent(fingerprint, nowMs)) {
      return null;
    }

    const sanitizedExtra = sanitizeExtra(input.extra);
    const event: TelemetryErrorEvent = {
      fingerprint,
      layer: input.layer,
      errorName,
      message,
      ...(stack ? { stack } : {}),
      ...(route ? { route } : {}),
      ...(input.code ? { code: scrubTelemetryText(input.code, 80) } : {}),
      ...(input.locale ? { locale: scrubTelemetryText(input.locale, 16) } : {}),
      appVersion: appVersion(),
      platform: `${process.platform}-${process.arch}`,
      ...(installationHash() ? { installationHash: installationHash() } : {}),
      occurredAt: new Date(nowMs).toISOString(),
      ...(sanitizedExtra ? { extra: sanitizedExtra } : {}),
    };

    // Sink 1: Sentry (no-op unless SENTRY_DSN is set).
    void captureError(redactedErr, {
      tags: {
        layer: event.layer,
        fingerprint: event.fingerprint,
        ...(event.code ? { code: event.code } : {}),
      },
      extra: {
        route: event.route,
        appVersion: event.appVersion,
        platform: event.platform,
        ...event.extra,
      },
    });

    // Sink 2: Self-hosted Cloudflare telemetry worker (with offline queue fallback).
    const ingestUrl = telemetryIngestUrl();
    if (ingestUrl) {
      const queued = readQueue();
      const batch = [...queued, event].slice(-MAX_QUEUED_EVENTS);
      const ok = await sendBatch(ingestUrl, batch);
      if (ok) {
        if (queued.length > 0) writeQueue([]);
      } else {
        writeQueue(batch);
      }
    }

    return event;
  } catch {
    return null;
  }
}

/**
 * Attach Node process crash listeners once so unhandled background-worker
 * rejections or fatal server exceptions are automatically scrubbed and reported.
 */
export function installServerCrashHooks(): void {
  if (crashHooksInstalled) return;
  crashHooksInstalled = true;

  process.on("unhandledRejection", (reason: unknown) => {
    logger.error("process.unhandledRejection", reason instanceof Error ? reason : undefined);
    void reportErrorEvent({
      layer: "server",
      error: reason,
      code: "UNHANDLED_REJECTION",
    });
  });

  process.on("uncaughtExceptionMonitor", (error: Error, origin: string) => {
    logger.error("process.uncaughtException", error, { origin });
    void reportErrorEvent({
      layer: "server",
      error,
      code: origin === "unhandledRejection" ? "UNHANDLED_REJECTION" : "UNCAUGHT_EXCEPTION",
    });
  });
}

export function resetTelemetryStateForTests(): void {
  recentFingerprints.clear();
  flushInFlight = false;
}
