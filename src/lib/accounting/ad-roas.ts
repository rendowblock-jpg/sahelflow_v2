/**
 * True Algerian COD Media-Buying Economics:
 *   - Cost Per Order (CPO)
 *   - Cost Per Confirmed Order
 *   - Cost Per DELIVERED Order (CPDO) — the metric that actually makes money in COD
 *   - True ROAS (Delivered Revenue / Ad Spend)
 *   - True Net Profit After Ad Spend, COGS, Shipping & Return Losses
 */
import "server-only";

import type { ServiceContext } from "@/lib/data/service-base";

export interface CodRoasSummary {
  periodDays: number;
  fromIso: string;
  toIso: string;
  totalOrders: number;
  confirmedOrders: number;
  deliveredOrders: number;
  returnedOrders: number;
  confirmationRatePct: number;
  deliveryRatePct: number;
  deliveredRevenueDzd: number;
  cogsDzd: number;
  shippingCostDzd: number;
  adSpendDzd: number;
  otherExpensesDzd: number;
  trueNetProfitDzd: number;
  costPerOrderDzd: number;
  costPerDeliveredOrderDzd: number;
  trueRoas: number;
  netMarginPct: number;
}

export async function computeCodRoasSummary(
  context: ServiceContext,
  periodDays = 30,
  now = new Date(),
): Promise<CodRoasSummary> {
  const days = Math.min(365, Math.max(1, Math.round(periodDays)));
  const from = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

  const [orders, expenses] = await Promise.all([
    context.prisma.order.findMany({
      where: {
        deletedAt: null,
        id: { not: { startsWith: "demo-" } },
        createdAt: { gte: from, lte: now },
      },
      include: {
        items: { select: { quantity: true, product: { select: { cost: true } } } },
        delivery: { select: { cost: true } },
      },
    }),
    context.prisma.expense.findMany({
      where: {
        deletedAt: null,
        date: { gte: from, lte: now },
      },
      select: { category: true, amount: true },
    }),
  ]);

  let confirmedOrders = 0;
  let deliveredOrders = 0;
  let returnedOrders = 0;
  let deliveredRevenueDzd = 0;
  let cogsDzd = 0;
  let shippingCostDzd = 0;

  for (const order of orders) {
    const s = order.status;
    if (s === "confirmed" || s === "shipped" || s === "delivered" || s === "returned") {
      confirmedOrders += 1;
    }
    if (s === "delivered") {
      deliveredOrders += 1;
      deliveredRevenueDzd += order.totalPrice;
      for (const item of order.items) {
        cogsDzd += (item.product?.cost ?? 0) * item.quantity;
      }
      shippingCostDzd += order.delivery?.cost ?? order.deliveryCost ?? 0;
    } else if (s === "returned") {
      returnedOrders += 1;
      shippingCostDzd += order.delivery?.cost ?? order.deliveryCost ?? 0;
    }
  }

  let adSpendDzd = 0;
  let otherExpensesDzd = 0;
  for (const exp of expenses) {
    const cat = exp.category.toLowerCase();
    if (cat === "marketing" || cat === "ads" || cat === "ad_spend") {
      adSpendDzd += exp.amount;
    } else {
      otherExpensesDzd += exp.amount;
    }
  }

  const totalOrders = orders.length;
  const confirmationRatePct =
    totalOrders > 0 ? Math.round((confirmedOrders / totalOrders) * 1000) / 10 : 0;
  const deliveryDenominator = deliveredOrders + returnedOrders;
  const deliveryRatePct =
    deliveryDenominator > 0
      ? Math.round((deliveredOrders / deliveryDenominator) * 1000) / 10
      : 0;

  const trueNetProfitDzd = Math.round(
    deliveredRevenueDzd - cogsDzd - shippingCostDzd - adSpendDzd - otherExpensesDzd,
  );
  const costPerOrderDzd = totalOrders > 0 ? Math.round(adSpendDzd / totalOrders) : 0;
  const costPerDeliveredOrderDzd =
    deliveredOrders > 0 ? Math.round(adSpendDzd / deliveredOrders) : 0;
  const trueRoas =
    adSpendDzd > 0
      ? Math.round((deliveredRevenueDzd / adSpendDzd) * 100) / 100
      : 0;
  const netMarginPct =
    deliveredRevenueDzd > 0
      ? Math.round((trueNetProfitDzd / deliveredRevenueDzd) * 1000) / 10
      : 0;

  return {
    periodDays: days,
    fromIso: from.toISOString(),
    toIso: now.toISOString(),
    totalOrders,
    confirmedOrders,
    deliveredOrders,
    returnedOrders,
    confirmationRatePct,
    deliveryRatePct,
    deliveredRevenueDzd: Math.round(deliveredRevenueDzd),
    cogsDzd: Math.round(cogsDzd),
    shippingCostDzd: Math.round(shippingCostDzd),
    adSpendDzd: Math.round(adSpendDzd),
    otherExpensesDzd: Math.round(otherExpensesDzd),
    trueNetProfitDzd,
    costPerOrderDzd,
    costPerDeliveredOrderDzd,
    trueRoas,
    netMarginPct,
  };
}
