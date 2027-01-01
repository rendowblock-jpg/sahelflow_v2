import Link from "next/link";
import { Activity, AlertTriangle, ArrowRight, Banknote, LockKeyhole, MessageSquare, Package, Plus, ShieldCheck, ShoppingCart, TrendingDown, Truck, Users } from "lucide-react";
import { AttentionCenter, type AttentionItem } from "@/components/dashboard/attention-center";
import { FirstRunPanel } from "@/components/dashboard/first-run-panel";
import { resolveFirstRun } from "@/components/dashboard/first-run-state";
import { PageHeader } from "@/components/shared/page-header";
import { StateSurface } from "@/components/shared/state-surface";
import { StatCard } from "@/components/shared/stat-card";
import { Badge } from "@/components/ui/badge";
import { BdiValue } from "@/components/ui/bdi-value";
import { Button } from "@/components/ui/button";
import { formatPositiveRiskPoints, getRiskWorkspaceCopy } from "@/lib/i18n/risk-workspace";
import { orderStatusStyles } from "@/lib/shared";
import { statusI18nKey } from "@/lib/shared/status-colors";
import { greetingPeriod, shortDayLabel } from "@/lib/time/shop-day-format";
import { formatDZD, formatDZDParts, intlLocale, numberFormatter } from "@/lib/utils";
import type { OrderStatus } from "@/types/domain";
import { displayWilaya } from "@/lib/wilaya-display";
import type { getI18n } from "@/lib/i18n-server";
import type { Locale } from "@/lib/i18n";
import type { projectDashboardForTrustedActor, resolveDashboardFieldAccess } from "@/lib/identity/dashboard-projection";
import type { getFirstRunCounts } from "@/lib/data/first-run-counts";
import type { StaleOrderAges } from "@/lib/data/confirmation-queue";
import type { getRiskAnalyticsReport } from "@/lib/risk-engine";
import type { ProfitabilityProjection } from "@/lib/accounting/profitability";
import { moneyNameKey } from "@/lib/analytics/money-names";



export interface DashboardViewProps {
  t: Awaited<ReturnType<typeof getI18n>>["t"];
  locale: Locale;
  stats: ReturnType<typeof projectDashboardForTrustedActor>["stats"];
  recentOrders: ReturnType<typeof projectDashboardForTrustedActor>["recentOrders"];
  analytics: ReturnType<typeof projectDashboardForTrustedActor>["analytics"];
  fieldAccess: ReturnType<typeof resolveDashboardFieldAccess>;
  firstRunCounts: Awaited<ReturnType<typeof getFirstRunCounts>>;
  riskReport: Awaited<ReturnType<typeof getRiskAnalyticsReport>> | null;
  staleConfirmations: number;
  /** How long the late confirmations have waited; left out = no bar under the lead figure. */
  staleAges?: StaleOrderAges | null;
  /** 30-day delivered net profit projection when actor holds accounting + cost authority. */
  profitability?: ProfitabilityProjection | null;
}

