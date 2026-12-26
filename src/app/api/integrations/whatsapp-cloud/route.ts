import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { logAudit } from "@/lib/audit";
import { requireAuth, requireRecentReauthentication } from "@/lib/auth/server";
import { db, shopContext } from "@/lib/db";
import { trustedActorAuditIdentity } from "@/lib/identity/authorization";
import {
  getBaileysAntiBanStatus,
  saveAntiBanCadenceConfig,
} from "@/lib/whatsapp/anti-ban-cadence";
import {
  deleteWhatsAppCloudCredentials,
  getMonthlyCloudServiceUsage,
  getWhatsAppCloudCredentialFlags,
  getWhatsAppTransportMode,
  loadWhatsAppCloudCredentials,
  saveWhatsAppCloudCredentials,
  setWhatsAppTransportMode,
  testWhatsAppCloudConnection,
} from "@/lib/whatsapp/cloud-api-client";

export const dynamic = "force-dynamic";

export const GET = withErrorHandler(async () => {
  await requireAuth("settings.read");
  const context = { prisma: db, shop: shopContext };
  const [mode, credentials, monthlyUsage, antiBan] = await Promise.all([
    getWhatsAppTransportMode(context),
    getWhatsAppCloudCredentialFlags(context),
    getMonthlyCloudServiceUsage(context),
    getBaileysAntiBanStatus(context),
  ]);
  return NextResponse.json({
    mode,
    credentials,
    configured: credentials.accessToken && credentials.phoneNumberId,
    monthlyUsage,
    antiBan,
  });
}, "GET /api/integrations/whatsapp-cloud");

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"),
    accessToken: z.string().min(10).optional(),
    phoneNumberId: z.string().min(5).optional(),
    wabaId: z.string().min(5).optional(),
    appSecret: z.string().min(8).optional(),
    verifyToken: z.string().min(8).optional(),
  }),
  z.object({
    action: z.literal("test"),
  }),
  z.object({
    action: z.literal("delete"),
  }),
]);

export const POST = withErrorHandler(async (req: NextRequest) => {
  const actorContext = await requireAuth("settings.manage");
  await requireRecentReauthentication();
  const input = postSchema.parse(await req.json());
  const context = { prisma: db, shop: shopContext };
  const actor = trustedActorAuditIdentity(actorContext.actor);

  if (input.action === "delete") {
    await deleteWhatsAppCloudCredentials(context);
    await setWhatsAppTransportMode(context, "baileys");
    await logAudit(context, {
      action: "whatsapp.cloud.credentials.deleted",
      entity: "whatsapp_cloud",
      entityId: "default",
      actor,
    });
    return NextResponse.json({ ok: true });
  }

  if (input.action === "save") {
    await saveWhatsAppCloudCredentials(context, {
      accessToken: input.accessToken,
      phoneNumberId: input.phoneNumberId,
      wabaId: input.wabaId,
      appSecret: input.appSecret,
      verifyToken: input.verifyToken,
    });
    await logAudit(context, {
      action: "whatsapp.cloud.credentials.updated",
      entity: "whatsapp_cloud",
      entityId: "default",
      actor,
    });
    return NextResponse.json({ ok: true });
  }

  const creds = await loadWhatsAppCloudCredentials(context);
  if (!creds) {
    return NextResponse.json(
      { ok: false, message: "Configure System User Token and Phone Number ID first." },
      { status: 400 },
    );
  }
  const result = await testWhatsAppCloudConnection(creds);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}, "POST /api/integrations/whatsapp-cloud");

const putSchema = z.object({
  mode: z.enum(["baileys", "cloud_api"]).optional(),
  antiBan: z
    .object({
      enabled: z.boolean().optional(),
      minDelayMs: z.number().int().min(1000).max(15000).optional(),
      maxDelayMs: z.number().int().min(1000).max(20000).optional(),
      dailyLimit: z.number().int().min(10).max(1000).optional(),
    })
    .optional(),
});

export const PUT = withErrorHandler(async (req: NextRequest) => {
  await requireAuth("settings.manage");
  const input = putSchema.parse(await req.json());
  const context = { prisma: db, shop: shopContext };

  if (input.mode) {
    if (input.mode === "cloud_api") {
      const creds = await loadWhatsAppCloudCredentials(context);
      if (!creds) {
        return NextResponse.json(
          { error: "Save WhatsApp Cloud API credentials before enabling Cloud API mode." },
          { status: 400 },
        );
      }
    }
    await setWhatsAppTransportMode(context, input.mode);
  }
  if (input.antiBan) {
    await saveAntiBanCadenceConfig(context, input.antiBan);
  }
  const [mode, antiBan] = await Promise.all([
    getWhatsAppTransportMode(context),
    getBaileysAntiBanStatus(context),
  ]);
  return NextResponse.json({ ok: true, mode, antiBan });
}, "PUT /api/integrations/whatsapp-cloud");
