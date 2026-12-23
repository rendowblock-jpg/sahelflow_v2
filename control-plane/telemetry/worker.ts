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
type D1Database = { prepare: (query: string) => D1Statement };

export type TelemetryWorkerEnvironment = {
  DB: D1Database;
  TELEMETRY_RATE_LIMITER?: {
    limit: (input: { key: string }) => Promise<{ success: boolean }>;
  };
  TELEMETRY_ADMIN_TOKEN?: string;
  ALERT_WEBHOOK_URL?: string;
};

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
    },
  });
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
  const message = clampString(row.message, 500);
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

  const stack = clampString(row.stack, 4_000) ?? undefined;
  const route = clampString(row.route, 200) ?? undefined;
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
        clean[key.slice(0, 64)] = typeof val === "string" ? val.slice(0, 200) : val;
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
      ? `[REGRESSION] SahelFlow ${event.appVersion} (${event.layer})`
      : `[NEW BUG] SahelFlow ${event.appVersion} (${event.layer})`;
  const text = [
    `**${title}**`,
    `\`${event.errorName}\`: ${event.message}`,
    event.route ? `Route: \`${event.route}\`` : null,
    `Fingerprint: \`${event.fingerprint}\` · Platform: \`${event.platform}\``,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Compatible with Discord (`content`) and Slack (`text`) webhooks.
      body: JSON.stringify({ content: text, text }),
      signal: AbortSignal.timeout(3_000),
    });
  } catch {
    // Alert delivery must never fail event ingestion.
  }
}

async function ingestEvents(
  request: Request,
  env: TelemetryWorkerEnvironment,
): Promise<Response> {
  if (env.TELEMETRY_RATE_LIMITER) {
    const ip = request.headers.get("CF-Connecting-IP")?.trim() || "unknown";
    const limit = await env.TELEMETRY_RATE_LIMITER.limit({ key: `telemetry-ip:${ip}` });
    if (!limit.success) {
      return json({ error: "rate_limited" }, 429);
    }
  }

  const rawText = await request.text();
  if (!rawText || rawText.length > MAX_BODY_BYTES) {
    return json({ error: "payload_too_large" }, 413);
  }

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

  for (const event of events) {
    const existing = await env.DB.prepare(
      "SELECT fingerprint, status, resolved_in_version, occurrence_count FROM telemetry_issue WHERE fingerprint = ?1",
    )
      .bind(event.fingerprint)
      .first<ExistingIssue>();

    if (!existing) {
      await env.DB.prepare(
        `INSERT INTO telemetry_issue
          (fingerprint, layer, error_name, message, route, code, sample_stack,
           first_seen_at, last_seen_at, first_version, latest_version, occurrence_count, status)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9, ?9, 1, 'open')`,
      )
        .bind(
          event.fingerprint,
          event.layer,
          event.errorName,
          event.message,
          event.route ?? null,
          event.code ?? null,
          event.stack ?? null,
          event.occurredAt,
          event.appVersion,
        )
        .run();
      alerts.push({ event, kind: "new" });
    } else {
      const isRegression =
        existing.status === "resolved" &&
        existing.resolved_in_version !== null &&
        existing.resolved_in_version !== event.appVersion;
      const nextStatus = isRegression ? "open" : existing.status;

      await env.DB.prepare(
        `UPDATE telemetry_issue
            SET last_seen_at = ?2,
                latest_version = ?3,
                occurrence_count = occurrence_count + 1,
                status = ?4,
                sample_stack = COALESCE(?5, sample_stack)
          WHERE fingerprint = ?1`,
      )
        .bind(
          event.fingerprint,
          event.occurredAt,
          event.appVersion,
          nextStatus,
          event.stack ?? null,
        )
        .run();

      if (isRegression) {
        alerts.push({ event, kind: "regression" });
      }
    }

    await env.DB.prepare(
      `INSERT INTO telemetry_occurrence
        (id, fingerprint, app_version, platform, installation_hash, locale, extra_json, occurred_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
    )
      .bind(
        `occ_${crypto.randomUUID().replace(/-/g, "")}`,
        event.fingerprint,
        event.appVersion,
        event.platform,
        event.installationHash ?? null,
        event.locale ?? null,
        event.extra ? JSON.stringify(event.extra) : null,
        event.occurredAt,
      )
      .run();
  }

  if (env.ALERT_WEBHOOK_URL && alerts.length > 0) {
    for (const alert of alerts.slice(0, 5)) {
      await sendAlertWebhook(env.ALERT_WEBHOOK_URL, alert.event, alert.kind);
    }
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
}

export async function handleTelemetryRequest(
  request: Request,
  env: TelemetryWorkerEnvironment,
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
    return ingestEvents(request, env);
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
