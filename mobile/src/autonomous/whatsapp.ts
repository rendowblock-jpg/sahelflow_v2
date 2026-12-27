import { Linking } from "react-native";

import type { AutonomousVault, MobileOrder } from "@/storage/types";

/**
 * Normalizes Algerian mobile numbers (05/06/07xxxxxxxx) to international 213xxxxxxxxx.
 */
export function normalizeDzWhatsAppPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("213") && digits.length === 12) return digits;
  if (digits.startsWith("0") && digits.length === 10) return `213${digits.slice(1)}`;
  if (digits.length === 9 && /^[567]/.test(digits)) return `213${digits}`;
  return digits;
}

export function buildConfirmationMessage(
  order: MobileOrder,
  shopName: string,
  kind: "confirm" | "relance" | "shipped",
): string {
  const product = order.items[0]?.productName ?? "المنتج";
  if (kind === "relance") {
    return `السلام عليكم ${order.customerName}، حاولنا الاتصال بك من متجر ${shopName} لتأكيد طلبك (${product} - ${order.totalDzd} دج). يرجى الرد علينا لتأكيد الشحن.`;
  }
  if (kind === "shipped") {
    const tracking = order.trackingNumber ? ` رقم التتبع: ${order.trackingNumber}` : "";
    return `مرحباً ${order.customerName}، تم شحن طلبك (${order.orderNumber}) من ${shopName} بنجاح!${tracking} شكراً لثقتك بنا.`;
  }
  return `السلام عليكم ${order.customerName}، شكراً لطلبك من ${shopName} (${product} - المجموع ${order.totalDzd} دج). هل يمكنك تأكيد العنوان في ${order.commune} لإرسال الطرد اليوم؟`;
}

/**
 * 1-tap native SIM dialer call.
 */
export async function callCustomerPhone(rawPhone: string): Promise<boolean> {
  const clean = rawPhone.replace(/[^\d+]/g, "");
  if (!clean) return false;
  try {
    await Linking.openURL(`tel:${clean}`);
    return true;
  } catch {
    return false;
  }
}

/**
 * 1-tap native WhatsApp deep-link with pre-filled Arabic/Darija message
 * (works instantaneously even when the Windows PC and Baileys are completely OFF!).
 */
export async function openPhoneWhatsApp(rawPhone: string, text: string): Promise<boolean> {
  const intl = normalizeDzWhatsAppPhone(rawPhone);
  if (!intl) return false;
  try {
    await Linking.openURL(`https://wa.me/${intl}?text=${encodeURIComponent(text)}`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Direct Autonomous Meta WhatsApp Cloud API sender (when BYOK Cloud API credentials
 * are synced in Android Keystore — sends straight from phone even when PC is OFF).
 */
export async function sendWhatsAppCloudApiDirect(params: {
  vault: AutonomousVault | null;
  toPhone: string;
  body: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; messageId: string } | { ok: false; error: string }> {
  const cfg = params.vault?.whatsappCloudApi;
  if (!cfg?.phoneNumberId || !cfg.accessToken) {
    return { ok: false, error: "CLOUD_API_NOT_CONFIGURED" };
  }
  const intl = normalizeDzWhatsAppPhone(params.toPhone);
  const fetchImpl = params.fetchImpl ?? fetch;

  try {
    const res = await fetchImpl(
      `https://graph.facebook.com/v22.0/${encodeURIComponent(cfg.phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: intl,
          type: "text",
          text: { body: params.body },
        }),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      return { ok: false, error: json.error?.message ?? `META_HTTP_${res.status}` };
    }
    return { ok: true, messageId: json.messages?.[0]?.id ?? `wa_${Date.now()}` };
  } catch {
    return { ok: false, error: "META_NETWORK_ERROR" };
  }
}
