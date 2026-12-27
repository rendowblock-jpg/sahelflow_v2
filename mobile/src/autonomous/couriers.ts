import { wilayaByCode } from "@/data/algeria-wilayas";
import type {
  CarrierCredential,
  CarrierId,
  DeliveryMode,
  MobileOrder,
} from "@/storage/types";

export interface CarrierQuote {
  carrierId: CarrierId;
  label: string;
  feeDzd: number;
  isCheapest: boolean;
  credential: CarrierCredential;
}

export interface DirectDispatchResult {
  ok: true;
  carrierId: CarrierId;
  trackingNumber: string;
  shippingFeeDzd: number;
  labelUrl?: string;
  directMode: "live_api" | "demo_simulated";
  /** Strict Desktop `recordDirectDeliveryPayload` schema (`command.deliveries.record_direct`). */
  reconciliationPayload: {
    orderId: string;
    expectedVersion: number;
    provider: CarrierId;
    trackingNumber: string;
    labelUrl?: string;
    cost: number;
    dispatchedAt: string;
  };
}

export interface DirectDispatchError {
  ok: false;
  error: string;
}

const PRIVATE_HOST_REGEX =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\]|172\.(1[6-9]|2\d|3[0-1])\.)/i;
const IPV4_REGEX = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * Enforces HTTPS + public non-private carrier origin allowlist (Audit P1-26).
 */
export function validateCarrierBaseUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (!host || !host.includes(".") || host.endsWith(".local") || host.endsWith(".internal")) {
      return null;
    }
    if (PRIVATE_HOST_REGEX.test(host) || IPV4_REGEX.test(host)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Smart Carrier Comparator: ranks all enabled Algerian couriers for a specific
 * wilaya and delivery mode (Home vs Stop-Desk), highlighting the lowest cost.
 */
export function compareCarriers(
  carriers: readonly CarrierCredential[],
  wilayaCode: string,
  deliveryMode: DeliveryMode,
): CarrierQuote[] {
  const wilaya = wilayaByCode(wilayaCode);
  const enabled = carriers.filter((c) => c.enabled);
  const quotes = enabled.map((credential) => {
    const base =
      deliveryMode === "stopdesk" ? credential.defaultDeskFeeDzd : credential.defaultHomeFeeDzd;
    const algiersRef = deliveryMode === "stopdesk" ? 300 : 400;
    const wilayaBase = deliveryMode === "stopdesk" ? wilaya.deskFee : wilaya.homeFee;
    const feeDzd = Math.round((base + wilayaBase - algiersRef) / 50) * 50;
    return {
      carrierId: credential.carrierId,
      label: credential.label,
      feeDzd: Math.max(250, feeDzd),
      isCheapest: false,
      credential,
    };
  });

  quotes.sort((a, b) => a.feeDzd - b.feeDzd);
  if (quotes[0]) quotes[0].isCheapest = true;
  return quotes;
}

function isDemoCredential(cred: CarrierCredential): boolean {
  return cred.apiToken.startsWith("demo-");
}

function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("213") && digits.length === 12) return `0${digits.slice(3)}`;
  if (digits.length === 9 && /^[567]/.test(digits)) return `0${digits}`;
  return digits;
}

