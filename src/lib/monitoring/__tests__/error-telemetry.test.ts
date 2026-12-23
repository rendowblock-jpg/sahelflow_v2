import { beforeEach, describe, expect, it, vi } from "vitest";

const sentryCaptureMock = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/lib/monitoring/sentry", () => ({
  captureError: sentryCaptureMock,
}));

import {
  computeErrorFingerprint,
  reportErrorEvent,
  resetTelemetryStateForTests,
  scrubTelemetryText,
} from "@/lib/monitoring/error-telemetry";

describe("error telemetry scrubbing, fingerprinting & dispatch", () => {
  beforeEach(() => {
    resetTelemetryStateForTests();
    sentryCaptureMock.mockClear();
    vi.unstubAllEnvs();
  });

  it("scrubs Algerian phones, emails, API keys, and Windows user paths", () => {
    const dirty =
      "Failed for 0555123456 (+213661998877) user@example.dz key AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz at C:\\Users\\Karim\\AppData\\file.ts";
    const clean = scrubTelemetryText(dirty, 500);
    expect(clean).not.toContain("0555123456");
    expect(clean).not.toContain("661998877");
    expect(clean).not.toContain("user@example.dz");
    expect(clean).not.toContain("AIzaSy");
    expect(clean).not.toContain("Karim");
    expect(clean).toContain("C:\\Users\\[USER]\\");
  });

  it("produces stable fingerprints across dynamic UUIDs and numeric IDs", () => {
    const a = computeErrorFingerprint({
      layer: "server",
      errorName: "PrismaError",
      message: "Order 981234 failed for 123e4567-e89b-12d3-a456-426614174000",
      route: "POST /api/orders",
    });
    const b = computeErrorFingerprint({
      layer: "server",
      errorName: "PrismaError",
      message: "Order 442211 failed for 999e4567-e89b-12d3-a456-426614174999",
      route: "POST /api/orders",
    });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
  });

  it("deduplicates repeated identical errors and dispatches to Sentry + ingest URL", async () => {
    vi.stubEnv("SF_TELEMETRY_INGEST_URL", "https://telemetry.sahelflow.com");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 202 }));
    try {
      const makeErr = () => new TypeError("boom on 0555112233");
      const first = await reportErrorEvent({
        layer: "client",
        error: makeErr(),
        route: "/orders",
      });
      const second = await reportErrorEvent({
        layer: "client",
        error: makeErr(),
        route: "/orders",
      });

      expect(first).not.toBeNull();
      expect(first?.message).not.toContain("0555112233");
      expect(second).toBeNull();
      expect(sentryCaptureMock).toHaveBeenCalledTimes(1);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
