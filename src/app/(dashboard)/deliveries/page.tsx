import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertCircle, Banknote, PackageCheck, Truck } from "lucide-react";

import { DeliveriesBulkSyncToolbar } from "@/components/deliveries/deliveries-bulk-sync";
import { DeliveriesDataTable } from "@/components/deliveries/deliveries-data-table";
import { ImportExportButtons } from "@/components/shared/import-export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import {
  WorkbenchSummaryCurrencyValue,
  WorkbenchSummaryRibbon,
} from "@/components/system/workbench-summary-ribbon";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { db } from "@/lib/db";
import {
  getDeliveryWorkbenchPage,
  resolveDeliveryWorkbenchAccess,
} from "@/lib/deliveries/delivery-workbench";
import { getI18n } from "@/lib/i18n-server";
import { requireTrustedAction } from "@/lib/identity/authorization";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("metadata.title.deliveries") };
}
export const dynamic = "force-dynamic";

const FILTER_I18N: Record<string, string> = {
  all: "deliveries.filter.all",
  pending: "deliveries.filter.pending",
  in_transit: "deliveries.filter.inTransit",
  delivered: "deliveries.filter.delivered",
  returned: "deliveries.filter.returned",
};
const EXTRA_FILTER_I18N: Record<string, string> = {
  reconciliation_required: "deliveries.reconcile.needsDecision",
};

const PENDING_STATUSES = ["pending", "created"] as const;
const IN_TRANSIT_STATUSES = ["picked_up", "in_transit", "at_hub", "out_for_delivery"] as const;
const RETURN_STATUSES = ["returned", "refused", "failed"] as const;
const FILTERS = new Set([...Object.keys(FILTER_I18N), ...Object.keys(EXTRA_FILTER_I18N)]);

