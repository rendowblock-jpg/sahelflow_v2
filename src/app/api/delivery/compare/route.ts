import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { requireAuth } from "@/lib/auth/server";
import { db, shopContext } from "@/lib/db";
import { compareCarriersForDestination } from "@/lib/integrations/delivery/comparator";

export const dynamic = "force-dynamic";

const compareSchema = z.object({
  wilaya: z.string().min(1),
  commune: z.string().optional(),
  weight: z.number().positive().max(50).default(1),
  codAmount: z.number().min(0).default(0),
  deliveryType: z.enum(["home", "stopdesk"]).default("home"),
  fromWilaya: z.string().min(1).optional(),
});

/**
 * POST /api/delivery/compare — compares all configured carriers for a
 * destination wilaya & delivery mode by live cost + local delivery rate %.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  await requireAuth([
    "deliveries.manage",
    "customers.contact.read",
    "orders.financials.read",
  ]);
  const input = compareSchema.parse(await req.json());
  const context = { prisma: db, shop: shopContext };
  const result = await compareCarriersForDestination(context, input);
  return NextResponse.json(result);
}, "POST /api/delivery/compare");
