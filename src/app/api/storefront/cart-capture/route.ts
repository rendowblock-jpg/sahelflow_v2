import { NextRequest, NextResponse } from "next/server";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { captureSchema, upsertAbandonedCartCapture } from "@/lib/storefront/abandoned-cart-service";
import { db, shopContext } from "@/lib/db";
import { createBoundedRateLimiter, resolveStorefrontClientIp } from "@/lib/storefront/public-rate-limit";

export const dynamic = "force-dynamic";

/**
 * FD-061 EX-4: public abandoned-cart capture endpoint.
 *
 * Receives the storefront's debounced capture (3 s) and the `pagehide`
 * sendBeacon. Beacon requests arrive as text/plain blobs, so the body is
 * read as text and parsed as JSON regardless of content type. The response
 * is always 204 — capture is a side-channel (never money truth) and the
 * beacon cannot read a response body anyway. Validation failures and
 * capture skips (inactive storefront, unavailable product, invalid phone)
 * are swallowed: a lost capture costs at most one recovery opportunity,
 * never a checkout.
 */

const RATE_LIMIT_WINDOW_MS = 10 * 60_000;
const RATE_LIMIT_MAX = 60;
const ipLimiter = createBoundedRateLimiter({ windowMs: RATE_LIMIT_WINDOW_MS, max: 60 });

function checkRateLimit(ip: string): boolean {
  return ipLimiter.check(ip).allowed;
}

// Bounded LRU limiter handles expiry inline.

export const POST = withErrorHandler(async (request: NextRequest) => {
  try {
    const ip = resolveStorefrontClientIp(request);
    if (!checkRateLimit(ip)) return new NextResponse(null, { status: 204 });

    const input = captureSchema.parse(
      JSON.parse(await request.text()) as unknown,
    );
    await upsertAbandonedCartCapture({ prisma: db, shop: shopContext }, input);
  } catch {
    // Fire-and-forget by design: capture failures never surface to the
    // buyer and never block the storefront.
  }
  return new NextResponse(null, { status: 204 });
}, "POST /api/storefront/cart-capture");
