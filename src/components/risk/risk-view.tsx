import Link from "next/link";
import { Banknote, ChevronDown, PhoneCall, TrendingDown, TrendingUp, Truck } from "lucide-react";
import { buildChartTable } from "@/components/charts/chart-table";
import { AreaTrendChart } from "@/components/charts/area-trend-chart";
import { ChartCard, ChartEmpty } from "@/components/charts/chart-primitives";
import type { ChartConfig } from "@/components/charts/chart-types";
import { RankedMetricList, type RankedMetricDatum } from "@/components/charts/decision-visualizations";
import { RiskBlacklistPanel } from "@/components/risk/risk-blacklist-panel";
import { RiskControlPanel } from "@/components/risk/risk-control-panel";
import { RiskLevelBadgeServer } from "@/components/risk/risk-badges";
import { RiskRulesPanel } from "@/components/risk/risk-rules-panel";
import { CheckBeforeShipping, ScoreCheck, WhereYouLoseMoney } from "@/components/risk/risk-seller-sections";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatPositiveRiskPoints, getRiskWorkspaceCopy, type RiskWorkspaceCopyKey } from "@/lib/i18n/risk-workspace";
import { shortDayLabel } from "@/lib/time/shop-day-format";
import { formatDZD, intlLocale, numberFormatter } from "@/lib/utils";
import { displayWilaya } from "@/lib/wilaya-display";
import type { getI18n } from "@/lib/i18n-server";
import type { Locale } from "@/lib/i18n";
import type { getRiskAnalyticsReport, getRiskConfig, listBlacklistedCustomers, getRiskRules } from "@/lib/risk-engine";

const RANGES = [
  { days: 7, labelKey: "risk.ranges.last7" },
  { days: 14, labelKey: "risk.ranges.last14" },
  { days: 30, labelKey: "risk.ranges.last30" },
  { days: 90, labelKey: "risk.ranges.last90" },
] as const;

const SOURCE_KEYS: Record<string, string> = {
  manual: "orders.source.manual",
  storefront: "orders.source.storefront",
  webstore: "orders.source.webstore",
  ai_chat: "orders.source.aiChat",
};


export interface RiskViewProps {
  t: Awaited<ReturnType<typeof getI18n>>["t"];
  locale: Locale;
  report: Awaited<ReturnType<typeof getRiskAnalyticsReport>>;
  config: Awaited<ReturnType<typeof getRiskConfig>>;
  blacklisted: Awaited<ReturnType<typeof listBlacklistedCustomers>>;
  rules: Awaited<ReturnType<typeof getRiskRules>>;
  canManage: boolean;
  days: number;
  activeTab: string;
}

