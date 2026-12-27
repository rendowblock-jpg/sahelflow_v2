import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { requireAuth } from "@/lib/auth/server";
import { db, shopContext } from "@/lib/db";
import {
  getActiveRelanceQueue,
  listReturnKillerPlaybooks,
  setReturnKillerPlaybookEnabled,
} from "@/lib/automations/return-killers";

export const dynamic = "force-dynamic";

export const GET = withErrorHandler(async () => {
  await requireAuth(["orders.read", "customers.contact.read"]);
  const context = { prisma: db, shop: shopContext };
  const [playbooks, relanceQueue] = await Promise.all([
    listReturnKillerPlaybooks(context),
    getActiveRelanceQueue(context),
  ]);
  return NextResponse.json({
    playbooks,
    relanceCount: relanceQueue.length,
    relanceQueue,
  });
}, "GET /api/automations/return-killers");

const toggleSchema = z.object({
  id: z.enum([
    "abandoned_cart_recovery",
    "stopdesk_48h_reminder",
    "failed_attempt_relance",
  ]),
  enabled: z.boolean(),
});

export const PUT = withErrorHandler(async (req: NextRequest) => {
  await requireAuth("settings.manage");
  const input = toggleSchema.parse(await req.json());
  const context = { prisma: db, shop: shopContext };
  await setReturnKillerPlaybookEnabled(context, input.id, input.enabled);
  return NextResponse.json({
    ok: true,
    playbooks: await listReturnKillerPlaybooks(context),
  });
}, "PUT /api/automations/return-killers");
