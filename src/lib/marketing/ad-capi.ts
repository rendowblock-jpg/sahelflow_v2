/**
 * Multi-Platform Server-Side Conversions API (TikTok Events API v1.3 +
 * Snapchat CAPI v3) — BYOK seller-owned credentials, zero App Review needed.
 *
 * Fires on real Algerian COD outcomes (`checkout`, `confirmed`, `delivered`)
 * so fake or unconfirmed COD orders never poison media-buyer ad pixels.
 */
import "server-only";

import { createHash } from "node:crypto";

import type { ServiceContext } from "@/lib/data/service-base";
import { deleteSecret, getSecret, hasSecret, setSecret } from "@/lib/secrets";

export type AdCapiPlatform = "tiktok" | "snapchat";
export type AdCapiStage = "checkout" | "confirmed" | "delivered";

export const AD_CAPI_SECRETS = {
  tiktokPixelId: "tiktok_capi_pixel_id",
  tiktokAccessToken: "tiktok_capi_access_token",
  snapchatPixelId: "snapchat_capi_pixel_id",
  snapchatAccessToken: "snapchat_capi_access_token",
} as const;

export const AD_CAPI_SETTINGS = {
  tiktokEnabled: "tiktok_capi_enabled",
  tiktokStage: "tiktok_capi_stage",
  snapchatEnabled: "snapchat_capi_enabled",
  snapchatStage: "snapchat_capi_stage",
} as const;

export interface AdCapiOrderPayload {
  orderId: string;
  orderNumber: string;
  phone: string;
  wilaya: string;
  totalPriceDzd: number;
  currency?: string;
  items: Array<{ id: string; name: string; quantity: number; unitPrice: number }>;
  eventTimeSec: number;
  stage: AdCapiStage;
  clientIp?: string;
  userAgent?: string;
  ttclid?: string;
  scClickId?: string;
}

export function sha256Lower(value: string): string {
  return createHash("sha256").update(value.trim().toLowerCase(), "utf8").digest("hex");
}

export function normalizePhoneForCapi(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00213")) return `+${digits.slice(2)}`;
  if (digits.startsWith("213") && digits.length === 12) return `+${digits}`;
  if (digits.startsWith("0") && digits.length === 10 && /^0[567]/.test(digits)) {
    return `+213${digits.slice(1)}`;
  }
  if (digits.length === 9 && /^[567]/.test(digits)) return `+213${digits}`;
  return digits ? `+${digits}` : "";
}

