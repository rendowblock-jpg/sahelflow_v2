import type {
  DailyOrderPoint,
  DashboardProjectionMetrics,
  ExecutivePulse,
  MobileOrder,
} from "@/storage/types";

function buildRealWeekTrend(
  orders: readonly MobileOrder[],
  now: Date = new Date(),
): DailyOrderPoint[] {
  const days: DailyOrderPoint[] = [];
  const buckets = new Map<string, DailyOrderPoint>();

  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset),
    );
    const key = d.toISOString().slice(0, 10);
    const label = offset === 0 ? "Now" : `D-${offset}`;
    const point: DailyOrderPoint = { label, orders: 0, revenueDzd: 0 };
    days.push(point);
    buckets.set(key, point);
  }

  for (const order of orders) {
    const dayKey = order.createdAt.slice(0, 10);
    const bucket = buckets.get(dayKey);
    if (bucket) {
      bucket.orders += 1;
      if (order.status !== "cancelled" && order.status !== "returned") {
        bucket.revenueDzd += order.subtotalDzd;
      }
    }
  }
  return days;
}

/**
 * Computes real executive KPIs strictly from authoritative Desktop projection
 * metrics and local orders (Audit P2-2: zero fabricated numbers).
 */
export function computePulse(
  orders: readonly MobileOrder[],
  lastPcSyncAt: string | null,
  dashboardMetrics: DashboardProjectionMetrics | null,
): ExecutivePulse {
  const pendingConfirmCount =
    dashboardMetrics?.pendingConfirmCount ?? orders.filter((o) => o.status === "pending").length;
  const confirmedReadyToShipCount =
    dashboardMetrics?.confirmedReadyToShipCount ??
    orders.filter((o) => o.status === "confirmed").length;
  const inDeliveryCount =
    dashboardMetrics?.inDeliveryCount ?? orders.filter((o) => o.status === "dispatched").length;

  const delivered = orders.filter((o) => o.status === "delivered");
  const returned = orders.filter((o) => o.status === "returned");

  const codToCollectDzd =
    dashboardMetrics?.codToCollectDzd ??
    orders
      .filter((o) => o.status === "dispatched" || o.status === "confirmed")
      .reduce((sum, o) => sum + o.totalDzd, 0);

  const closedCount = delivered.length + returned.length;
  const deliveryRatePct =
    dashboardMetrics?.deliveryRatePct ??
    (closedCount > 0 ? Math.round((delivered.length / closedCount) * 100) : null);

  const netProfitDzd = dashboardMetrics?.netProfitDzd ?? null;
  const cpdoDzd = dashboardMetrics?.cpdoDzd ?? null;
  const weekTrend =
    dashboardMetrics?.weekTrend && dashboardMetrics.weekTrend.length > 0
      ? dashboardMetrics.weekTrend
      : buildRealWeekTrend(orders);

  return {
    netProfitDzd,
    codToCollectDzd,
    pendingConfirmCount,
    confirmedReadyToShipCount,
    inDeliveryCount,
    deliveryRatePct,
    cpdoDzd,
    weekTrend,
    lastPcSyncAt,
  };
}
