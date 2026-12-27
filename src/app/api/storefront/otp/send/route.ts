import { NextRequest, NextResponse } from "next/server";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { db, shopContext } from "@/lib/db";
import { createBoundedRateLimiter, resolveStorefrontClientIp } from "@/lib/storefront/public-rate-limit";
import { otpSendSchema, sendStorefrontOtp } from "@/lib/storefront/otp-service";

export const dynamic = "force-dynamic";

const RATE_LIMIT_WINDOW_MS = 10 * 60_000;
const RATE_LIMIT_MAX = 10;
const ipLimiter = createBoundedRateLimiter({ windowMs: RATE_LIMIT_WINDOW_MS, max: 10 });

function checkRateLimit(ip: string): boolean {
  return ipLimiter.check(ip).allowed;
}

// Bounded LRU limiter handles expiry inline.

/**
 * FD-061 EX-4: request a WhatsApp OTP for storefront checkout (dzverify).
 * Fail-open per the research contract: out-of-credits / provider outage
 * answers status "unavailable" with a 15-minute HMAC bypass token so the
 * order is never dead-ended by the provider; provider rate limits answer
 * coded 429 WITHOUT a bypass. Public route: a shopper has no account.
 */
export const POST = withErrorHandler(async (request: NextRequest) => {
  const ip = resolveStorefrontClientIp(request);
  const input = otpSendSchema.parse(await request.json());

  if (!checkRateLimit(ip)) {
    return NextResponse.json(
      { error: "Too many verification requests. Please try again later.", code: "OTP_RATE_LIMITED" },
      { status: 429, headers: { "Retry-After": "600" } },
    );
  }

  const result = await sendStorefrontOtp(
    { prisma: db, shop: shopContext },
    input,
    ip === "unknown" ? null : ip,
  );
  return NextResponse.json(result);
}, "POST /api/storefront/otp/send");
