import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { requireAuth } from "@/lib/auth/server";
import { db, shopContext } from "@/lib/db";
import { carrierWilayaName } from "@/lib/delivery/carrier-wilaya";
import { getDeliveryAdapter, loadDeliveryCredentials } from "@/lib/integrations/delivery";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  provider: z.enum(["yalidine", "maystro", "zrexpress", "ecotrack"]),
  wilaya: z.string().min(1),
});

/**
 * GET /api/delivery/centers?provider=yalidine&wilaya=Alger
 * Fetches live Stop-Desk pickup centers for the selected carrier & wilaya
 * (automatically mapping 69-wilaya codes 59–69 to their mother wilaya).
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireAuth("deliveries.manage");
  const input = querySchema.parse({
    provider: req.nextUrl.searchParams.get("provider"),
    wilaya: req.nextUrl.searchParams.get("wilaya"),
  });
  const context = { prisma: db, shop: shopContext };
  const adapter = getDeliveryAdapter(input.provider);
  if (!adapter.listStopDesks) {
    return NextResponse.json({ centers: [], supported: false });
  }
  const credentials = await loadDeliveryCredentials(context, input.provider);
  const centers = await adapter.listStopDesks(
    carrierWilayaName(input.wilaya),
    credentials,
  );
  return NextResponse.json({ centers, supported: true });
}, "GET /api/delivery/centers");