/** Pure view: renders already-loaded data, loads nothing. */
export function DashboardView({
  t,
  locale,
  stats,
  recentOrders,
  analytics,
  fieldAccess,
  firstRunCounts,
  riskReport,
  staleConfirmations,
  staleAges,
  profitability,
}: DashboardViewProps) {
  const dateLocale =
    intlLocale(locale);
  const integerFormatter = numberFormatter(dateLocale, {
    maximumFractionDigits: 0,
  });
  const percentFormatter = numberFormatter(dateLocale, {
    style: "percent",
    maximumFractionDigits: 0,
  });
  // Each point keeps its day so the card charts can be explored day by day.
  const revenueSpark = analytics.revenueSeries.flatMap((point) =>
    point.revenue === null ? [] : [{ value: point.revenue, date: point.date }],
  );
  const ordersSpark = analytics.revenueSeries.map((point) => ({
    value: point.orders,
    date: point.date,
  }));
  const customersSpark = analytics.customerGrowth.map((point) => ({
    value: point.newCustomers,
    date: point.date,
  }));
  // Text alternative of a card's mini-trend: the same points as a hidden table.
  const sparkTable = (
    title: string,
    rawPoints: ReadonlyArray<{ value: number; date?: string | undefined }>,
    money: boolean,
  ) => {
    // A point without a date cannot be a table row (the date is the row label).
    const points = rawPoints.flatMap((point) => (point.date === undefined ? [] : [{ value: point.value, date: point.date }]));
    return points.length > 1
      ? {
          caption: t("charts.tableOf", { title }),
          columns: [t("charts.colDate"), title],
          rows: points.map((point) => [
            shortDayLabel(point.date, dateLocale),
            money ? formatDZD(point.value, locale) : integerFormatter.format(point.value),
          ]),
        }
      : undefined;
  };

  const period = greetingPeriod(new Date());
  const greeting =
    period === "morning"
      ? t("dashboard.greetingMorning")
      : period === "afternoon"
        ? t("dashboard.greetingAfternoon")
        : t("dashboard.greetingEvening");
  const delivery = analytics.deliveryPerformance;
  const riskCopy = (key: Parameters<typeof getRiskWorkspaceCopy>[1]) =>
    getRiskWorkspaceCopy(locale, key);
  const riskTopFactor = riskReport?.attentionFactors[0];
  const highRiskShare =
    riskReport && riskReport.totalOrders > 0
      ? riskReport.kpis.highRiskOrderCount / riskReport.totalOrders
      : 0;

  const attentionItems: AttentionItem[] = [
    ...(fieldAccess.orders
      ? [
          {
            id: "confirmation-stale",
            label: t("dashboard.attention.staleConfirmations"),
            value: staleConfirmations,
            href: "/orders/confirmation-queue",
            icon: AlertTriangle,
            tone: "danger" as const,
          },
        ]
      : []),
    ...(fieldAccess.deliveries && stats.pendingDeliveries !== null
      ? [
          {
            id: "delivery-pending",
            label: t("dashboard.attention.pendingDeliveries"),
            value: stats.pendingDeliveries,
            href: "/deliveries?status=pending",
            icon: Truck,
            tone: "warning" as const,
          },
        ]
      : []),
    ...(fieldAccess.conversations && stats.activeConversations !== null
      ? [
          {
            id: "active-conversations",
            label: t("dashboard.activeConversations"),
            value: stats.activeConversations,
            href: "/inbox",
            icon: MessageSquare,
            tone: "neutral" as const,
          },
        ]
      : []),
    ...(fieldAccess.products && stats.lowStockProducts !== null
      ? [
          {
            id: "low-stock",
            label: t("dashboard.attention.lowStock"),
            value: stats.lowStockProducts,
            href: "/products?stock=low",
            icon: Package,
            tone: "warning" as const,
          },
        ]
      : []),
  ];
  const hasAttentionAuthority =
    fieldAccess.orders ||
    fieldAccess.deliveries ||
    fieldAccess.conversations ||
    fieldAccess.products;

  // A shop with no orders, products or customers gets "Start here" instead of empty charts.
  if (resolveFirstRun(firstRunCounts).show) {
    return (
      <div className="app-content page-sections">
        <PageHeader
          title={<span suppressHydrationWarning>{greeting}</span>}
          description={t("dashboard.activityOverview")}
        />
        <FirstRunPanel counts={firstRunCounts} />
      </div>
    );
  }

  return (
    <div className="app-content page-sections">
      <PageHeader
        title={<span suppressHydrationWarning>{greeting}</span>}
        description={t("dashboard.activityOverview")}
        actions={
          fieldAccess.orders || fieldAccess.conversations ? (
            <div className="flex flex-wrap items-center gap-2">
              {fieldAccess.conversations ? (
                <Button variant="outline" size="sm" asChild>
                  <Link href="/inbox">
                    <MessageSquare className="size-3.5" aria-hidden="true" />
                    {t("nav.inbox")}
                  </Link>
                </Button>
              ) : null}
              {fieldAccess.orders ? (
                <Button size="sm" asChild>
                  <Link href="/orders?create=1">
                    <Plus className="size-3.5" aria-hidden="true" />
                    {t("orders.newOrder")}
                  </Link>
                </Button>
              ) : null}
            </div>
          ) : undefined
        }
      />

      {/* Executive pulse first: today's four headline KPIs sit right at the top
          so the seller reads business velocity in half a second. */}
      <div className="card-grid-4">
        <StatCard
          label={t("dashboard.todaysOrders")}
          value={
            stats.ordersToday === null
              ? "—"
              : integerFormatter.format(stats.ordersToday)
          }
          icon={<ShoppingCart />}
          trend={stats.ordersTrend ?? undefined}
          trendDirectionOnly={false}
          trendLabel={t("dashboard.vsYesterday")}
          spark={ordersSpark}
          tableAlt={sparkTable(t("dashboard.todaysOrders"), ordersSpark, false)}
          href="/orders"
          hrefLabel={t("nav.orders")}
          sparkColor="var(--color-chart-1)"
          sparkContext={t("dashboard.last7Days")}
          sparkZeroBaseline
        />
        <StatCard
          label={t("money.ordersValueToday")}
          value={
            stats.revenueToday === null
              ? "—"
              : formatDZD(stats.revenueToday, locale)
          }
          icon={<Banknote />}
          tone="accent"
          trend={stats.revenueTrend ?? undefined}
          trendDirectionOnly={false}
          trendLabel={t("dashboard.vsYesterday")}
          subtitle={
            stats.realizedRevenueToday === null
              ? undefined
              : `${t("dashboard.deliveredToday")}: ${formatDZD(
                  stats.realizedRevenueToday,
                  locale,
                )}`
          }
          tooltip={t("dashboard.revenueDefinition")}
          spark={revenueSpark}
          tableAlt={sparkTable(t(moneyNameKey("ordersValue")), revenueSpark, true)}
          sparkFormat="currency"
          href="/analytics"
          hrefLabel={t("nav.analytics")}
          sparkColor="var(--color-chart-2)"
          sparkContext={t("dashboard.last7Days")}
          sparkZeroBaseline
        />
        <StatCard
          label={t("dashboard.newCustomersToday")}
          value={
            stats.newCustomers === null
              ? "—"
              : integerFormatter.format(stats.newCustomers)
          }
          icon={<Users />}
          spark={customersSpark}
          tableAlt={sparkTable(t("dashboard.newCustomersToday"), customersSpark, false)}
          href="/customers"
          hrefLabel={t("nav.customers")}
          sparkColor="var(--color-chart-3)"
          sparkContext={t("dashboard.last7Days")}
          sparkZeroBaseline
        />
        <StatCard
          label={t("dashboard.deliveryRate")}
          value={
            delivery
              ? percentFormatter.format(delivery.deliveryRate / 100)
              : "—"
          }
          icon={<Truck />}
          tone={delivery && delivery.deliveryRate >= 70 ? "success" : "neutral"}
          href="/deliveries"
          hrefLabel={t("nav.delivery")}
          subtitle={
            stats.pendingDeliveries === null
              ? undefined
              : t("dashboard.pendingDeliveries", {
                  count: stats.pendingDeliveries,
                })
          }
        />
      </div>

      {/* Urgent work & operational exception queue directly below the daily KPIs. */}
      {hasAttentionAuthority ? (
        <AttentionCenter
          title={t("dashboard.filterAlerts")}
          items={attentionItems}
          allClearLabel={t("confirmationQueue.allCaughtUp")}
          leadId="confirmation-stale"
          leadActionLabel={t("nav.confirmationQueue")}
          eyebrow={t("dashboard.attention.eyebrow")}
          {...(fieldAccess.orders && staleAges
            ? {
                leadBreakdown: [
                  { id: "mid", label: t("dashboard.attention.age.mid"), value: staleAges.from2to6h, tone: "muted" as const },
                  { id: "late", label: t("dashboard.attention.age.late"), value: staleAges.from6to24h, tone: "warning" as const },
                  { id: "oldest", label: t("dashboard.attention.age.oldest"), value: staleAges.over24h, tone: "danger" as const },
                ],
              }
            : {})}
        />
      ) : (
        <StateSurface
          icon={LockKeyhole}
          title={t("error.forbidden")}
          tone="info"
          size="inline"
        />
      )}

      {profitability &&
      (profitability.recognizedOrderCount > 0 ||
        profitability.operatingExpenses > 0) ? (
        <section
          data-dashboard-profit-clarity="true"
          className="overflow-hidden rounded-surface border border-border/80 bg-card text-card-foreground shadow-layer"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold">
                {t("dashboard.profitClarity.title")}
              </h2>
              <Badge variant="outline" className="text-xs font-normal tabular-nums">
                {t("dashboard.profitClarity.ordersCount", {
                  count: integerFormatter.format(
                    profitability.recognizedOrderCount,
                  ),
                })}
              </Badge>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/accounting">
                {t("dashboard.profitClarity.openAccounting")}
                <ArrowRight
                  className="ms-1 size-3.5 rtl:rotate-180"
                  aria-hidden="true"
                />
              </Link>
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-px bg-border/60 sm:grid-cols-5">
            {(() => {
              const renderAmount = (amount: number) => {
                const { numeric, suffix } = formatDZDParts(amount, locale);
                return (
                  <>
                    <BdiValue>{numeric}</BdiValue>{" "}
                    <span>{suffix}</span>
                  </>
                );
              };
              return (
                <>
                  <div className="bg-card px-4 py-3.5">
                    <p className="text-xs font-medium text-muted-foreground">
                      {t("dashboard.profitClarity.netRevenue")}
                    </p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-foreground" data-money>
                      {renderAmount(profitability.netRevenue)}
                    </p>
                  </div>
                  <div className="bg-card px-4 py-3.5">
                    <p className="text-xs text-muted-foreground">
                      {t("dashboard.profitClarity.cogs")}
                    </p>
                    <p className="mt-1 text-base font-medium tabular-nums text-muted-foreground" data-money>
                      {renderAmount(profitability.cogs > 0 ? -profitability.cogs : 0)}
                    </p>
                  </div>
                  <div className="bg-card px-4 py-3.5">
                    <p className="text-xs text-muted-foreground">
                      {t("dashboard.profitClarity.courierFees")}
                    </p>
                    <p className="mt-1 text-base font-medium tabular-nums text-muted-foreground" data-money>
                      {renderAmount(profitability.courierFees > 0 ? -profitability.courierFees : 0)}
                    </p>
                  </div>
                  <div className="bg-card px-4 py-3.5">
                    <p className="text-xs text-muted-foreground">
                      {t("dashboard.profitClarity.operatingExpenses")}
                    </p>
                    <p className="mt-1 text-base font-medium tabular-nums text-muted-foreground" data-money>
                      {renderAmount(profitability.operatingExpenses > 0 ? -profitability.operatingExpenses : 0)}
                    </p>
                  </div>
                  <div
                    className={
                      profitability.netProfit >= 0
                        ? "col-span-2 bg-success-soft/60 px-4 py-3.5 sm:col-span-1"
                        : "col-span-2 bg-destructive-soft/60 px-4 py-3.5 sm:col-span-1"
                    }
                  >
                    <p className="text-xs font-medium text-muted-foreground">
                      {t("dashboard.profitClarity.netProfit")}
                    </p>
                    <p
                      className={
                        profitability.netProfit >= 0
                          ? "mt-1 text-lg font-bold tabular-nums text-success-ink"
                          : "mt-1 text-lg font-bold tabular-nums text-destructive-ink dark:text-red-300"
                      }
                      data-money
                    >
                      {renderAmount(profitability.netProfit)}
                    </p>
                  </div>
                </>
              );
            })()}
          </div>
          {!profitability.profitabilityComplete &&
          profitability.costIntegrityIssueCount > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-warning-subtle/50 px-4 py-2 text-xs text-warning-ink">
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                {t("dashboard.profitClarity.missingCosts", {
                  count: integerFormatter.format(
                    profitability.costIntegrityIssueCount,
                  ),
                })}
              </span>
              <Link
                href="/products"
                className="font-medium underline underline-offset-4 hover:opacity-80"
              >
                {t("dashboard.profitClarity.setCosts")}
              </Link>
            </div>
          ) : null}
        </section>
      ) : null}

      <div
        data-dashboard-operational-grid="true"
        className="grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]"
      >
        <section className="min-w-0 overflow-hidden rounded-surface border border-border/80 bg-card text-card-foreground shadow-layer">
          <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
            <h2 className="text-sm font-semibold">
              {t("dashboard.recentOrders")}
            </h2>
            {fieldAccess.orders ? (
              <Button variant="ghost" size="sm" asChild>
                <Link href="/orders">
                  {t("dashboard.viewAll")}
                  <ArrowRight
                    className="ms-1 size-3.5 rtl:rotate-180"
                    aria-hidden="true"
                  />
                </Link>
              </Button>
            ) : null}
          </div>

          {!fieldAccess.orders ? (
            <StateSurface
              icon={LockKeyhole}
              title={t("error.forbidden")}
              tone="info"
              size="inline"
              className="rounded-none border-0"
            />
          ) : recentOrders.length === 0 ? (
            <StateSurface
              icon={ShoppingCart}
              title={t("dashboard.noOrders")}
              description={t("dashboard.ordersWillAppear")}
              size="inline"
            />
          ) : (
            <div className="divide-y divide-border/70">
              {recentOrders.map((order) => {
                const statusStyle =
                  orderStatusStyles[order.status as OrderStatus];
                const itemCount = integerFormatter.format(order.itemCount);
                const itemLabel =
                  order.itemCount > 1
                    ? t("dashboard.itemsPlural", { n: itemCount })
                    : t("dashboard.items", { n: itemCount });
                return (
                  <Link
                    key={order.id}
                    href={`/orders/${order.id}`}
                    className="flex min-h-14 min-w-0 items-center justify-between gap-3 px-4 py-3 outline-none transition-colors hover:bg-surface-2/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="shrink-0 rounded-control border border-border/60 bg-surface-2/55 px-2 py-0.5 font-mono text-xs font-semibold text-foreground"
                        data-order-number
                      >
                        {order.orderNumber}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          <bdi dir="auto">{order.customerName ?? "—"}</bdi>
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {itemLabel}
                          {order.wilaya ? ` · ${displayWilaya(order.wilaya, locale)}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {order.totalPrice !== null ? (
                        <span
                          className="hidden text-sm font-medium tabular-nums sm:inline"
                          data-money
                        >
                          {formatDZD(order.totalPrice, locale)}
                        </span>
                      ) : null}
                      {statusStyle ? (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-control border px-2 py-0.5 text-xs font-medium ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}
                        >
                          <span
                            className={`size-1.5 rounded-full ${statusStyle.dot}`}
                            aria-hidden="true"
                          />
                          {t(statusStyle.i18nKey)}
                        </span>
                      ) : (
                        <Badge variant="outline">
                          {t(statusI18nKey(order.status as never))}
                        </Badge>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        <div className="grid min-w-0 gap-3">
          <section className="overflow-hidden rounded-surface border border-border/80 bg-card text-card-foreground shadow-layer">
            <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
              <h2 className="text-sm font-semibold">{t("nav.delivery")}</h2>
              {fieldAccess.deliveries ? (
                <Button variant="ghost" size="sm" asChild>
                  <Link href="/deliveries">
                    {t("dashboard.viewAll")}
                    <ArrowRight
                      className="ms-1 size-3.5 rtl:rotate-180"
                      aria-hidden="true"
                    />
                  </Link>
                </Button>
              ) : null}
            </div>
            {delivery ? (
              <div className="grid grid-cols-2 gap-px bg-border/60">
                {[
                  [
                    t("dashboard.deliveryRate"),
                    percentFormatter.format(delivery.deliveryRate / 100),
                  ],
                  [
                    t("dashboard.inTransit"),
                    integerFormatter.format(delivery.inTransit),
                  ],
                  [
                    t("dashboard.pending"),
                    integerFormatter.format(delivery.pending),
                  ],
                  [
                    t("analytics.returned"),
                    integerFormatter.format(delivery.returned),
                  ],
                ].map(([label, value]) => (
                  <div key={String(label)} className="bg-card px-4 py-3.5">
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                      {value}
                    </p>
                  </div>
                ))}
              </div>
            ) : fieldAccess.deliveries ? (
              <div className="px-4 py-5 text-sm text-muted-foreground">
                {t("dashboard.deliveryPlaceholder")}
              </div>
            ) : (
              <StateSurface
                icon={LockKeyhole}
                title={t("error.forbidden")}
                tone="info"
                size="inline"
                className="rounded-none border-0"
              />
            )}
          </section>

          {fieldAccess.risk && riskReport ? (
            <section
              data-dashboard-risk-watch="true"
              className="overflow-hidden rounded-surface border border-border/80 bg-card text-card-foreground shadow-layer"
            >
              <div className="flex items-start justify-between gap-3 border-b border-border/70 px-4 py-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold">
                    {riskCopy("attentionTitle")}
                  </h2>
                  <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-muted-foreground">
                    {riskCopy("attentionDescription")}
                  </p>
                </div>
                <Button variant="ghost" size="icon-sm" asChild>
                  <Link
                    href="/risk?days=30&tab=overview"
                    aria-label={riskCopy("openAnalysis")}
                  >
                    <ArrowRight
                      className="size-3.5 rtl:rotate-180"
                      aria-hidden="true"
                    />
                  </Link>
                </Button>
              </div>

              <div className="divide-y divide-border/70 px-4">
                <div className="flex min-w-0 items-center gap-3 py-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-surface border border-destructive/25 bg-destructive-subtle text-destructive-ink">
                    <AlertTriangle className="size-3.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted-foreground">
                      {t("risk.kpi.highRiskOrders")}
                    </p>
                    <p className="mt-0.5 text-base font-semibold tabular-nums">
                      {integerFormatter.format(riskReport.kpis.highRiskOrderCount)}
                    </p>
                  </div>
                  {riskReport.totalOrders > 0 ? (
                    <span className="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">
                      {percentFormatter.format(highRiskShare)}
                    </span>
                  ) : null}
                </div>

                <div className="flex min-w-0 items-center gap-3 py-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-surface border border-border/70 bg-muted/35 text-muted-foreground">
                    <TrendingDown className="size-3.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted-foreground">
                      {t("risk.kpi.returnRate")}
                    </p>
                    <p className="mt-0.5 text-base font-semibold tabular-nums">
                      {percentFormatter.format(riskReport.kpis.returnRate)}
                    </p>
                  </div>
                </div>

                <div className="flex min-w-0 items-center gap-3 py-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-surface border border-border/70 bg-muted/35 text-muted-foreground">
                    <Activity className="size-3.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted-foreground">
                      {riskCopy("highestImpactFactor")}
                    </p>
                    <p className="mt-0.5 truncate text-sm font-semibold">
                      {riskTopFactor ? t(riskTopFactor.labelKey) : "—"}
                    </p>
                    {riskTopFactor ? (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {formatPositiveRiskPoints(
                          locale,
                          riskTopFactor.positivePoints,
                        )}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-border/70 bg-surface-2/40 px-4 py-3">
                <span className="inline-flex min-w-0 items-center gap-2 text-xs font-medium text-muted-foreground">
                  <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t("risk.kpi.potentialSavings")}</span>
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums">
                  {formatDZD(riskReport.kpis.potentialSavingsDzd, locale)}
                </span>
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
