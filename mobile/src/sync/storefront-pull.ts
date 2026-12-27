import { openSealedJson, type SealedBox } from "@/crypto/e2ee";
import { readSyncMeta, writeSyncMeta } from "@/storage/db";
import type { AutonomousVault, MobileOrder, PairingCredentials } from "@/storage/types";

interface MobileStorefrontReceiptRow {
  relaySequence: number;
  receiptId: string;
  storefrontId: string;
  storefrontSlug: string;
  shopId: string;
  wilayaCode: string;
  deliveryMode: "home" | "desk";
  subtotalDzd: number;
  shippingDzd: number;
  totalDzd: number;
  createdAt: string;
  encryptedCustomer?: string;
  wrappedCustomerKey?: string;
  sealedBox?: SealedBox;
  lines?: Array<{ itemKey: string; quantity: number; unitPriceDzd: number }>;
  plaintext?: {
    orderNumber?: string;
    customerName: string;
    customerPhone: string;
    wilayaCode?: string;
    commune: string;
    address?: string;
    deliveryMode?: "home" | "stopdesk";
    productId?: string;
    productName?: string;
    quantity?: number;
    unitPriceDzd?: number;
    shippingFeeDzd?: number;
  };
}

/**
 * Autonomous PC-Off Storefront Receipt Puller (Audit P0-7):
 * Calls the exact Control Plane endpoint `GET /v1/mobile/storefront/receipts`
 * authenticated with the paired device's bearer token (`workspaceId`, `shopId`, `deviceId`, `after`).
 */
export async function pullLiveStorefrontOrders(params: {
  storefrontBaseUrl: string;
  credentials: PairingCredentials | null;
  vault: AutonomousVault | null;
  encryptionPrivateKey?: string;
  existingOrderIds: ReadonlySet<string>;
  fetchImpl?: typeof fetch;
}): Promise<MobileOrder[]> {
  const { storefrontBaseUrl, credentials, vault, encryptionPrivateKey, existingOrderIds } = params;
  const fetchImpl = params.fetchImpl ?? fetch;
  if (
    !credentials?.workspaceId ||
    !credentials.shopId ||
    !credentials.deviceId ||
    !credentials.deviceToken
  ) {
    return [];
  }
  if (!vault?.storefrontSlug && !vault?.storefrontId) {
    return [];
  }

  const cursorKey = `storefront_cursor:${credentials.workspaceId}:${credentials.shopId}`;
  const after = Number((await readSyncMeta(cursorKey)) ?? "0") || 0;

  try {
    const query = new URLSearchParams({
      workspaceId: credentials.workspaceId,
      shopId: credentials.shopId,
      deviceId: credentials.deviceId,
      after: String(after),
      limit: "50",
    });
    const res = await fetchImpl(
      `${storefrontBaseUrl.replace(/\/$/, "")}/v1/mobile/storefront/receipts?${query.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${credentials.deviceToken}`,
          Accept: "application/json",
        },
      },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      receipts?: MobileStorefrontReceiptRow[];
      nextCursor?: number;
    };

    const imported: MobileOrder[] = [];
    for (const row of data.receipts ?? []) {
      const id = `sf_rcpt_${row.receiptId}`;
      if (existingOrderIds.has(id)) continue;

      let customer = row.plaintext ?? null;
      if (!customer && row.sealedBox && encryptionPrivateKey) {
        try {
          customer = openSealedJson<NonNullable<MobileStorefrontReceiptRow["plaintext"]>>(
            row.sealedBox,
            encryptionPrivateKey,
          );
        } catch {
          customer = null;
        }
      }

      const items =
        row.lines && row.lines.length > 0
          ? row.lines.map((line) => ({
              productId: line.itemKey,
              productName: line.itemKey,
              quantity: Math.max(1, Number(line.quantity) || 1),
              unitPriceDzd: Math.max(0, Number(line.unitPriceDzd) || 0),
            }))
          : [
              {
                productId: customer?.productId ?? "storefront_item",
                productName: customer?.productName ?? "Storefront Order",
                quantity: Math.max(1, Number(customer?.quantity) || 1),
                unitPriceDzd: Math.max(0, Number(customer?.unitPriceDzd) || row.subtotalDzd || 0),
              },
            ];

      const subtotal = Number.isFinite(row.subtotalDzd)
        ? row.subtotalDzd
        : items.reduce((sum, i) => sum + i.quantity * i.unitPriceDzd, 0);
      const shipping = Number.isFinite(row.shippingDzd)
        ? row.shippingDzd
        : Math.max(0, Number(customer?.shippingFeeDzd) || 0);
      const total = Number.isFinite(row.totalDzd) ? row.totalDzd : subtotal + shipping;
      const wilayaCode = String(customer?.wilayaCode ?? row.wilayaCode ?? "16")
        .replace(/\D/g, "")
        .slice(0, 2)
        .padStart(2, "0");

      imported.push({
        id,
        orderNumber: customer?.orderNumber ?? `WEB-${row.receiptId.slice(0, 6).toUpperCase()}`,
        version: 1,
        noteVersion: 0,
        customerName: customer?.customerName ?? `Storefront #${row.receiptId.slice(0, 6)}`,
        customerPhone: customer?.customerPhone ?? "",
        wilayaCode: wilayaCode || "16",
        commune: customer?.commune ?? "",
        address: customer?.address ?? customer?.commune ?? "",
        status: "pending",
        riskLevel: "low",
        items,
        subtotalDzd: subtotal,
        shippingFeeDzd: shipping,
        totalDzd: total,
        deliveryMode:
          row.deliveryMode === "desk" || customer?.deliveryMode === "stopdesk"
            ? "stopdesk"
            : "home",
        source: "storefront",
        callAttempts: 0,
        createdAt: row.createdAt,
        updatedAt: row.createdAt,
      });
    }

    if (
      typeof data.nextCursor === "number" &&
      Number.isSafeInteger(data.nextCursor) &&
      data.nextCursor > after
    ) {
      await writeSyncMeta(cursorKey, String(data.nextCursor));
    }

    return imported;
  } catch {
    return [];
  }
}