/** TikTok Events API v1.3 — https://business-api.tiktok.com/open_api/v1.3/event/track/ */
export async function sendTikTokServerEvent(
  creds: { pixelId: string; accessToken: string },
  payload: AdCapiOrderPayload,
  timeoutMs = 12_000,
): Promise<{ ok: boolean; status?: number; error?: string }> {
  const eventName =
    payload.stage === "checkout" ? "PlaceAnOrder" : "CompletePayment";
  const normalizedPhone = normalizePhoneForCapi(payload.phone);
  const body = {
    event_source: "web",
    event_source_id: creds.pixelId.trim(),
    data: [
      {
        event: eventName,
        event_time: payload.eventTimeSec,
        event_id: `${payload.stage}:${payload.orderId}`,
        user: {
          ...(normalizedPhone ? { phone: sha256Lower(normalizedPhone) } : {}),
          external_id: sha256Lower(payload.orderId),
          ...(payload.ttclid ? { ttclid: payload.ttclid } : {}),
          ...(payload.clientIp ? { ip: payload.clientIp } : {}),
          ...(payload.userAgent ? { user_agent: payload.userAgent } : {}),
        },
        properties: {
          currency: payload.currency ?? "DZD",
          value: payload.totalPriceDzd,
          order_id: payload.orderNumber,
          contents: payload.items.map((item) => ({
            content_id: item.id,
            content_name: item.name,
            quantity: item.quantity,
            price: item.unitPrice,
          })),
        },
      },
    ],
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      "https://business-api.tiktok.com/open_api/v1.3/event/track/",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Access-Token": creds.accessToken.trim(),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      },
    );
    if (!res.ok) {
      return { ok: false, status: res.status, error: `TikTok API HTTP ${res.status}` };
    }
    const json = (await res.json().catch(() => ({}))) as {
      code?: number;
      message?: string;
    };
    if (typeof json.code === "number" && json.code !== 0) {
      return { ok: false, status: res.status, error: json.message || `TikTok error ${json.code}` };
    }
    return { ok: true, status: res.status };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "TikTok CAPI request failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Snapchat Conversions API v3 — https://tr.snapchat.com/v3/{pixelId}/events
 * Per Snapchat v3 spec: phone numbers must be digits-only (no leading '+') before SHA-256,
 * and authentication uses Authorization: Bearer (never query-string token leakage). */
export async function sendSnapchatServerEvent(
  creds: { pixelId: string; accessToken: string },
  payload: AdCapiOrderPayload,
  timeoutMs = 12_000,
): Promise<{ ok: boolean; status?: number; error?: string }> {
  const eventName =
    payload.stage === "checkout" ? "START_CHECKOUT" : "PURCHASE";
  const snapDigitsPhone = normalizePhoneForCapi(payload.phone).replace(/^\+/, "");
  const body = {
    data: [
      {
        event_name: eventName,
        action_source: "WEB",
        event_time: payload.eventTimeSec,
        event_id: `${payload.stage}:${payload.orderId}`,
        user_data: {
          ...(snapDigitsPhone ? { ph: [sha256Lower(snapDigitsPhone)] } : {}),
          ...(payload.clientIp ? { client_ip_address: payload.clientIp } : {}),
          ...(payload.userAgent ? { client_user_agent: payload.userAgent } : {}),
          ...(payload.scClickId ? { sc_click_id: payload.scClickId } : {}),
        },
        custom_data: {
          currency: payload.currency ?? "DZD",
          value: String(payload.totalPriceDzd),
          order_id: payload.orderNumber,
          num_items: String(
            payload.items.reduce((sum, item) => sum + item.quantity, 0),
          ),
        },
      },
    ],
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `https://tr.snapchat.com/v3/${encodeURIComponent(creds.pixelId.trim())}/events`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${creds.accessToken.trim()}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, status: res.status, error: `Snapchat API HTTP ${res.status}` };
    }
    return { ok: true, status: res.status };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Snapchat CAPI request failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function getAdCapiStatus(context: ServiceContext) {
  const [
    ttPixel,
    ttToken,
    scPixel,
    scToken,
    settings,
  ] = await Promise.all([
    hasSecret(context, AD_CAPI_SECRETS.tiktokPixelId),
    hasSecret(context, AD_CAPI_SECRETS.tiktokAccessToken),
    hasSecret(context, AD_CAPI_SECRETS.snapchatPixelId),
    hasSecret(context, AD_CAPI_SECRETS.snapchatAccessToken),
    context.prisma.setting.findMany({
      where: { key: { in: Object.values(AD_CAPI_SETTINGS) } },
    }),
  ]);
  const map = new Map(settings.map((s) => [s.key, s.value]));
  return {
    tiktok: {
      configured: ttPixel && ttToken,
      enabled: map.get(AD_CAPI_SETTINGS.tiktokEnabled) === "true",
      stage: (map.get(AD_CAPI_SETTINGS.tiktokStage) as AdCapiStage) || "confirmed",
    },
    snapchat: {
      configured: scPixel && scToken,
      enabled: map.get(AD_CAPI_SETTINGS.snapchatEnabled) === "true",
      stage: (map.get(AD_CAPI_SETTINGS.snapchatStage) as AdCapiStage) || "confirmed",
    },
  };
}

export async function saveAdCapiConfig(
  context: ServiceContext,
  input: {
    platform: AdCapiPlatform;
    enabled: boolean;
    stage: AdCapiStage;
    pixelId?: string;
    accessToken?: string;
  },
): Promise<void> {
  if (input.platform === "tiktok") {
    if (input.pixelId?.trim()) {
      await setSecret(context, AD_CAPI_SECRETS.tiktokPixelId, input.pixelId.trim());
    }
    if (input.accessToken?.trim()) {
      await setSecret(context, AD_CAPI_SECRETS.tiktokAccessToken, input.accessToken.trim());
    }
    await context.prisma.setting.upsert({
      where: { key: AD_CAPI_SETTINGS.tiktokEnabled },
      create: { key: AD_CAPI_SETTINGS.tiktokEnabled, value: String(input.enabled) },
      update: { value: String(input.enabled) },
    });
    await context.prisma.setting.upsert({
      where: { key: AD_CAPI_SETTINGS.tiktokStage },
      create: { key: AD_CAPI_SETTINGS.tiktokStage, value: input.stage },
      update: { value: input.stage },
    });
    return;
  }

  if (input.pixelId?.trim()) {
    await setSecret(context, AD_CAPI_SECRETS.snapchatPixelId, input.pixelId.trim());
  }
  if (input.accessToken?.trim()) {
    await setSecret(context, AD_CAPI_SECRETS.snapchatAccessToken, input.accessToken.trim());
  }
  await context.prisma.setting.upsert({
    where: { key: AD_CAPI_SETTINGS.snapchatEnabled },
    create: { key: AD_CAPI_SETTINGS.snapchatEnabled, value: String(input.enabled) },
    update: { value: String(input.enabled) },
  });
  await context.prisma.setting.upsert({
    where: { key: AD_CAPI_SETTINGS.snapchatStage },
    create: { key: AD_CAPI_SETTINGS.snapchatStage, value: input.stage },
    update: { value: input.stage },
  });
}

export async function deleteAdCapiConfig(
  context: ServiceContext,
  platform: AdCapiPlatform,
): Promise<void> {
  if (platform === "tiktok") {
    await deleteSecret(context, AD_CAPI_SECRETS.tiktokPixelId);
    await deleteSecret(context, AD_CAPI_SECRETS.tiktokAccessToken);
    await context.prisma.setting.upsert({
      where: { key: AD_CAPI_SETTINGS.tiktokEnabled },
      create: { key: AD_CAPI_SETTINGS.tiktokEnabled, value: "false" },
      update: { value: "false" },
    });
  } else {
    await deleteSecret(context, AD_CAPI_SECRETS.snapchatPixelId);
    await deleteSecret(context, AD_CAPI_SECRETS.snapchatAccessToken);
    await context.prisma.setting.upsert({
      where: { key: AD_CAPI_SETTINGS.snapchatEnabled },
      create: { key: AD_CAPI_SETTINGS.snapchatEnabled, value: "false" },
      update: { value: "false" },
    });
  }
}

/**
 * Non-blocking multi-platform CAPI dispatcher invoked on order checkout,
 * confirmation, and delivery. Never throws into caller flows.
 */
export async function fireMultiPlatformCapiForOrder(
  context: ServiceContext,
  orderId: string,
  stage: AdCapiStage,
  triggeredAt: Date = new Date(),
): Promise<void> {
  try {
    const status = await getAdCapiStatus(context);
    const runTikTok = status.tiktok.enabled && status.tiktok.configured && status.tiktok.stage === stage;
    const runSnap = status.snapchat.enabled && status.snapchat.configured && status.snapchat.stage === stage;
    if (!runTikTok && !runSnap) return;

    const order = await context.prisma.order.findFirst({
      where: { id: orderId, deletedAt: null },
      include: { customer: true, items: true },
    });
    if (!order || order.id.startsWith("demo-")) return;

    const payload: AdCapiOrderPayload = {
      orderId: order.id,
      orderNumber: order.orderNumber,
      phone: order.customer.phone,
      wilaya: order.wilaya,
      totalPriceDzd: order.totalPrice,
      items: order.items.map((item) => ({
        id: item.productId ?? item.id,
        name: item.productName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      })),
      eventTimeSec: Math.floor(triggeredAt.getTime() / 1000),
      stage,
    };

    const withRetry = async (
      fn: () => Promise<{ ok: boolean; status?: number; error?: string }>,
    ) => {
      const delays = [0, 1000, 3000];
      for (let i = 0; i < delays.length; i += 1) {
        if (delays[i]! > 0 && process.env.VITEST !== "true") {
          await new Promise((r) => setTimeout(r, delays[i]!));
        }
        const res = await fn();
        if (res.ok || (res.status !== undefined && res.status >= 400 && res.status < 500 && res.status !== 429)) {
          return res;
        }
      }
      return { ok: false, error: "CAPI retries exhausted" };
    };
    const tasks: Array<Promise<unknown>> = [];
    if (runTikTok) {
      const [pixelId, accessToken] = await Promise.all([
        getSecret(context, AD_CAPI_SECRETS.tiktokPixelId),
        getSecret(context, AD_CAPI_SECRETS.tiktokAccessToken),
      ]);
      if (pixelId && accessToken) {
        tasks.push(withRetry(() => sendTikTokServerEvent({ pixelId, accessToken }, payload)));
      }
    }
    if (runSnap) {
      const [pixelId, accessToken] = await Promise.all([
        getSecret(context, AD_CAPI_SECRETS.snapchatPixelId),
        getSecret(context, AD_CAPI_SECRETS.snapchatAccessToken),
      ]);
      if (pixelId && accessToken) {
        tasks.push(withRetry(() => sendSnapchatServerEvent({ pixelId, accessToken }, payload)));
      }
    }
    await Promise.allSettled(tasks);
  } catch {
    // Defense in depth — CAPI errors never block order lifecycle.
  }
}
