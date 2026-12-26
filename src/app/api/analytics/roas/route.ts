import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { requireAuth } from "@/lib/auth/server";
import { db, shopContext } from "@/lib/db";
import { computeCodRoasSummary } from "@/lib/accounting/ad-roas";

export const dynamic = "force-dynamic";

export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireAuth("orders.financials.read");
  const rawDays = Number(req.nextUrl.searchParams.get("days") ?? "30");
  const days = Number.isFinite(rawDays) ? Math.min(365, Math.max(1, Math.round(rawDays))) : 30;
  const summary = await computeCodRoasSummary({ prisma: db, shop: shopContext }, days);
  return NextResponse.json(summary);
}, "GET /api/analytics/roas");

const logAdSpendSchema = z.object({
  platform: z.enum(["meta", "tiktok", "snapchat", "google", "other"]),
  amountDzd: z.number().positive().max(100_000_000),
  campaignName: z.string().trim().max(120).optional(),
  date: z.string().datetime().optional(),
});

export const POST = withErrorHandler(async (req: NextRequest) => {
  await requireAuth("accounting.update");
  const input = logAdSpendSchema.parse(await req.json());
  const label = input.campaignName
    ? `[${input.platform.toUpperCase()} Ads] ${input.campaignName}`
    : `${input.platform.toUpperCase()} Ad Spend`;
  const expense = await db.expense.create({
    data: {
      category: "marketing",
      notes: label,
      amount: Math.round(input.amountDzd),
      date: input.date ? new Date(input.date) : new Date(),
    },
  });
  return NextResponse.json({ ok: true, expense }, { status: 201 });
}, "POST /api/analytics/roas");
