import { describe, expect, it, vi } from "vitest";
import { handleTelemetryRequest, type TelemetryWorkerEnvironment } from "./worker";

interface IssueRow {
  fingerprint: string;
  layer: string;
  error_name: string;
  message: string;
  route: string | null;
  code: string | null;
  sample_stack: string | null;
  first_seen_at: string;
  last_seen_at: string;
  first_version: string;
  latest_version: string;
  occurrence_count: number;
  status: "open" | "resolved" | "ignored";
  resolved_in_version: string | null;
}

class MemoryTelemetryD1 {
  readonly issues = new Map<string, IssueRow>();
  readonly occurrences: Array<Record<string, unknown>> = [];

  prepare(query: string) {
    const normalized = query.replace(/\s+/g, " ").trim();
    const bind = (...values: unknown[]) => ({
      bind: (...next: unknown[]) => bind(...next),
      first: async <T>() => {
        if (normalized.startsWith("SELECT fingerprint, status")) {
          const row = this.issues.get(String(values[0]));
          return (row ?? null) as T | null;
        }
        return null as T | null;
      },
      all: async <T>() => {
        if (normalized.includes("FROM telemetry_issue")) {
          const status = String(values[0]);
          const results = [...this.issues.values()].filter((r) => r.status === status);
          return { results: results as T[], success: true };
        }
        return { results: [] as T[], success: true };
      },
      run: async () => {
        if (normalized.startsWith("INSERT INTO telemetry_issue")) {
          const [fp, layer, errorName, message, route, code, stack, seenAt, version] = values;
          const existing = this.issues.get(String(fp));
          if (existing && normalized.includes("ON CONFLICT(fingerprint) DO UPDATE")) {
            existing.last_seen_at = String(seenAt);
            existing.latest_version = String(version);
            existing.occurrence_count += 1;
            if (
              existing.status === "resolved" &&
              existing.resolved_in_version !== null &&
              existing.resolved_in_version !== String(version)
            ) {
              existing.status = "open";
            }
            if (stack) existing.sample_stack = String(stack);
          } else {
            this.issues.set(String(fp), {
              fingerprint: String(fp),
              layer: String(layer),
              error_name: String(errorName),
              message: String(message),
              route: route ? String(route) : null,
              code: code ? String(code) : null,
              sample_stack: stack ? String(stack) : null,
              first_seen_at: String(seenAt),
              last_seen_at: String(seenAt),
              first_version: String(version),
              latest_version: String(version),
              occurrence_count: 1,
              status: "open",
              resolved_in_version: null,
            });
          }
        } else if (normalized.startsWith("UPDATE telemetry_issue SET last_seen_at")) {
          const [fp, seenAt, version, status, stack] = values;
          const row = this.issues.get(String(fp));
          if (row) {
            row.last_seen_at = String(seenAt);
            row.latest_version = String(version);
            row.occurrence_count += 1;
            row.status = status as IssueRow["status"];
            if (stack) row.sample_stack = String(stack);
          }
        } else if (normalized.startsWith("UPDATE telemetry_issue SET status = 'resolved'")) {
          const [fp, version] = values;
          const row = this.issues.get(String(fp));
          if (row) {
            row.status = "resolved";
            row.resolved_in_version = String(version);
          }
        } else if (normalized.startsWith("INSERT INTO telemetry_occurrence")) {
          this.occurrences.push({ id: values[0], fingerprint: values[1], appVersion: values[2] });
        }
        return { success: true };
      },
    });
    return {
      bind,
      first: async <T>() => null as T | null,
      all: async <T>() => ({ results: [] as T[], success: true }),
      run: async () => ({ success: true }),
    };
  }

  async batch(statements: Array<{ run: () => Promise<unknown> }>) {
    const out = [];
    for (const stmt of statements) out.push(await stmt.run());
    return out;
  }
}

const SAMPLE_EVENT = {
  fingerprint: "abcdef0123456789",
  layer: "client" as const,
  errorName: "TypeError",
  message: "Cannot read properties of undefined (reading 'totalPrice')",
  stack: "TypeError: ...\n    at OrderSummary (order.tsx:42:12)",
  route: "/orders/123",
  appVersion: "1.0.0",
  platform: "win32-x64",
  occurredAt: "2026-12-23T20:00:00.000Z",
};

