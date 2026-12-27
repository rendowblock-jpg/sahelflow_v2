/**
 * Official Meta WhatsApp Business Cloud API (First-Party BYOK Client).
 *
 * Architecture:
 *  - Sellers who scale beyond personal-phone Baileys paste THEIR OWN permanent
 *    Meta System User Token + Phone Number ID (+ optional WABA ID & App Secret)
 *    from their own Meta Business Portfolio.
 *  - Because each seller uses their own First-Party Meta App, zero centralized
 *    Tech Provider / Meta App Review or Registre de Commerce is required from
 *    SahelFlow's developer.
 *  - Tracks Meta's 1,000 free monthly service-message allowance (Oct 2026 rule)
 *    and supports approved Utility Templates + Click-to-WhatsApp 72h awareness.
 */
import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import type { ServiceContext } from "@/lib/data/service-base";
import { getSecret, hasSecret, setSecret, deleteSecret } from "@/lib/secrets";

export const META_GRAPH_VERSION = "v22.0";
export const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
export const FREE_MONTHLY_SERVICE_LIMIT = 1000;

export type WhatsAppTransportMode = "baileys" | "cloud_api";

export interface WhatsAppCloudCredentials {
  accessToken: string;
  phoneNumberId: string;
  wabaId?: string;
  appSecret?: string;
  verifyToken?: string;
}

export interface WhatsAppCloudSendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
  statusCode?: number;
}

export interface WhatsAppCloudTestResult {
  ok: boolean;
  verifiedName?: string;
  displayPhoneNumber?: string;
  qualityRating?: string;
  message: string;
}

export const CLOUD_SECRET_KEYS = {
  accessToken: "whatsapp_cloud_token",
  phoneNumberId: "whatsapp_cloud_phone_id",
  wabaId: "whatsapp_cloud_waba_id",
  appSecret: "whatsapp_cloud_app_secret",
  verifyToken: "whatsapp_cloud_verify_token",
} as const;

export const CLOUD_SETTING_KEYS = {
  transportMode: "whatsapp_transport_mode",
  monthlyUsagePrefix: "whatsapp_cloud_service_usage_",
} as const;

/** Normalize an Algerian or international phone number to digits-only E.164 (no '+'). */
export function normalizeCloudPhone(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }
  if (digits.startsWith("2130") && digits.length === 13 && /^2130[567]/.test(digits)) {
    return `213${digits.slice(4)}`;
  }
  if (digits.startsWith("213") && digits.length === 12) return digits;
  if (digits.startsWith("0") && digits.length === 10 && /^0[567]/.test(digits)) {
    return `213${digits.slice(1)}`;
  }
  if (digits.length === 9 && /^[567]/.test(digits)) {
    return `213${digits}`;
  }
  return digits;
}

