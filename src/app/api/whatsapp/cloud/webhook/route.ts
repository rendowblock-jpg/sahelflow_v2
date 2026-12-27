import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { withErrorHandler } from "@/lib/api/with-error-handler";
import { db, shopContext } from "@/lib/db";
import {
  loadWhatsAppCloudCredentials,
  verifyCloudWebhookSignature,
} from "@/lib/whatsapp/cloud-api-client";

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
          messages?: Array<{ id?: string; from?: string; type?: string; text?: { body?: string } }>;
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
  let statusesSeen = 0;
  for (const entry of parsed.entry ?? []) {
    for (const change of entry.changes ?? []) {
      messagesSeen += change.value?.messages?.length ?? 0;
      statusesSeen += change.value?.statuses?.length ?? 0;
    }
  }
  return NextResponse.json({ ok: true, received: { messagesSeen, statusesSeen } });
}, "POST /api/whatsapp/cloud/webhook");