describe("control-plane telemetry intake worker", () => {
  it("groups duplicate errors into one issue, alerts once on new bug, and alerts again on regression", async () => {
    const db = new MemoryTelemetryD1();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok", { status: 200 }));
    const env: TelemetryWorkerEnvironment = {
      DB: db as unknown as TelemetryWorkerEnvironment["DB"],
      TELEMETRY_ADMIN_TOKEN: "super-secret-admin-token-1234",
      ALERT_WEBHOOK_URL: "https://hooks.example.test/sahelflow-alerts",
    };

    try {
      // 1. First report -> creates issue & sends 1 new-bug alert
      const r1 = await handleTelemetryRequest(
        new Request("https://telemetry.sahelflow.com/v1/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ events: [SAMPLE_EVENT] }),
        }),
        env,
      );
      expect(r1.status).toBe(202);
      await expect(r1.json()).resolves.toEqual({ accepted: 1, alerted: 1 });
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // 2. Duplicate report -> increments count, zero alert spam
      const r2 = await handleTelemetryRequest(
        new Request("https://telemetry.sahelflow.com/v1/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ events: [SAMPLE_EVENT] }),
        }),
        env,
      );
      expect(r2.status).toBe(202);
      await expect(r2.json()).resolves.toEqual({ accepted: 1, alerted: 0 });
      expect(db.issues.get(SAMPLE_EVENT.fingerprint)?.occurrence_count).toBe(2);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // 3. Resolve in 1.0.0 -> admin route requires Bearer token
      const unauth = await handleTelemetryRequest(
        new Request(`https://telemetry.sahelflow.com/v1/issues/${SAMPLE_EVENT.fingerprint}/resolve`, {
          method: "POST",
        }),
        env,
      );
      expect(unauth.status).toBe(401);

      const resolved = await handleTelemetryRequest(
        new Request(`https://telemetry.sahelflow.com/v1/issues/${SAMPLE_EVENT.fingerprint}/resolve`, {
          method: "POST",
          headers: {
            Authorization: "Bearer super-secret-admin-token-1234",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ resolvedInVersion: "1.0.0" }),
        }),
        env,
      );
      expect(resolved.status).toBe(200);

      // 4. Regression in 1.0.1 -> re-opens issue and sends regression alert
      const r3 = await handleTelemetryRequest(
        new Request("https://telemetry.sahelflow.com/v1/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ events: [{ ...SAMPLE_EVENT, appVersion: "1.0.1" }] }),
        }),
        env,
      );
      expect(r3.status).toBe(202);
      await expect(r3.json()).resolves.toEqual({ accepted: 1, alerted: 1 });
      expect(db.issues.get(SAMPLE_EVENT.fingerprint)?.status).toBe("open");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("control-plane telemetry P1-22 hardening", () => {
  it("scrubs DZ phones, emails, Bearer tokens, and user paths, and disables Discord mentions", async () => {
    const db = new MemoryTelemetryD1();
    const sentPayloads: Array<Record<string, unknown>> = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      sentPayloads.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return new Response("ok", { status: 200 });
    });
    const env: TelemetryWorkerEnvironment = {
      DB: db as unknown as TelemetryWorkerEnvironment["DB"],
      ALERT_WEBHOOK_URL: "https://hooks.example.test/alerts",
    };
    const waited: Promise<unknown>[] = [];
    try {
      const res = await handleTelemetryRequest(
        new Request("https://telemetry.sahelflow.com/v1/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            events: [
              {
                ...SAMPLE_EVENT,
                fingerprint: "1122334455667788",
                message: "Fail @everyone phone 0551234567 email a@b.dz Bearer secret_token_123456",
                stack: "Error at C:\\Users\\Ahmed\\AppData\\sahelflow.exe",
              },
            ],
          }),
        }),
        env,
        { waitUntil: (p) => waited.push(p) },
      );
      expect(res.status).toBe(202);
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      await Promise.all(waited);
      const issue = db.issues.get("1122334455667788")!;
      expect(issue.message).not.toContain("0551234567");
      expect(issue.message).not.toContain("a@b.dz");
      expect(issue.message).not.toContain("secret_token_123456");
      expect(issue.sample_stack).not.toContain("Ahmed");
      expect(sentPayloads).toHaveLength(1);
      expect(sentPayloads[0]?.allowed_mentions).toEqual({ parse: [] });
      expect(String(sentPayloads[0]?.content)).not.toContain("@everyone");
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
