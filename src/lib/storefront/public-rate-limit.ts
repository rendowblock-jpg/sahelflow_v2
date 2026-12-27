import type { NextRequest } from "next/server";

const MAX_BUCKETS = 4_096;

interface Bucket {
  count: number;
  resetAt: number;
}

export interface BoundedRateLimiter {
  check(key: string, now?: number): { allowed: boolean; retryAfterMs: number };
}

export function createBoundedRateLimiter(options: {
  windowMs: number;
  max: number;
  maxBuckets?: number;
}): BoundedRateLimiter {
  const limit = options.maxBuckets ?? MAX_BUCKETS;
  const buckets = new Map<string, Bucket>();

  return {
    check(key: string, now = Date.now()) {
      const existing = buckets.get(key);
      if (!existing || now > existing.resetAt) {
        if (existing) buckets.delete(key);
        if (buckets.size >= limit) {
          for (const [k, v] of buckets) {
            if (now > v.resetAt) buckets.delete(k);
            if (buckets.size < limit) break;
          }
          if (buckets.size >= limit) {
            const oldest = buckets.keys().next().value;
            if (oldest !== undefined) buckets.delete(oldest);
          }
        }
        buckets.set(key, { count: 1, resetAt: now + options.windowMs });
        return { allowed: true, retryAfterMs: 0 };
      }
      if (existing.count >= options.max) {
        return { allowed: false, retryAfterMs: Math.max(0, existing.resetAt - now) };
      }
      existing.count += 1;
      buckets.delete(key);
      buckets.set(key, existing);
      return { allowed: true, retryAfterMs: 0 };
    },
  };
}

/**
 * Only trust forwarding IP headers when explicitly behind a configured reverse proxy.
 * Unverified clients cannot bypass rate limits by rotating spoofed X-Forwarded-For values.
 */
export function resolveStorefrontClientIp(request: NextRequest): string {
  const explicitTrust = process.env.SF_TRUST_PROXY;
  const trustProxy =
    explicitTrust === "1" ||
    explicitTrust === "true" ||
    (process.env.VITEST === "true" && explicitTrust !== "0" && explicitTrust !== "false");
  if (trustProxy) {
    const forwarded =
      request.headers.get("cf-connecting-ip")?.trim() ||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim();
    if (forwarded && forwarded.length <= 128) return forwarded;
  }
  return "direct";
}
