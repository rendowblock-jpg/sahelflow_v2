import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { withErrorHandler } from "@/lib/api/with-error-handler";
import { db, shopContext } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  loadWhatsAppCloudCredentials,
  verifyCloudWebhookSignature,
} from "@/lib/whatsapp/cloud-api-client";
import {
  persistWhatsAppInbound,
  type WhatsAppInboundEnvelope,
} from "@/lib/whatsapp/inbound-ingress";
import { processWhatsAppInbound } from "@/lib/whatsapp/inbound-processor";

export const dynamic = "force-dynamic";

function constantTimeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Meta WhatsApp Business Cloud API webhook verification handshake. */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const mode = req.nextUrl.searchParams.get("hub.mode");
  const token = req.nextUrl.searchParams.get("hub.verify_token") ?? "";
  const challenge = req.nextUrl.searchParams.get("hub.challenge") ?? "";
  if (mode !== "subscribe" || !token || !challenge) {
    return NextResponse.json({ error: "Invalid webhook challenge" }, { status: 400 });
  }
  const creds = await loadWhatsAppCloudCredentials({ prisma: db, shop: shopContext });
  if (!creds?.verifyToken || !constantTimeEquals(token, creds.verifyToken)) {
    return NextResponse.json({ error: "Webhook verification failed" }, { status: 403 });
  }
  return new NextResponse(challenge, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}, "GET /api/whatsapp/cloud/webhook");

/** Authenticated Meta WhatsApp Business Cloud API inbound webhook receiver. */
export const POST = withErrorHandler(async (req: NextRequest) => {
  const creds = await loadWhatsAppCloudCredentials({ prisma: db, shop: shopContext });
  if (!creds?.appSecret) {
    return NextResponse.json(
      { error: "WhatsApp Cloud API App Secret is not configured", code: "CLOUD_WEBHOOK_UNCONFIGURED" },
      { status: 503 },
    );
  }
  const rawBody = await req.text();
  const signature = req.headers.get("x-hub-signature-256");
  if (!verifyCloudWebhookSignature(rawBody, signature, creds.appSecret)) {
    return NextResponse.json(
      { error: "Invalid X-Hub-Signature-256", code: "INVALID_WEBHOOK_SIGNATURE" },
      { status: 401 },
    );
  }
  let parsed: {
    entry?: Array<{
      changes?: Array<{
        value?: {
          metadata?: { phone_number_id?: string };
          contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
          messages?: Array<{
            id?: string;
            from?: string;
            timestamp?: string;
            type?: string;
            text?: { body?: string };
          }>;
          statuses?: Array<{ id?: string; status?: string }>;
        };
      }>;
    }>;
  };
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  let messagesSeen = 0;
  let messagesPersisted = 0;
  let statusesSeen = 0;
  const nowIso = new Date().toISOString();

  for (const entry of parsed.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value) continue;
      const accountId = value.metadata?.phone_number_id?.trim() || creds.phoneNumberId;
      const contactNames = new Map<string, string>();
      for (const c of value.contacts ?? []) {
        if (c.wa_id && c.profile?.name) contactNames.set(c.wa_id, c.profile.name);
      }

      for (const msg of value.messages ?? []) {
        messagesSeen += 1;
        const msgId = msg.id?.trim();
        const fromDigits = (msg.from ?? "").replace(/\D/g, "");
        const textBody = msg.text?.body?.trim();
        if (!msgId || !fromDigits || !textBody) continue;

        const tsSeconds = Number.parseInt(msg.timestamp ?? "", 10);
        const messageTimestamp =
          Number.isFinite(tsSeconds) && tsSeconds > 0
            ? tsSeconds
            : Math.floor(Date.now() / 1000);
        const spoolId = createHash("sha256")
          .update(`whatsapp-cloud:${accountId}:${msgId}`, "utf8")
          .digest("hex");

        const envelope: WhatsAppInboundEnvelope = {
          spoolId,
          accountId,
          receivedAt: nowIso,
          message: {
            key: {
              remoteJid: `${fromDigits}@s.whatsapp.net`,
              fromMe: false,
              id: msgId,
            },
            message: { conversation: textBody },
            messageTimestamp,
            ...(contactNames.get(fromDigits) ? { pushName: contactNames.get(fromDigits) } : {}),
          },
        };

        const ctx = {
          prisma: db,
          shop: shopContext,
          whatsAppProviderAccountId: accountId,
        };
        try {
          const persisted = await persistWhatsAppInbound(ctx, envelope);
          await processWhatsAppInbound(ctx, persisted.ingressEventId);
          messagesPersisted += 1;
        } catch (err) {
          logger.warn("api.POST /api/whatsapp/cloud/webhook.persist_failed", {
            messageId: msgId,
            reason: err instanceof Error ? err.message : String(err),
          });
        }
      }
      statusesSeen += value.statuses?.length ?? 0;
    }
  }
  return NextResponse.json({
    ok: true,
    received: { messagesSeen, messagesPersisted, statusesSeen },
  });
}, "POST /api/whatsapp/cloud/webhook");
