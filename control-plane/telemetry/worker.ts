/**
 * SahelFlow Automatic Error & Crash Telemetry Intake Worker.
 *
 * Receives privacy-scrubbed error batches from Desktop (Next.js client/server,
 * Tauri Rust shell, WhatsApp sidecar) and Cloudflare Workers, deduplicates them
 * into grouped issues in D1, and sends ONE instant webhook alert whenever a
 * brand-new bug appears or a previously resolved bug regresses on a newer build.
 */

type D1Result<T> = { results?: T[]; success: boolean; meta?: { changes?: number } };
type D1Statement = {
  bind: (...values: unknown[]) => D1Statement;
  first: <T>() => Promise<T | null>;
  all: <T>() => Promise<D1Result<T>>;
  run: () => Promise<D1Result<unknown>>;
};
type D1Database = {
  prepare: (query: string) => D1Statement;
  batch?: (statements: D1Statement[]) => Promise<unknown[]>;
};

export interface TelemetryExecutionContext {
  waitUntil: (promise: Promise<unknown>) => void;
}

export interface TelemetryWorkerEnvironment {
  DB: D1Database;
  TELEMETRY_ADMIN_TOKEN?: string;
  /** Optional lightweight client attestation key checked on POST /v1/events when configured. */
  TELEMETRY_CLIENT_TOKEN?: string;
  ALERT_WEBHOOK_URL?: string;
  TELEMETRY_RATE_LIMITER?: {
    limit: (input: { key: string }) => Promise<{ success: boolean }>;
  };
  TELEMETRY_ALERT_RATE_LIMITER?: {
    limit: (input: { key: string }) => Promise<{ success: boolean }>;
  };
}

const VALID_LAYERS = new Set(["client", "server", "sidecar", "native", "worker"]);
const MAX_BODY_BYTES = 64 * 1024;
const MAX_EVENTS_PER_BATCH = 25;
const RETENTION_DAYS = 30;

