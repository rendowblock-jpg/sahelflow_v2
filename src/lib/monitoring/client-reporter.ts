"use client";

/**
 * Lightweight, privacy-safe client error reporter.
 *
 * Reports unexpected browser errors, unhandled promise rejections, and React
 * error boundary crashes to same-origin `POST /api/telemetry/client-error`,
 * where the server scrubs PII and forwards to Sentry + the telemetry worker.
 */

const DEDUP_WINDOW_MS = 60_000;
const MAX_REPORTS_PER_MINUTE = 10;
const recentKeys = new Map<string, number>();
let windowStartedAt = 0;
let windowCount = 0;

function sanitizeRoute(): string {
  if (typeof window === "undefined") return "";
  // Pathname only — never send query params or hash fragments (may contain tokens/search terms).
  return window.location.pathname.slice(0, 200);
}

function detectLocale(): string | undefined {
  if (typeof document === "undefined") return undefined;
  return document.documentElement.lang || undefined;
}

function shouldDrop(key: string): boolean {
  const now = Date.now();
  if (now - windowStartedAt >= DEDUP_WINDOW_MS) {
    windowStartedAt = now;
    windowCount = 0;
  }
  if (windowCount >= MAX_REPORTS_PER_MINUTE) return true;

  const last = recentKeys.get(key);
  if (last !== undefined && now - last < DEDUP_WINDOW_MS) return true;

  recentKeys.set(key, now);
  windowCount += 1;
  if (recentKeys.size > 64) {
    for (const [k, ts] of recentKeys) {
      if (now - ts >= DEDUP_WINDOW_MS) recentKeys.delete(k);
    }
  }
  return false;
}

export function reportClientError(
  error: unknown,
  context?: { source?: string; digest?: string },
): void {
  if (typeof window === "undefined") return;
  if (typeof process !== "undefined" && (process.env.VITEST === "true" || process.env.NODE_ENV === "test")) {
    return;
  }
  try {
    const err = error instanceof Error ? error : new Error(typeof error === "string" ? error : "Unexpected client error");
    const name = (err.name || "Error").slice(0, 80);
    const message = (err.message || "Unexpected client error").slice(0, 500);
    const stack = typeof err.stack === "string" ? err.stack.slice(0, 3_500) : undefined;
    const route = sanitizeRoute();

    // Ignore benign browser resize observer warnings & cancelled navigations.
    if (
      message.includes("ResizeObserver loop") ||
      name === "AbortError" ||
      context?.digest?.toUpperCase().startsWith("NEXT_")
    ) {
      return;
    }

    const dedupKey = `${name}|${message.slice(0, 120)}|${route}`;
    if (shouldDrop(dedupKey)) return;

    const payload = JSON.stringify({
      name,
      message,
      ...(stack ? { stack } : {}),
      route,
      source: context?.source ?? "window",
      ...(context?.digest ? { digest: context.digest.slice(0, 80) } : {}),
      locale: detectLocale(),
    });

    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([payload], { type: "application/json" });
      if (navigator.sendBeacon("/api/telemetry/client-error", blob)) {
        return;
      }
    }

    void fetch("/api/telemetry/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Telemetry must never throw or disrupt the user experience.
  }
}
