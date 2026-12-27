import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { requireAuth } from "@/lib/auth/server";
import { db } from "@/lib/db";
import {
  renderBatchA6LabelsHtml,
  type BatchLabelItem,
} from "@/lib/delivery/batch-a6-labels";
import { isStopDeskPlaceholder } from "@/lib/orders/stop-desk-address";

function resolveLabelDeliveryMode(
  sourceMetadata: string | null | undefined,
  address: string,
): "home" | "stopdesk" {
  if (sourceMetadata) {
    try {
      const parsed = JSON.parse(sourceMetadata) as {
        deliveryMode?: unknown;
        hostedDeliveryMode?: unknown;
        stopDeskId?: unknown;
      };
      if (parsed.deliveryMode === "stopdesk" || parsed.hostedDeliveryMode === "stopdesk") {
        return "stopdesk";
      }
      if (parsed.deliveryMode === "home" || parsed.hostedDeliveryMode === "home") {
        return "home";
      }
      if (typeof parsed.stopDeskId === "string" && parsed.stopDeskId.trim().length > 0) {
        return "stopdesk";
      }
    } catch {
      // fall back to placeholder inspection
    }
  }
  return isStopDeskPlaceholder(address) ? "stopdesk" : "home";
}

export const dynamic = "force-dynamic";

const batchSchema = z.object({
  deliveryIds: z.array(z.string().min(1)).min(1).max(100),
});

/**
 * POST /api/delivery/labels/batch — generates a single print-ready 100×150mm
 * A6 thermal batch bordereau HTML sheet (with scannable Code128B barcodes) for
 * up to 100 selected deliveries across any configured carrier.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  await requireAuth([
    "deliveries.manage",
    "orders.read",
    "customers.contact.read",
  ]);
  const input = batchSchema.parse(await req.json());

  const [deliveries, shopSetting] = await Promise.all([
    db.delivery.findMany({
      where: {
        id: { in: input.deliveryIds },
        deletedAt: null,
      },
      include: {
        order: {
          include: {
            customer: true,
            items: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    db.setting.findUnique({ where: { key: "shop_name" } }),
  ]);

  const items: BatchLabelItem[] = deliveries
    .filter((d) => d.order && !d.order.deletedAt)
    .map((d) => ({
      deliveryId: d.id,
      orderNumber: d.order.orderNumber,
      trackingNumber: d.trackingNumber ?? d.order.orderNumber,
      carrierName: d.provider.toUpperCase(),
      customerName: d.order.customer.name,
      customerPhone: d.order.customer.phone,
      wilaya: d.order.wilaya,
      commune: d.order.commune,
      address: d.order.address,
      codAmountDzd: d.order.totalPrice,
      deliveryMode: resolveLabelDeliveryMode(d.order.sourceMetadata, d.order.address),
      itemsSummary: d.order.items
        .map((i) => `${i.productName} ×${i.quantity}`)
        .join(" · "),
      notes: d.order.notes,
      createdAtIso: d.createdAt.toISOString(),
    }));

  const html = renderBatchA6LabelsHtml(items, shopSetting?.value || "SahelFlow");
  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:",
    },
  });
}, "POST /api/delivery/labels/batch");
