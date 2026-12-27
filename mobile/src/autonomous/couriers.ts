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
  reconciliationPayload: Record<string, unknown>;
}

export interface DirectDispatchError {
  ok: false;
  error: string;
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
    // Scale gracefully for southern wilayas based on wilaya baseline ratio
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

/**
 * Autonomous PC-Off Courier Dispatch:
 * React Native native `fetch` has ZERO CORS limits, so when the seller's Windows PC
 * is off, the phone dispatches directly to Yalidine / Guepex / ZR Express / EcoTrack / NOEST
 * using credentials decrypted inside Android Keystore — and emits an idempotent
 * `reconciliationPayload` (`command.deliveries.record_direct`) so the PC imports the
 * exact tracking number without creating a duplicate shipment when it wakes up.
 */
export async function dispatchParcelDirect(params: {
  order: MobileOrder;
  carrier: CarrierCredential;
  deliveryMode: DeliveryMode;
  shippingFeeDzd: number;
  shopName: string;
  fetchImpl?: typeof fetch;
}): Promise<DirectDispatchResult | DirectDispatchError> {
  const { order, carrier, deliveryMode, shippingFeeDzd } = params;
  const fetchImpl = params.fetchImpl ?? fetch;
  const wilaya = wilayaByCode(order.wilayaCode);
  const totalCod = order.subtotalDzd + shippingFeeDzd;
  const productSummary = order.items
    .map((item) => `${item.quantity}x ${item.productName}`)
    .join(", ");

  // Interactive demo credentials produce realistic local tracking numbers cleanly
  if (isDemoCredential(carrier)) {
    const prefix: Record<CarrierId, string> = {
      yalidine: "YAL",
      guepex: "GPX",
      zr_express: "ZRE",
      ecotrack: "ECO",
      noest: "NST",
    };
    const trackingNumber = `${prefix[carrier.carrierId]}-${order.wilayaCode}-${Math.floor(1000000 + Math.random() * 8999999)}`;
    return {
      ok: true,
      carrierId: carrier.carrierId,
      trackingNumber,
      shippingFeeDzd,
      directMode: "demo_simulated",
      reconciliationPayload: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        carrierId: carrier.carrierId,
        trackingNumber,
        deliveryMode,
        shippingFeeDzd,
        totalCodDzd: totalCod,
        dispatchedAt: new Date().toISOString(),
      },
    };
  }

  try {
    let trackingNumber = "";
    let labelUrl: string | undefined;

    if (carrier.carrierId === "yalidine" || carrier.carrierId === "guepex") {
      const res = await fetchImpl(`${carrier.apiUrl.replace(/\/$/, "")}/parcels/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-ID": carrier.apiId ?? "",
          "X-API-TOKEN": carrier.apiToken,
        },
        body: JSON.stringify([
          {
            order_id: order.orderNumber,
            firstname: order.customerName.split(" ")[0] ?? order.customerName,
            familyname: order.customerName.split(" ").slice(1).join(" ") || "-",
            contact_phone: order.customerPhone,
            address: order.address || order.commune,
            to_commune_name: order.commune,
            to_wilaya_name: wilaya.fr,
            product_list: productSummary,
            price: totalCod,
            is_stopdesk: deliveryMode === "stopdesk",
            has_exchange: false,
          },
        ]),
      });
      const json = (await res.json().catch(() => ({}))) as Record<
        string,
        { tracking?: string; label?: string; message?: string }
      >;
      if (!res.ok) {
        return { ok: false, error: `CARRIER_HTTP_${res.status}` };
      }
      const entry = json[order.orderNumber] ?? Object.values(json)[0];
      trackingNumber = entry?.tracking ?? "";
      labelUrl = entry?.label;
    } else if (carrier.carrierId === "zr_express") {
      const res = await fetchImpl(`${carrier.apiUrl.replace(/\/$/, "")}/add_colis`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          token: carrier.apiToken,
          key: carrier.apiId ?? "",
        },
        body: JSON.stringify({
          Colis: [
            {
              Tracking: order.orderNumber,
              TypeLivraison: deliveryMode === "stopdesk" ? "1" : "0",
              TypeColis: "0",
              Client: order.customerName,
              MobileA: order.customerPhone,
              Adresse: order.address || order.commune,
              IDWilaya: String(Number(order.wilayaCode)),
              Commune: order.commune,
              Total: String(totalCod),
              TProduit: productSummary,
            },
          ],
        }),
      });
      if (!res.ok) return { ok: false, error: `CARRIER_HTTP_${res.status}` };
      const json = (await res.json().catch(() => ({}))) as {
        Colis?: Array<{ Tracking?: string }>;
      };
      trackingNumber = json.Colis?.[0]?.Tracking ?? order.orderNumber;
    } else {
      // EcoTrack & NOEST compatible REST creation
      const res = await fetchImpl(`${carrier.apiUrl.replace(/\/$/, "")}/create/order`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${carrier.apiToken}`,
        },
        body: JSON.stringify({
          reference: order.orderNumber,
          nom_client: order.customerName,
          telephone: order.customerPhone,
          adresse: order.address || order.commune,
          commune: order.commune,
          code_wilaya: Number(order.wilayaCode),
          montant: totalCod,
          produit: productSummary,
          stop_desk: deliveryMode === "stopdesk" ? 1 : 0,
        }),
      });
      if (!res.ok) return { ok: false, error: `CARRIER_HTTP_${res.status}` };
      const json = (await res.json().catch(() => ({}))) as {
        tracking?: string;
        reference?: string;
      };
      trackingNumber = json.tracking ?? json.reference ?? order.orderNumber;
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
        orderNumber: order.orderNumber,
        carrierId: carrier.carrierId,
        trackingNumber,
        deliveryMode,
        shippingFeeDzd,
        totalCodDzd: totalCod,
        dispatchedAt: new Date().toISOString(),
      },
    };
  } catch {
    return { ok: false, error: "CARRIER_NETWORK_ERROR" };
  }
}
