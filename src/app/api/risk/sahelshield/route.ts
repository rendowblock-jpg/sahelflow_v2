import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { requireAuth } from "@/lib/auth/server";
import { db, shopContext } from "@/lib/db";
import {
  isSahelShieldEnabled,
  lookupSahelShieldReputation,
  setSahelShieldEnabled,
} from "@/lib/risk-engine/sahelshield";

export const dynamic = "force-dynamic";

export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireAuth(["risk.read", "customers.contact.read"]);
  const context = { prisma: db, shop: shopContext };
  const phone = req.nextUrl.searchParams.get("phone")?.trim();
  if (phone) {
    return NextResponse.json(await lookupSahelShieldReputation(context, phone));
  }
  return NextResponse.json({ enabled: await isSahelShieldEnabled(context) });
}, "GET /api/risk/sahelshield");

const toggleSchema = z.object({
  enabled: z.boolean(),
});

export const PUT = withErrorHandler(async (req: NextRequest) => {
  await requireAuth("settings.manage");
  const input = toggleSchema.parse(await req.json());
  const context = { prisma: db, shop: shopContext };
  await setSahelShieldEnabled(context, input.enabled);
  return NextResponse.json({ ok: true, enabled: input.enabled });
}, "PUT /api/risk/sahelshield");