/** Timing-safe verification of Meta's X-Hub-Signature-256 webhook header. */
export function verifyCloudWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string,
): boolean {
  if (!signatureHeader || !appSecret.trim()) return false;
  const expected = `sha256=${createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")}`;
  const left = Buffer.from(signatureHeader.trim(), "utf8");
  const right = Buffer.from(expected, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export async function getWhatsAppTransportMode(
  context: ServiceContext,
): Promise<WhatsAppTransportMode> {
  const row = await context.prisma.setting.findUnique({
    where: { key: CLOUD_SETTING_KEYS.transportMode },
  });
  return row?.value === "cloud_api" ? "cloud_api" : "baileys";
}

export async function setWhatsAppTransportMode(
  context: ServiceContext,
  mode: WhatsAppTransportMode,
): Promise<void> {
  await context.prisma.setting.upsert({
    where: { key: CLOUD_SETTING_KEYS.transportMode },
    create: { key: CLOUD_SETTING_KEYS.transportMode, value: mode },
    update: { value: mode },
  });
}

export async function loadWhatsAppCloudCredentials(
  context: ServiceContext,
): Promise<WhatsAppCloudCredentials | null> {
  const [accessToken, phoneNumberId, wabaId, appSecret, verifyToken] =
    await Promise.all([
      getSecret(context, CLOUD_SECRET_KEYS.accessToken),
      getSecret(context, CLOUD_SECRET_KEYS.phoneNumberId),
      getSecret(context, CLOUD_SECRET_KEYS.wabaId),
      getSecret(context, CLOUD_SECRET_KEYS.appSecret),
      getSecret(context, CLOUD_SECRET_KEYS.verifyToken),
    ]);
  if (!accessToken?.trim() || !phoneNumberId?.trim()) return null;
  return {
    accessToken: accessToken.trim(),
    phoneNumberId: phoneNumberId.trim(),
    wabaId: wabaId?.trim() || undefined,
    appSecret: appSecret?.trim() || undefined,
    verifyToken: verifyToken?.trim() || undefined,
  };
}

export async function saveWhatsAppCloudCredentials(
  context: ServiceContext,
  creds: Partial<WhatsAppCloudCredentials>,
): Promise<void> {
  for (const [field, secretKey] of Object.entries(CLOUD_SECRET_KEYS) as Array<
    [keyof WhatsAppCloudCredentials, string]
  >) {
    const val = creds[field];
    if (typeof val === "string" && val.trim().length > 0) {
      await setSecret(context, secretKey, val.trim());
    }
  }
}

export async function deleteWhatsAppCloudCredentials(
  context: ServiceContext,
): Promise<void> {
  for (const secretKey of Object.values(CLOUD_SECRET_KEYS)) {
    await deleteSecret(context, secretKey);
  }
}

export async function getWhatsAppCloudCredentialFlags(
  context: ServiceContext,
): Promise<Record<keyof WhatsAppCloudCredentials, boolean>> {
  const [accessToken, phoneNumberId, wabaId, appSecret, verifyToken] =
    await Promise.all([
      hasSecret(context, CLOUD_SECRET_KEYS.accessToken),
      hasSecret(context, CLOUD_SECRET_KEYS.phoneNumberId),
      hasSecret(context, CLOUD_SECRET_KEYS.wabaId),
      hasSecret(context, CLOUD_SECRET_KEYS.appSecret),
      hasSecret(context, CLOUD_SECRET_KEYS.verifyToken),
    ]);
  return { accessToken, phoneNumberId, wabaId, appSecret, verifyToken };
}

function monthKey(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${CLOUD_SETTING_KEYS.monthlyUsagePrefix}${y}-${m}`;
}

export async function getMonthlyCloudServiceUsage(
  context: ServiceContext,
  now = new Date(),
): Promise<{ used: number; freeLimit: number; remainingFree: number; overFreeQuota: boolean }> {
  const row = await context.prisma.setting.findUnique({
    where: { key: monthKey(now) },
  });
  const used = Math.max(0, Number.parseInt(row?.value ?? "0", 10) || 0);
  const remainingFree = Math.max(0, FREE_MONTHLY_SERVICE_LIMIT - used);
  return {
    used,
    freeLimit: FREE_MONTHLY_SERVICE_LIMIT,
    remainingFree,
    overFreeQuota: used >= FREE_MONTHLY_SERVICE_LIMIT,
  };
}

export async function incrementMonthlyCloudServiceUsage(
  context: ServiceContext,
  now = new Date(),
): Promise<number> {
  const key = monthKey(now);
  const incrementInTx = async (tx: ServiceContext["prisma"]) => {
    const row = await tx.setting.findUnique({ where: { key } });
    const next = (Number.parseInt(row?.value ?? "0", 10) || 0) + 1;
    await tx.setting.upsert({
      where: { key },
      create: { key, value: String(next) },
      update: { value: String(next) },
    });
    return next;
  };
  if (typeof context.prisma.$transaction === "function") {
    return context.prisma.$transaction(async (tx) =>
      incrementInTx(tx as unknown as ServiceContext["prisma"]),
    );
  }
  return incrementInTx(context.prisma);
}

/** Non-mutating verification probe against Meta Graph API. */
export async function testWhatsAppCloudConnection(
  creds: WhatsAppCloudCredentials,
): Promise<WhatsAppCloudTestResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const url = `${META_GRAPH_BASE}/${encodeURIComponent(creds.phoneNumberId)}?fields=verified_name,display_phone_number,quality_rating`;
    const res = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${creds.accessToken}` },
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as {
      verified_name?: string;
      display_phone_number?: string;
      quality_rating?: string;
      error?: { message?: string };
    };
    if (!res.ok) {
      return {
        ok: false,
        message: body.error?.message || `Meta Cloud API returned HTTP ${res.status}.`,
      };
    }
    return {
      ok: true,
      verifiedName: body.verified_name,
      displayPhoneNumber: body.display_phone_number,
      qualityRating: body.quality_rating,
      message: `Connected to ${body.verified_name ?? "WhatsApp Business"} (${body.display_phone_number ?? creds.phoneNumberId}).`,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Failed to reach Meta Graph API.",
    };
  } finally {
    clearTimeout(timeout);
  }
}

/** Send a free-form text reply inside an open 24h customer window (or 72h CTWA window). */
export async function sendWhatsAppCloudText(
  creds: WhatsAppCloudCredentials,
  toPhone: string,
  text: string,
): Promise<WhatsAppCloudSendResult> {
  const to = normalizeCloudPhone(toPhone);
  if (to.length < 10) {
    return { ok: false, error: "Invalid destination phone number." };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const url = `${META_GRAPH_BASE}/${encodeURIComponent(creds.phoneNumberId)}/messages`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${creds.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: { preview_url: false, body: text },
      }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      return {
        ok: false,
        statusCode: res.status,
        error: body.error?.message || `Cloud API HTTP ${res.status}`,
      };
    }
    return {
      ok: true,
      messageId: body.messages?.[0]?.id,
      statusCode: res.status,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Cloud API request failed.",
    };
  } finally {
    clearTimeout(timeout);
  }
}

/** Send an approved Meta Utility / Marketing Template outside the 24h service window. */
export async function sendWhatsAppCloudTemplate(
  creds: WhatsAppCloudCredentials,
  toPhone: string,
  templateName: string,
  languageCode: "ar" | "fr" | "en",
  bodyParams: readonly string[],
): Promise<WhatsAppCloudSendResult> {
  const to = normalizeCloudPhone(toPhone);
  if (to.length < 10) {
    return { ok: false, error: "Invalid destination phone number." };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const url = `${META_GRAPH_BASE}/${encodeURIComponent(creds.phoneNumberId)}/messages`;
    const components =
      bodyParams.length > 0
        ? [
            {
              type: "body",
              parameters: bodyParams.map((value) => ({ type: "text", text: value })),
            },
          ]
        : undefined;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${creds.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "template",
        template: {
          name: templateName,
          language: { code: languageCode },
          ...(components ? { components } : {}),
        },
      }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      return {
        ok: false,
        statusCode: res.status,
        error: body.error?.message || `Cloud API HTTP ${res.status}`,
      };
    }
    return {
      ok: true,
      messageId: body.messages?.[0]?.id,
      statusCode: res.status,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Cloud API template send failed.",
    };
  } finally {
    clearTimeout(timeout);
  }
}