/** Pure view: renders already-loaded data, loads nothing. */
export function RiskView({
  t,
  locale,
  report,
  config,
  blacklisted,
  rules,
  canManage,
  days,
  activeTab,
}: RiskViewProps) {
  const kpis = report.kpis;
  const outcomes = report.insights.outcomes;
  const dateLocale = intlLocale(locale);
  const integerFormatter = numberFormatter(dateLocale, { maximumFractionDigits: 0 });
  const percentFormatter = numberFormatter(dateLocale, { style: "percent", maximumFractionDigits: 1 });
  const decimalFormatter = numberFormatter(dateLocale, { maximumFractionDigits: 1 });
  const signedPointsFormatter = numberFormatter(dateLocale, { signDisplay: "exceptZero", maximumFractionDigits: 1 });
  const pct = (value: number) => percentFormatter.format(value);
  const riskCopy = (key: RiskWorkspaceCopyKey, values?: Record<string, string | number>) =>
    getRiskWorkspaceCopy(locale, key, values);
  const copy = (key: string, values?: Record<string, string | number>) => riskCopy(key as RiskWorkspaceCopyKey, values);
  const format = {
    t: (key: string) => t(key),
    pct,
    dzd: (value: number) => formatDZD(value, locale),
    int: (value: number) => integerFormatter.format(value),
    dec: (value: number) => decimalFormatter.format(value),
    wilaya: (value: string | null) => displayWilaya(value, locale),
  };
  const sourceLabel = (source: string) => (SOURCE_KEYS[source] ? t(SOURCE_KEYS[source]) : source.charAt(0).toUpperCase() + source.slice(1));

  const weekLabel = (iso: string) => shortDayLabel(iso, dateLocale);
  const trendData = report.insights.weekly.map((row) => ({
    week: weekLabel(row.week),
    orders: row.orders,
    cameBack: row.cameBack,
  }));
  const trendConfig: ChartConfig = {
    orders: { label: riskCopy("seriesOrders"), color: "var(--color-chart-1)" },
    cameBack: { label: riskCopy("seriesCameBack"), color: "var(--color-destructive)" },
  };
  const wilayaRanked: RankedMetricDatum[] = report.insights.wilayaActivity.map((row) => ({
    key: row.wilaya,
    label: row.wilaya,
    value: row.orders,
    displayValue: integerFormatter.format(row.orders),
    detail: row.finished
      ? `${riskCopy("colReturnRate")} ${pct(row.returnRate)} · ${riskCopy("finished", { count: integerFormatter.format(row.finished) })}`
      : riskCopy("finished", { count: "0" }),
    color: row.finished && row.returnRate >= 0.3 ? "var(--color-destructive)" : "var(--color-chart-1)",
  }));
  const topFactor = report.attentionFactors[0];

  return (
    <div className="app-content page-sections" data-risk-analytics-generation="class-aaa" data-risk-seller-workspace="v4">
      {/* Page grammar: identity with its period control, then the KPIs, then
          the workspace tabs — the numbers lead, whichever tab is open. */}
      <PageHeader
        title={t("risk.title")}
        description={riskCopy("subtitle")}
        actions={
          <div className="flex w-fit max-w-full flex-wrap items-center gap-0.5 rounded-surface border border-border/70 bg-surface-2/80 p-0.5 dark:bg-surface-1">
            {RANGES.map((range) => (
              <Link
                key={range.days}
                href={`/risk?days=${range.days}&tab=${activeTab}`}
                className={`rounded-control border px-3 py-1.5 text-xs font-medium max-sm:inline-flex max-sm:min-h-10 max-sm:min-w-10 max-sm:items-center max-sm:justify-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                  days === range.days
                    ? "border-border/70 bg-card text-foreground shadow-xs dark:border-border/80 dark:bg-surface-2"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {t(range.labelKey)}
              </Link>
            ))}
          </div>
        }
      />

      <div data-risk-overview-kpis="true" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={riskCopy("kpiDelivered")}
          value={outcomes.completed ? pct(outcomes.deliverySuccessRate) : "—"}
          icon={<Truck />}
          subtitle={riskCopy("kpiDeliveredHint", { delivered: integerFormatter.format(outcomes.delivered), completed: integerFormatter.format(outcomes.completed) })}
          emphasis="standard"
          tone="neutral"
        />
        <StatCard
          label={riskCopy("kpiReturnRate")}
          value={outcomes.completed ? pct(outcomes.returnRate) : "—"}
          icon={<TrendingDown />}
          subtitle={riskCopy("kpiReturnHint", { count: integerFormatter.format(outcomes.cameBack) })}
          emphasis="standard"
          tone="neutral"
        />
        <StatCard
          label={riskCopy("kpiLost")}
          value={formatDZD(outcomes.lostToReturnsDzd, locale)}
          icon={<Banknote />}
          subtitle={
            outcomes.unknownCostReturns > 0
              ? riskCopy("kpiLostUnknown", { count: integerFormatter.format(outcomes.unknownCostReturns) })
              : riskCopy("kpiLostHint")
          }
          emphasis="standard"
          tone="neutral"
        />
        <StatCard
          label={riskCopy("kpiToCheck")}
          value={integerFormatter.format(report.openRiskyCount)}
          icon={<PhoneCall />}
          subtitle={riskCopy("kpiToCheckHint")}
          emphasis="standard"
          tone="neutral"
        />
      </div>

      <Tabs value={activeTab} className="w-full space-y-5">
        <div data-risk-workspace-toolbar="true" className="flex flex-wrap items-center gap-3 border-b border-border/70 pb-4">
          <TabsList wrap className="w-full justify-start gap-1 lg:w-auto">
            <TabsTrigger value="overview" asChild>
              <Link href={`/risk?days=${days}&tab=overview`}>{t("risk.overview")}</Link>
            </TabsTrigger>
            <TabsTrigger value="analysis" asChild>
              <Link href={`/risk?days=${days}&tab=analysis`}>{riskCopy("tabLoss")}</Link>
            </TabsTrigger>
            <TabsTrigger value="blacklist" asChild>
              <Link href={`/risk?days=${days}&tab=blacklist`}>
                {t("risk.blacklist")}
                {kpis.blacklistedCustomerCount > 0 ? (
                  <span className="ms-1.5 rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground">
                    {integerFormatter.format(kpis.blacklistedCustomerCount)}
                  </span>
                ) : null}
              </Link>
            </TabsTrigger>
            {canManage ? (
              <TabsTrigger value="control" asChild>
                <Link href={`/risk?days=${days}&tab=control`}>{t("risk.control")}</Link>
              </TabsTrigger>
            ) : null}
            {canManage ? (
              <TabsTrigger value="rules" asChild>
                <Link href={`/risk?days=${days}&tab=rules`}>{t("risk.rules")}</Link>
              </TabsTrigger>
            ) : null}
          </TabsList>
        </div>

        <TabsContent value="overview" className="mt-0 space-y-5">
          <div data-risk-seller-signals="true" className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(20rem,1fr)]">
            <CheckBeforeShipping report={report} copy={copy} format={format} />
            <ScoreCheck report={report} copy={copy} format={format} />
          </div>

          <div data-risk-primary-trend="true">
            <ChartCard
              title={riskCopy("trendTitle")}
              description={riskCopy("trendHint")}
              summary={`${riskCopy("kpiReturnRate")}: ${outcomes.completed ? pct(outcomes.returnRate) : "—"}`}
              icon={<TrendingUp className="size-4" />}
              config={trendConfig}
              dataTable={buildChartTable(
                t,
                riskCopy("trendTitle"),
                `${riskCopy("kpiReturnRate")}: ${outcomes.completed ? pct(outcomes.returnRate) : "—"}`,
                [t("charts.colWeek"), String(trendConfig.orders?.label ?? "orders"), String(trendConfig.cameBack?.label ?? "cameBack")],
                trendData.map((row) => [row.week, integerFormatter.format(row.orders), integerFormatter.format(row.cameBack)]),
              )}
              className="w-full"
              height="clamp(18rem, 26vw, 22rem)"
            >
              {trendData.length > 0 ? (
                <AreaTrendChart
                  data={trendData}
                  xKey="week"
                  series={[
                    { key: "orders", label: riskCopy("seriesOrders"), format: "number" },
                    { key: "cameBack", label: riskCopy("seriesCameBack"), format: "number" },
                  ]}
                  config={trendConfig}
                  formatY="number"
                />
              ) : (
                <ChartEmpty message={riskCopy("lossEmpty")} />
              )}
            </ChartCard>
          </div>
        </TabsContent>

        <TabsContent value="analysis" className="mt-0 space-y-6">
          <ChartCard
            title={riskCopy("wilayaActivityTitle")}
            description={riskCopy("wilayaActivityHint")}
            summary={`${riskCopy("colPlace")}: ${integerFormatter.format(wilayaRanked.length)}`}
            icon={<TrendingDown className="size-4" />}
            dataTable={buildChartTable(
              t,
              riskCopy("wilayaActivityTitle"),
              `${riskCopy("colPlace")}: ${integerFormatter.format(wilayaRanked.length)}`,
              [t("charts.colWilaya"), t("charts.colDetail")],
              wilayaRanked.map((row) => [String(row.label), [row.displayValue, row.detail].filter(Boolean).map(String).join(" · ")]),
            )}
            config={{}}
          >
            {wilayaRanked.length > 0 ? <RankedMetricList data={wilayaRanked} /> : <ChartEmpty message={riskCopy("lossEmpty")} />}
          </ChartCard>
          <WhereYouLoseMoney report={report} copy={copy} format={format} sourceLabel={sourceLabel} />

          <details className="group rounded-surface border bg-card" data-risk-score-details="true">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3.5 text-body font-semibold outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
              <span>{riskCopy("scoreDetails")}</span>
              <ChevronDown
                className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="space-y-5 border-t p-4">
              {topFactor ? (
                <p className="text-body-sm">
                  <span className="font-semibold">{riskCopy("highestImpactFactor")}: </span>
                  {t(topFactor.labelKey)} · {formatPositiveRiskPoints(locale, topFactor.positivePoints)}
                </p>
              ) : null}
              <div className="overflow-x-auto" data-risk-confirmation-table="true">
                <Table scrollLabel={t("risk.confirmationByLevel.title")}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("risk.confirmationByLevel.level")}</TableHead>
                      <TableHead className="text-end">{t("risk.confirmationByLevel.total")}</TableHead>
                      <TableHead className="text-end">{t("risk.confirmationByLevel.delivered")}</TableHead>
                      <TableHead className="text-end">{t("risk.confirmationByLevel.returned")}</TableHead>
                      <TableHead className="text-end">{riskCopy("kpiDelivered")}</TableHead>
                      <TableHead className="text-end">{t("risk.confirmationByLevel.returnRate")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.confirmationByLevel.map((row) => (
                      <TableRow key={row.level}>
                        <TableCell>
                          <RiskLevelBadgeServer level={row.level} label={t(`risk.level.${row.level}`)} />
                        </TableCell>
                        <TableCell className="text-end tabular-nums">{integerFormatter.format(row.total)}</TableCell>
                        <TableCell className="text-end tabular-nums">{integerFormatter.format(row.delivered)}</TableCell>
                        <TableCell className="text-end tabular-nums">{integerFormatter.format(row.returned + row.refused)}</TableCell>
                        <TableCell className="text-end tabular-nums">{pct(row.confirmationRate)}</TableCell>
                        <TableCell className="text-end tabular-nums">{pct(row.returnRate)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {report.topFactors.length > 0 ? (
                <Table scrollLabel={t("risk.topFactors.title")}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("risk.topFactors.factor")}</TableHead>
                      <TableHead className="text-end">{t("risk.topFactors.occurrences")}</TableHead>
                      <TableHead className="text-end">{t("risk.topFactors.avgPoints")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.topFactors.map((factor) => (
                      <TableRow key={factor.factorId}>
                        <TableCell>{t(factor.labelKey)}</TableCell>
                        <TableCell className="text-end tabular-nums">{integerFormatter.format(factor.occurrenceCount)}</TableCell>
                        <TableCell className="text-end tabular-nums">{signedPointsFormatter.format(factor.avgPoints)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : null}
            </div>
          </details>
        </TabsContent>

        <TabsContent value="blacklist" className="mt-0">
          <RiskBlacklistPanel customers={blacklisted} canManage={canManage} />
        </TabsContent>
        {canManage ? (
          <TabsContent value="control" className="mt-0">
            <RiskControlPanel config={config} />
          </TabsContent>
        ) : null}
        {canManage ? (
          <TabsContent value="rules" className="mt-0">
            <RiskRulesPanel rules={rules} />
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}