export default async function DeliveriesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const actorContext = await requireTrustedAction("deliveries.read");
  const { t, locale } = await getI18n();
  const params = await searchParams;
  const status = params.status && FILTERS.has(params.status) ? params.status : "all";
  const requestedPage = Number.parseInt(params.page ?? "1", 10);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0
    ? requestedPage
    : 1;
  const access = resolveDeliveryWorkbenchAccess(actorContext);

  const [fallback, statusCounts, costAggregate] = await Promise.all([
    getDeliveryWorkbenchPage(actorContext, { page, pageSize: 25, status }),
    db.delivery.groupBy({
      by: ["status"],
      where: { deletedAt: null },
      _count: { _all: true },
    }),
    access.financials
      ? db.delivery.aggregate({
          where: { deletedAt: null },
          _sum: { cost: true },
        })
      : Promise.resolve(null),
  ]);
  const lastPage = Math.max(1, Math.ceil(fallback.total / fallback.pageSize));
  if (page > lastPage) {
    const query = new URLSearchParams();
    if (status !== "all") query.set("status", status);
    query.set("page", String(lastPage));
    redirect(`/deliveries?${query.toString()}`);
  }

  // Keep raw DB status counts separate from grouped tab buckets so every
  // sub-status is counted once and "All" always reconciles with the tabs.
  const rawCounts: Record<string, number> = {};
  let allCount = 0;
  for (const group of statusCounts) {
    rawCounts[group.status] = group._count._all;
    allCount += group._count._all;
  }
  const pendingCount = PENDING_STATUSES.reduce(
    (sum, current) => sum + (rawCounts[current] ?? 0),
    0,
  );
  const inTransitCount = IN_TRANSIT_STATUSES.reduce(
    (sum, current) => sum + (rawCounts[current] ?? 0),
    0,
  );
  const deliveredCount = rawCounts.delivered ?? 0;
  const returnedCount = RETURN_STATUSES.reduce(
    (sum, current) => sum + (rawCounts[current] ?? 0),
    0,
  );
  const reconcileCount = rawCounts.reconciliation_required ?? 0;
  const activeCount = pendingCount + inTransitCount;
  const counts: Record<string, number> = {
    all: allCount,
    pending: pendingCount,
    in_transit: inTransitCount,
    delivered: deliveredCount,
    returned: returnedCount,
    reconciliation_required: reconcileCount,
  };
  const totalCost = access.financials ? (costAggregate?._sum.cost ?? 0) : null;
  const filters = [
    ...Object.entries(FILTER_I18N).map(([value, key]) => ({
      value,
      label: t(key),
    })),
    ...(reconcileCount > 0 || status === "reconciliation_required"
      ? Object.entries(EXTRA_FILTER_I18N).map(([value, key]) => ({
          value,
          label: t(key),
        }))
      : []),
  ];

  return (
    <div className="app-content page-sections">
      <PageHeader
        title={t("nav.delivery")}
        description={t("deliveries.subtitle")}
      />

      <WorkbenchSummaryRibbon
        label={t("deliveries.kpiStrip")}
        items={[
          {
            id: "active",
            label: t("deliveries.activeDeliveries"),
            value: activeCount,
            icon: <Truck />,
            href: status === "in_transit" ? "/deliveries" : "/deliveries?status=in_transit",
            active: status === "in_transit",
          },
          {
            id: "delivered",
            label: t("deliveries.delivered"),
            value: deliveredCount,
            icon: <PackageCheck />,
            tone: "positive",
            href: status === "delivered" ? "/deliveries" : "/deliveries?status=delivered",
            active: status === "delivered",
          },
          {
            id: "returned",
            label: t("deliveries.returnsFailed"),
            value: returnedCount,
            icon: <AlertCircle />,
            tone: returnedCount > 0 ? "warning" : "neutral",
            href: status === "returned" ? "/deliveries" : "/deliveries?status=returned",
            active: status === "returned",
          },
          {
            id: "cost",
            label: t("deliveries.totalCost"),
            value: (
              <WorkbenchSummaryCurrencyValue
                amount={totalCost}
                locale={locale}
              />
            ),
            icon: <Banknote />,
          },
        ]}
      />

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <Tabs defaultValue={status} className="min-w-0">
          <TabsList wrap>
            {filters.map((filter) => (
              // The tabs are links to a re-rendered page, so no panel with the
              // generated id exists; see TabsTrigger for why this is a prop.
              <TabsTrigger
                key={filter.value}
                value={filter.value}
                linksToPage
                asChild
              >
                <Link
                  href={filter.value === "all" ? "/deliveries" : `/deliveries?status=${filter.value}`}
                  className="flex items-center gap-1.5"
                >
                  {filter.label}
                  {counts[filter.value] !== undefined ? (
                    <Badge variant="secondary" className="ms-1 px-1.5 py-0 text-xs">
                      {counts[filter.value]}
                    </Badge>
                  ) : null}
                </Link>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        {/* Operational toolbar: Export + Print A6 + Sync All grouped together
            so primary delivery controls live on one unified bar. */}
        <div className="flex flex-wrap items-center gap-2">
          {access.export ? (
            <ImportExportButtons exportRoute="/api/export/deliveries" />
          ) : null}
          <DeliveriesBulkSyncToolbar
            canManage={access.manage}
            locale={locale}
            printableDeliveryIds={fallback.deliveries.map((d) => d.id)}
          />
        </div>
      </div>

      <DeliveriesDataTable
        fallback={{
          ...fallback,
          deliveries: fallback.deliveries.map((delivery) => ({
            ...delivery,
            estimatedDelivery:
              delivery.estimatedDelivery instanceof Date
                ? delivery.estimatedDelivery.toISOString()
                : delivery.estimatedDelivery,
            createdAt:
              delivery.createdAt instanceof Date
                ? delivery.createdAt.toISOString()
                : delivery.createdAt,
          })),
        }}
        status={status}
        locale={locale}
      />
    </div>
  );
}
