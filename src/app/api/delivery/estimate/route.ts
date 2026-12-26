import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDeliveryAdapter, loadDeliveryCredentials } from "@/lib/integrations/delivery";
import { withErrorHandler } from "@/lib/api/with-error-handler";
import { requireAuth } from "@/lib/auth/server";
import { db, shopContext } from "@/lib/db";
import { carrierWilayaName } from "@/lib/delivery/carrier-wilaya";
import { assertProviderCapability } from "@/lib/integrations/delivery/provider-capability";

export const dynamic = "force-dynamic";

const estimateSchema = z.object({
  provider: z.enum(["yalidine", "maystro", "zrexpress", "ecotrack"]),
  wilaya: z.string().min(1),
  commune: z.string().optional(),
  weight: z.number().positive().max(50, "Weight must be at most 50kg"),
  codAmount: z.number().min(0),
  deliveryType: z.enum(["home", "stopdesk"]).optional(),
  fromWilaya: z.string().min(1).optional(),
});

export const POST = withErrorHandler(async (req: NextRequest) => {
  await requireAuth(["deliveries.manage", "customers.contact.read", "orders.financials.read"]);
  const input = estimateSchema.parse(await req.json());
  const context = { prisma: db, shop: shopContext };
  await assertProviderCapability(context, input.provider, "fees");
  const adapter = getDeliveryAdapter(input.provider);
  const credentials = await loadDeliveryCredentials(context, input.provider);
  return NextResponse.json(await adapter.estimateCost({
    wilaya: carrierWilayaName(input.wilaya),
    commune: input.commune,
    weight: input.weight,
    codAmount: input.codAmount,
    deliveryType: input.deliveryType,
    fromWilaya: input.fromWilaya ? carrierWilayaName(input.fromWilaya) : undefined,
  }, credentials));
}, "POST /api/delivery/estimate");
