import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { logger } from "@/lib/logger";
import { reportErrorEvent } from "@/lib/monitoring/error-telemetry";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024;
const RATE_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 30;

let rateWindowStart = 0;
let rateWindowCount = 0;

const clientErrorSchema = z
  .object({
    name: z.string().min(1).max(80),
    message: z.string().min(1).max(500),
    stack: z.string().max(4_000).optional(),
    route: z.string().max(200).optional(),
    source: z.string().max(64).optional(),
    digest: z.string().max(80).optional(),
    locale: z.string().max(16).optional(),
  })
  .strict();

function allowReport(): boolean {
  const now = Date.now();
  if (now - rateWindowStart >= RATE_WINDOW_MS) {
    rateWindowStart = now;
    rateWindowCount = 0;
  }
  if (rateWindowCount >= MAX_REQUESTS_PER_WINDOW) return false;
  rateWindowCount += 1;
  return true;
}

export const POST = withErrorHandler(async (request: NextRequest) => {
  if (!allowReport()) {
    return NextResponse.json({ accepted: false, reason: "rate_limited" }, { status: 429 });
  }

  const rawText = await request.text();
  if (rawText.length === 0 || rawText.length > MAX_BODY_BYTES) {
    return NextResponse.json({ accepted: false, reason: "invalid_payload_size" }, { status: 400 });
  }

  let json: unknown;
  try {
    json = JSON.parse(rawText);
  } catch {
    return NextResponse.json({ accepted: false, reason: "invalid_json" }, { status: 400 });
  }

  const parsed = clientErrorSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ accepted: false, reason: "invalid_schema" }, { status: 400 });
  }

  const data = parsed.data;
  const reconstructed = new Error(data.message);
  reconstructed.name = data.name;
  if (data.stack) reconstructed.stack = data.stack;

  logger.error("client.unexpected_error", reconstructed, {
    route: data.route,
    source: data.source,
    digest: data.digest,
  });

  const event = await reportErrorEvent({
    layer: "client",
    error: reconstructed,
    route: data.route,
    code: data.digest ?? data.source,
    locale: data.locale,
    extra: {
      source: data.source ?? "browser",
    },
  });

  return NextResponse.json(
    { accepted: true, fingerprint: event?.fingerprint ?? null },
    { status: 202 },
  );
}, "POST /api/telemetry/client-error");
