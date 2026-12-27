import { openSealedJson, type SealedBox } from "@/crypto/e2ee";
import type { AutonomousVault, MobileOrder } from "@/storage/types";

interface StorefrontReceiptRow {
  receiptId: string;
  createdAt: string;
  sealedBox?: SealedBox;
  plaintext?: {
    orderNumber?: string;
    customerName: string;
    customerPhone: string;
    wilayaCode: string;
    commune: string;
    address?: string;
    deliveryMode?: "home" | "stopdesk";
    productId: string;
    productName: string;
    quantity: number;
    unitPriceDzd: number;
    shippingFeeDzd: number;
  };
}

/**
 * Autonomous PC-Off Storefront Receipt Puller:
 * Connects directly to shop.sahelflow.com (Cloudflare Edge) using the shop's
 * read-only receipt token stored in Android Keystore so new customer orders arrive
 * on the seller's phone within seconds — even when the Windows PC is completely OFF.
 */
export async function pullLiveStorefrontOrders(params: {
  storefrontBaseUrl: string;
  vault: AutonomousVault | null;
  encryptionPrivateKey?: string;
  existingOrderIds: ReadonlySet<string>;
  fetchImpl?: typeof fetch;
}): Promise<MobileOrder[]> {
  const { storefrontBaseUrl, vault, encryptionPrivateKey, existingOrderIds } = params;
  const fetchImpl = params.fetchImpl ?? fetch;
  if (!vault?.storefrontSlug || !vault.storefrontReceiptToken) {
    return [];
  }

  try {
    const res = await fetchImpl(
      `${storefrontBaseUrl}/v1/storefront/${encodeURIComponent(vault.storefrontSlug)}/mobile-receipts`,
      {
        headers: {
          Authorization: `Bearer ${vault.storefrontReceiptToken}`,
          Accept: "application/json",
        },
      },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { receipts?: StorefrontReceiptRow[] };
    const imported: MobileOrder[] = [];

    for (const row of data.receipts ?? []) {
      const id = `sf_rcpt_${row.receiptId}`;
      if (existingOrderIds.has(id)) continue;

      let payload = row.plaintext ?? null;
      if (!payload && row.sealedBox && encryptionPrivateKey) {
        try {
          payload = openSealedJson<NonNullable<StorefrontReceiptRow["plaintext"]>>(
            row.sealedBox,
            encryptionPrivateKey,
          );
        } catch {
          continue;
        }
      }
      if (!payload) continue;

      const qty = Math.max(1, Number(payload.quantity) || 1);
      const unit = Math.max(0, Number(payload.unitPriceDzd) || 0);
      const fee = Math.max(0, Number(payload.shippingFeeDzd) || 0);
      const subtotal = qty * unit;

      imported.push({
        id,
        orderNumber: payload.orderNumber ?? `WEB-${row.receiptId.slice(0, 5).toUpperCase()}`,
        customerName: payload.customerName,
        customerPhone: payload.customerPhone,
        wilayaCode: payload.wilayaCode.padStart(2, "0"),
        commune: payload.commune,
        address: payload.address ?? payload.commune,
        status: "pending",
        riskLevel: "low",
        items: [
          {
            productId: payload.productId,
            productName: payload.productName,
            quantity: qty,
            unitPriceDzd: unit,
          },
        ],
        subtotalDzd: subtotal,
        shippingFeeDzd: fee,
        totalDzd: subtotal + fee,
        deliveryMode: payload.deliveryMode === "stopdesk" ? "stopdesk" : "home",
        source: "storefront",
        callAttempts: 0,
        createdAt: row.createdAt,
        updatedAt: row.createdAt,
      });
    }

    return imported;
  } catch {
    return [];
  }
}