function safeHttpsLabelUrl(candidate: unknown): string | undefined {
  if (typeof candidate !== "string" || !candidate.trim()) return undefined;
  try {
    const u = new URL(candidate.trim());
    return u.protocol === "https:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Autonomous PC-Off Courier Dispatch (Audit P1-26):
 * Mirrors Desktop's live-verified Algerian carrier wire contracts:
 * - Yalidine / Guepex: `POST /parcels/` with `from_wilaya_name`, duplicated single-token `familyname`,
 *   `freeshipping: true`, `stopdesk_id`, requires `success !== false` and non-empty `tracking`.
 * - EcoTrack v1: `POST /api/v1/create/order?<query>` with `Authorization: Bearer`, requires
 *   `success === true` and non-empty `tracking`.
 * - NOEST: `POST` `application/x-www-form-urlencoded` with `api_token` + `user_guid`, requires
 *   `success === true` and non-empty `tracking`.
 * - ZR Express v1: `POST /add_colis` with `IDWilaya` numeric/padded, requires `MessageRetour === "Good"`
 *   and non-empty `Tracking` (never falls back to `order.orderNumber`).
 */
export async function dispatchParcelDirect(params: {
  order: MobileOrder;
  carrier: CarrierCredential;
  deliveryMode: DeliveryMode;
  shippingFeeDzd: number;
  shopName: string;
  isDemoMode?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<DirectDispatchResult | DirectDispatchError> {
  const { order, carrier, deliveryMode, shippingFeeDzd } = params;
  const fetchImpl = params.fetchImpl ?? fetch;
  const wilaya = wilayaByCode(order.wilayaCode);
  const totalCod = Math.round(order.subtotalDzd + shippingFeeDzd);
  const productSummary = order.items
    .map((item) => `${item.productName} x${item.quantity}`)
    .join(", ");
  const expectedVersion = Math.max(1, order.version ?? 1);
  const dispatchedAt = new Date().toISOString();

  // Interactive demo credentials produce local tracking numbers ONLY when explicitly in demo mode or demo token
  if (params.isDemoMode || isDemoCredential(carrier)) {
    const prefix: Record<CarrierId, string> = {
      yalidine: "YAL",
      guepex: "GPX",
      zr_express: "ZRE",
      ecotrack: "ECO",
      noest: "NST",
    };
    const numericSuffix = String(Date.now()).slice(-7);
    const trackingNumber = `${prefix[carrier.carrierId]}-${order.wilayaCode}-${numericSuffix}`;
    return {
      ok: true,
      carrierId: carrier.carrierId,
      trackingNumber,
      shippingFeeDzd,
      directMode: "demo_simulated",
      reconciliationPayload: {
        orderId: order.id,
        expectedVersion,
        provider: carrier.carrierId,
        trackingNumber,
        cost: shippingFeeDzd,
        dispatchedAt,
      },
    };
  }

  const safeBase = validateCarrierBaseUrl(carrier.apiUrl);
  if (!safeBase) {
    return { ok: false, error: "CARRIER_URL_UNSAFE" };
  }

  try {
    let trackingNumber = "";
    let labelUrl: string | undefined;
    const baseClean = safeBase.toString().replace(/\/$/, "");
    const cleanPhone = normalizePhone(order.customerPhone);

    if (carrier.carrierId === "yalidine" || carrier.carrierId === "guepex") {
      if (!carrier.apiId || !carrier.apiToken) {
        return { ok: false, error: "CARRIER_CREDENTIALS_INCOMPLETE" };
      }
      const nameParts = order.customerName.trim().split(/\s+/).filter(Boolean);
      const firstname = nameParts[0] ?? "Client";
      const familyname = nameParts.length > 1 ? nameParts.slice(1).join(" ") : firstname;
      const stopdeskNum = carrier.stopDeskId ? Number.parseInt(carrier.stopDeskId, 10) : Number.NaN;
      const isStopdesk = deliveryMode === "stopdesk" && Number.isFinite(stopdeskNum);

      const res = await fetchImpl(`${baseClean}/parcels/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-ID": carrier.apiId,
          "X-API-TOKEN": carrier.apiToken,
        },
        body: JSON.stringify([
          {
            order_id: order.orderNumber,
            from_wilaya_name: carrier.fromWilaya ?? "Alger",
            firstname,
            familyname,
            contact_phone: cleanPhone,
            address: order.address || order.commune,
            to_commune_name: order.commune,
            to_wilaya_name: wilaya.fr,
            product_list: productSummary,
            price: totalCod,
            do_insurance: false,
            declared_value: totalCod,
            length: 1,
            width: 1,
            height: 1,
            weight: 1,
            freeshipping: true,
            is_stopdesk: isStopdesk,
            ...(isStopdesk ? { stopdesk_id: stopdeskNum } : {}),
            has_exchange: false,
          },
        ]),
      });
      if (!res.ok) return { ok: false, error: `CARRIER_HTTP_${res.status}` };
      const json = (await res.json().catch(() => null)) as Record<
        string,
        { success?: boolean; tracking?: string; label?: string; message?: string }
      > | null;
      if (!json) return { ok: false, error: "CARRIER_INVALID_RESPONSE" };
      const entry = json[order.orderNumber] ?? Object.values(json)[0];
      if (!entry || entry.success === false || !entry.tracking?.trim()) {
        return { ok: false, error: entry?.message || "CARRIER_REJECTED_PARCEL" };
      }
      trackingNumber = entry.tracking.trim();
      labelUrl = safeHttpsLabelUrl(entry.label);
    } else if (carrier.carrierId === "zr_express") {
      if (!carrier.apiId || !carrier.apiToken) {
        return { ok: false, error: "CARRIER_CREDENTIALS_INCOMPLETE" };
      }
      const res = await fetchImpl(`${baseClean}/add_colis`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          token: carrier.apiToken,
          key: carrier.apiId,
        },
        body: JSON.stringify({
          Colis: [
            {
              Tracking: `SF-${order.orderNumber}`,
              TypeLivraison: deliveryMode === "stopdesk" ? 1 : 0,
              TypeColis: 0,
              Confrimee: 1,
              Client: order.customerName,
              MobileA: cleanPhone,
              MobileB: "",
              Adresse: order.address || order.commune,
              IDWilaya: String(Number(order.wilayaCode)).padStart(2, "0"),
              Commune: order.commune,
              Total: totalCod,
              Note: order.notes ?? "",
              TProduit: productSummary,
              id_Externe: order.orderNumber,
              Source: "SahelFlow",
            },
          ],
        }),
      });
      if (!res.ok) return { ok: false, error: `CARRIER_HTTP_${res.status}` };
      const json = (await res.json().catch(() => null)) as {
        Colis?: Array<{ MessageRetour?: string; Tracking?: string; suivi?: string }>;
      } | null;
      const entry = json?.Colis?.[0];
      if (!entry || entry.MessageRetour !== "Good") {
        return { ok: false, error: entry?.MessageRetour || "CARRIER_REJECTED_PARCEL" };
      }
      trackingNumber = (entry.Tracking ?? entry.suivi ?? "").trim();
    } else if (carrier.carrierId === "ecotrack") {
      // True-EcoTrack v1 contract: query string + Authorization: Bearer
      const targetUrl = new URL(
        baseClean.endsWith("/create/order") ? baseClean : `${baseClean}/create/order`,
      );
      targetUrl.searchParams.set("reference", order.orderNumber);
      targetUrl.searchParams.set("nom_client", order.customerName);
      targetUrl.searchParams.set("telephone", cleanPhone);
      targetUrl.searchParams.set("adresse", order.address || order.commune);
      targetUrl.searchParams.set("commune", order.commune);
      targetUrl.searchParams.set("code_wilaya", String(Number(order.wilayaCode)));
      targetUrl.searchParams.set("montant", String(totalCod));
      targetUrl.searchParams.set("produit", productSummary);
      targetUrl.searchParams.set("type", "1");
      targetUrl.searchParams.set("stop_desk", deliveryMode === "stopdesk" ? "1" : "0");
      if (carrier.stopDeskId) {
        targetUrl.searchParams.set("code_postal", carrier.stopDeskId);
      }

      const res = await fetchImpl(targetUrl.toString(), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${carrier.apiToken}`,
          Accept: "application/json",
        },
      });
      if (!res.ok) return { ok: false, error: `CARRIER_HTTP_${res.status}` };
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        tracking?: string;
        message?: string;
      } | null;
      if (!json || json.success !== true || !json.tracking?.trim()) {
        return { ok: false, error: json?.message || "CARRIER_REJECTED_PARCEL" };
      }
      trackingNumber = json.tracking.trim();
      labelUrl = `${targetUrl.origin}/api/v1/get/order/label?tracking=${encodeURIComponent(trackingNumber)}`;
    } else {
      // NOEST contract: application/x-www-form-urlencoded with api_token + user_guid
      if (!carrier.apiId || !carrier.apiToken) {
        return { ok: false, error: "CARRIER_CREDENTIALS_INCOMPLETE" };
      }
      const form = new URLSearchParams({
        api_token: carrier.apiToken,
        user_guid: carrier.apiId,
        reference: order.orderNumber,
        client: order.customerName,
        phone: cleanPhone,
        adresse: order.address || order.commune,
        wilaya_id: String(Number(order.wilayaCode)),
        commune: order.commune,
        montant: String(totalCod),
        produit: productSummary,
        type_id: "1",
        stop_desk: deliveryMode === "stopdesk" ? "1" : "0",
      });
      if (carrier.stopDeskId) {
        form.set("station_code", carrier.stopDeskId);
      }
      const endpointUrl = baseClean.endsWith("/create/order")
        ? baseClean
        : `${baseClean}/create/order`;
      const res = await fetchImpl(endpointUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: form.toString(),
      });
      if (!res.ok) return { ok: false, error: `CARRIER_HTTP_${res.status}` };
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        tracking?: string;
        message?: string;
      } | null;
      if (!json || json.success !== true || !json.tracking?.trim()) {
        return { ok: false, error: json?.message || "CARRIER_REJECTED_PARCEL" };
      }
      trackingNumber = json.tracking.trim();
    }

    if (!trackingNumber) {
      return { ok: false, error: "CARRIER_NO_TRACKING_RETURNED" };
    }

    return {
      ok: true,
      carrierId: carrier.carrierId,
      trackingNumber,
      shippingFeeDzd,
      labelUrl,
      directMode: "live_api",
      reconciliationPayload: {
        orderId: order.id,
        expectedVersion,
        provider: carrier.carrierId,
        trackingNumber,
        ...(labelUrl ? { labelUrl } : {}),
        cost: shippingFeeDzd,
        dispatchedAt,
      },
    };
  } catch {
    return { ok: false, error: "CARRIER_NETWORK_ERROR" };
  }
}
