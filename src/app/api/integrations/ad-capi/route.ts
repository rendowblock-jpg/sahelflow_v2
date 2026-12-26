import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { logAudit } from "@/lib/audit";
import { requireAuth, requireRecentReauthentication } from "@/lib/auth/server";
import { db, shopContext } from "@/lib/db";
import { trustedActorAuditIdentity } from "@/lib/identity/authorization";
import {
  deleteAdCapiConfig,
  getAdCapiStatus,
  saveAdCapiConfig,
} from "@/lib/marketing/ad-capi";

export const dynamic = "force-dynamic";

export const GET = withErrorHandler(async () => {
  await requireAuth("settings.read");
  const context = { prisma: db, shop: shopContext };
  return NextResponse.json(await getAdCapiStatus(context));
}, "GET /api/integrations/ad-capi");

const saveSchema = z.object({
  platform: z.enum(["tiktok", "snapchat"]),
  enabled: z.boolean(),
  stage: z.enum(["checkout", "confirmed", "delivered"]).default("confirmed"),
  pixelId: z.string().trim().min(4).max(64).optional(),
  accessToken: z.string().trim().min(8).max(512).optional(),
});

export const POST = withErrorHandler(async (req: NextRequest) => {
  const actorContext = await requireAuth("settings.manage");
  await requireRecentReauthentication();
  const input = saveSchema.parse(await req.json());
  const context = { prisma: db, shop: shopContext };

  await saveAdCapiConfig(context, input);
  await logAudit(context, {
    action: "marketing.capi.updated",
    entity: "ad_capi",
    entityId: input.platform,
    actor: trustedActorAuditIdentity(actorContext.actor),
    metadata: { platform: input.platform, enabled: input.enabled, stage: input.stage },
  });
  return NextResponse.json({ ok: true, status: await getAdCapiStatus(context) });
}, "POST /api/integrations/ad-capi");

const deleteSchema = z.object({
  platform: z.enum(["tiktok", "snapchat"]),
});

export const DELETE = withErrorHandler(async (req: NextRequest) => {
  const actorContext = await requireAuth("settings.manage");
  await requireRecentReauthentication();
  const input = deleteSchema.parse({
    platform: req.nextUrl.searchParams.get("platform"),
  });
  const context = { prisma: db, shop: shopContext };
  await deleteAdCapiConfig(context, input.platform);
  await logAudit(context, {
    action: "marketing.capi.deleted",
    entity: "ad_capi",
    entityId: input.platform,
    actor: trustedActorAuditIdentity(actorContext.actor),
  });
  return NextResponse.json({ ok: true, status: await getAdCapiStatus(context) });
}, "DELETE /api/integrations/ad-capi");