interface IncomingEvent {
  fingerprint: string;
  layer: "client" | "server" | "sidecar" | "native" | "worker";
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

interface ExistingIssue {
  fingerprint: string;
  status: "open" | "resolved" | "ignored";
  resolved_in_version: string | null;
  occurrence_count: number;
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Stream-bounded UTF-8 reader: aborts at maxBytes before buffering into Worker memory (P1-22). */
async function readBoundedText(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; response: Response }> {
  const tooLarge = () => ({ ok: false as const, response: json({ error: "payload_too_large" }, 413) });
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) return tooLarge();
  if (!request.body) {
    const text = await request.text();
    if (!text || new TextEncoder().encode(text).byteLength > maxBytes) return tooLarge();
    return { ok: true, text };
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return tooLarge();
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(out) };
}

/** Server-side PII & secret scrubber before persistence or alerting (P1-22). */
export function scrubTelemetryText(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi, "Bearer [REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}\b/g, "[REDACTED_JWT]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]")
    .replace(/(?:\+213|00213|\b0)[\s.-]?[567](?:[\s.-]?\d){8}\b/g, "[REDACTED_PHONE]")
    .replace(/[A-Za-z]:\\Users\\[^\\\s"':)]+/gi, "C:\\Users\\[USER]")
    .replace(/\/(?:Users|home)\/[^/\s"':)]+/g, "/[USER]");
}

function sanitizeAlertText(raw: string): string {
  return scrubTelemetryText(raw)
    .replace(/@(everyone|here)/gi, "@\u200b$1")
    .replace(/<([@#&!][^>]+)>/g, "<\u200b$1>")
    .replace(/`/g, "'");
}

function clampString(value: unknown, maxLen: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
}

function parseEvent(raw: unknown): IncomingEvent | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const fingerprint = clampString(row.fingerprint, 32);
  const layer = clampString(row.layer, 16);
  const errorName = clampString(row.errorName, 80);
  const rawMessage = clampString(row.message, 500);
  const message = rawMessage ? scrubTelemetryText(rawMessage) : null;
  const appVersion = clampString(row.appVersion, 64);
  const platform = clampString(row.platform, 64);
  const occurredAt = clampString(row.occurredAt, 40) ?? new Date().toISOString();

  if (
    !fingerprint ||
    !/^[0-9a-f]{8,32}$/i.test(fingerprint) ||
    !layer ||
    !VALID_LAYERS.has(layer) ||
    !errorName ||
    !message ||
    !appVersion ||
    !platform
  ) {
    return null;
  }

  const rawStack = clampString(row.stack, 4_000);
  const stack = rawStack ? scrubTelemetryText(rawStack) : undefined;
  const rawRoute = clampString(row.route, 200);
  const route = rawRoute ? scrubTelemetryText(rawRoute) : undefined;
  const code = clampString(row.code, 80) ?? undefined;
  const locale = clampString(row.locale, 16) ?? undefined;
  const installationHash = clampString(row.installationHash, 32) ?? undefined;

  let extra: Record<string, string | number | boolean | null> | undefined;
  if (row.extra && typeof row.extra === "object" && !Array.isArray(row.extra)) {
    const clean: Record<string, string | number | boolean | null> = {};
    let count = 0;
    for (const [key, val] of Object.entries(row.extra as Record<string, unknown>)) {
      if (count >= 16) break;
      if (typeof val === "string" || typeof val === "number" || typeof val === "boolean" || val === null) {
        clean[key.slice(0, 64)] = typeof val === "string" ? scrubTelemetryText(val.slice(0, 200)) : val;
        count += 1;
      }
    }
    if (count > 0) extra = clean;
  }

  return {
    fingerprint: fingerprint.toLowerCase(),
    layer: layer as IncomingEvent["layer"],
    errorName,
    message,
    ...(stack ? { stack } : {}),
    ...(route ? { route } : {}),
    ...(code ? { code } : {}),
    ...(locale ? { locale } : {}),
    appVersion,
    platform,
    ...(installationHash ? { installationHash } : {}),
    occurredAt,
    ...(extra ? { extra } : {}),
  };
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function isAdminAuthorized(request: Request, env: TelemetryWorkerEnvironment): boolean {
  const expected = env.TELEMETRY_ADMIN_TOKEN?.trim();
  if (!expected || expected.length < 16) return false;
  const auth = request.headers.get("Authorization")?.trim() ?? "";
  if (!auth.startsWith("Bearer ")) return false;
  return constantTimeEquals(auth.slice(7).trim(), expected);
}

async function sendAlertWebhook(
  webhookUrl: string,
  event: IncomingEvent,
  kind: "new" | "regression",
): Promise<void> {
  const title =
    kind === "regression"
      ? `[REGRESSION] SahelFlow ${sanitizeAlertText(event.appVersion)} (${event.layer})`
      : `[NEW BUG] SahelFlow ${sanitizeAlertText(event.appVersion)} (${event.layer})`;
  const text = [
    `**${title}**`,
    `\`${sanitizeAlertText(event.errorName)}\`: ${sanitizeAlertText(event.message)}`,
    event.route ? `Route: \`${sanitizeAlertText(event.route)}\`` : null,
    `Fingerprint: \`${event.fingerprint}\` · Platform: \`${sanitizeAlertText(event.platform)}\``,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Compatible with Discord (`content`, `allowed_mentions`) and Slack (`text`) webhooks (P1-22).
      body: JSON.stringify({
        content: text,
        text,
        allowed_mentions: { parse: [] },
      }),
      signal: AbortSignal.timeout(3_000),
    });
  } catch {
    // Alert delivery must never fail event ingestion.
  }
}

async function ingestEvents(
  request: Request,
  env: TelemetryWorkerEnvironment,
  ctx?: TelemetryExecutionContext,
): Promise<Response> {
  const expectedClientToken = env.TELEMETRY_CLIENT_TOKEN?.trim();
  if (expectedClientToken) {
    const provided = request.headers.get("X-SahelFlow-Telemetry-Key")?.trim() ?? "";
    if (!provided || !constantTimeEquals(provided, expectedClientToken)) {
      return json({ error: "unauthorized" }, 401);
    }
  }
  if (env.TELEMETRY_RATE_LIMITER) {
    const ip = request.headers.get("CF-Connecting-IP")?.trim() || "unknown";
    const limit = await env.TELEMETRY_RATE_LIMITER.limit({ key: `telemetry-ip:${ip}` });
    if (!limit.success) {
      return json({ error: "rate_limited" }, 429);
    }
  }

  const bounded = await readBoundedText(request, MAX_BODY_BYTES);
  if (!bounded.ok) return bounded.response;
  const rawText = bounded.text;

  let body: unknown;
  try {
    body = JSON.parse(rawText);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const rawList =
    body && typeof body === "object" && Array.isArray((body as { events?: unknown }).events)
      ? ((body as { events: unknown[] }).events).slice(0, MAX_EVENTS_PER_BATCH)
      : [body];

  const events = rawList.map(parseEvent).filter((e): e is IncomingEvent => e !== null);
  if (events.length === 0) {
    return json({ error: "no_valid_events" }, 400);
  }

  const alerts: Array<{ event: IncomingEvent; kind: "new" | "regression" }> = [];
  const seenInBatch = new Set<string>();
  const existingMap = new Map<string, ExistingIssue>();

  // Pre-read unique fingerprints to detect new bugs vs regressions cleanly.
  const uniqueFps = [...new Set(events.map((e) => e.fingerprint))];
  for (const fp of uniqueFps) {
    const row = await env.DB.prepare(
      "SELECT fingerprint, status, resolved_in_version, occurrence_count FROM telemetry_issue WHERE fingerprint = ?1",
    )
      .bind(fp)
      .first<ExistingIssue>();
    if (row) existingMap.set(fp, row);
  }

  // Atomic UPSERT + occurrence insert batched via DB.batch() (no duplicate-fingerprint 500 races, P1-22).
  const statements: D1Statement[] = [];
  for (const event of events) {
    const existing = existingMap.get(event.fingerprint);
    if (!existing && !seenInBatch.has(event.fingerprint)) {
      alerts.push({ event, kind: "new" });
    } else if (
      existing &&
      !seenInBatch.has(event.fingerprint) &&
      existing.status === "resolved" &&
      existing.resolved_in_version !== null &&
      existing.resolved_in_version !== event.appVersion
    ) {
      alerts.push({ event, kind: "regression" });
    }
    seenInBatch.add(event.fingerprint);

    statements.push(
      env.DB.prepare(
        `INSERT INTO telemetry_issue
          (fingerprint, layer, error_name, message, route, code, sample_stack,
           first_seen_at, last_seen_at, first_version, latest_version, occurrence_count, status)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9, ?9, 1, 'open')
         ON CONFLICT(fingerprint) DO UPDATE SET
           last_seen_at = excluded.last_seen_at,
           latest_version = excluded.latest_version,
           occurrence_count = telemetry_issue.occurrence_count + 1,
           status = CASE
             WHEN telemetry_issue.status = 'resolved'
              AND telemetry_issue.resolved_in_version IS NOT NULL
              AND telemetry_issue.resolved_in_version <> excluded.latest_version
             THEN 'open'
             ELSE telemetry_issue.status
           END,
           sample_stack = COALESCE(excluded.sample_stack, telemetry_issue.sample_stack)`,
      ).bind(
        event.fingerprint,
        event.layer,
        event.errorName,
        event.message,
        event.route ?? null,
        event.code ?? null,
        event.stack ?? null,
        event.occurredAt,
        event.appVersion,
      ),
    );
    statements.push(
      env.DB.prepare(
        `INSERT INTO telemetry_occurrence
          (id, fingerprint, app_version, platform, installation_hash, locale, extra_json, occurred_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      ).bind(
        `occ_${crypto.randomUUID().replace(/-/g, "")}`,
        event.fingerprint,
        event.appVersion,
        event.platform,
        event.installationHash ?? null,
        event.locale ?? null,
        event.extra ? JSON.stringify(event.extra) : null,
        event.occurredAt,
      ),
    );
  }

  if (typeof env.DB.batch === "function") {
    await env.DB.batch(statements);
  } else {
    for (const stmt of statements) await stmt.run();
  }

  if (env.ALERT_WEBHOOK_URL && alerts.length > 0) {
    const webhookUrl = env.ALERT_WEBHOOK_URL;
    const dispatchAlerts = async () => {
      for (const alert of alerts.slice(0, 3)) {
        if (env.TELEMETRY_ALERT_RATE_LIMITER) {
          const allowed = await env.TELEMETRY_ALERT_RATE_LIMITER.limit({ key: "telemetry-alerts-global" });
          if (!allowed.success) break;
        }
        await sendAlertWebhook(webhookUrl, alert.event, alert.kind);
      }
    };
    if (ctx) ctx.waitUntil(dispatchAlerts());
    else await dispatchAlerts();
  }

  return json({ accepted: events.length, alerted: alerts.length }, 202);
}

async function listIssues(request: Request, env: TelemetryWorkerEnvironment, url: URL): Promise<Response> {
  if (!isAdminAuthorized(request, env)) return json({ error: "unauthorized" }, 401);
  const status = url.searchParams.get("status") ?? "open";
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 50) || 50, 1), 100);
  const result = await env.DB.prepare(
    `SELECT fingerprint, layer, error_name, message, route, code, sample_stack,
            first_seen_at, last_seen_at, first_version, latest_version,
            occurrence_count, status, resolved_in_version
       FROM telemetry_issue
      WHERE status = ?1
      ORDER BY last_seen_at DESC
      LIMIT ?2`,
  )
    .bind(status, limit)
    .all();
  return json({ issues: result.results ?? [] });
}

async function resolveIssue(
  request: Request,
  env: TelemetryWorkerEnvironment,
  fingerprint: string,
): Promise<Response> {
  if (!isAdminAuthorized(request, env)) return json({ error: "unauthorized" }, 401);
  let version = "resolved";
  try {
    const body = (await request.json()) as { resolvedInVersion?: unknown };
    const parsed = clampString(body?.resolvedInVersion, 64);
    if (parsed) version = parsed;
  } catch {
    // Optional body.
  }
  await env.DB.prepare(
    `UPDATE telemetry_issue
        SET status = 'resolved', resolved_in_version = ?2
      WHERE fingerprint = ?1`,
  )
    .bind(fingerprint.toLowerCase(), version)
    .run();
  return json({ ok: true, fingerprint: fingerprint.toLowerCase(), resolvedInVersion: version });
}

export async function pruneOldOccurrences(env: TelemetryWorkerEnvironment): Promise<void> {
  await env.DB.prepare(
    `DELETE FROM telemetry_occurrence
      WHERE datetime(received_at) < datetime('now', ?1)`,
  )
    .bind(`-${RETENTION_DAYS} days`)
    .run();
  // Prune stale issues with no recent occurrences to prevent unbounded D1 growth (P1-22).
  await env.DB.prepare(
    `DELETE FROM telemetry_issue
      WHERE datetime(last_seen_at) < datetime('now', ?1)`,
  )
    .bind(`-${RETENTION_DAYS * 3} days`)
    .run();
}

export async function handleTelemetryRequest(
  request: Request,
  env: TelemetryWorkerEnvironment,
  ctx?: TelemetryExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/healthz") {
    try {
      await env.DB.prepare("SELECT fingerprint FROM telemetry_issue LIMIT 1").first();
      return json({ status: "ok" });
    } catch {
      return json({ status: "unavailable" }, 503);
    }
  }
  if (request.method === "POST" && url.pathname === "/v1/events") {
    return ingestEvents(request, env, ctx);
  }
  if (request.method === "GET" && url.pathname === "/v1/issues") {
    return listIssues(request, env, url);
  }
  const resolveMatch = /^\/v1\/issues\/([0-9a-f]{8,32})\/resolve$/i.exec(url.pathname);
  if (request.method === "POST" && resolveMatch?.[1]) {
    return resolveIssue(request, env, resolveMatch[1]);
  }
  return json({ error: "not_found" }, 404);
}

const telemetryWorker = {
  fetch: handleTelemetryRequest,
  scheduled: (_controller: unknown, env: TelemetryWorkerEnvironment) => pruneOldOccurrences(env),
};

export default telemetryWorker;
