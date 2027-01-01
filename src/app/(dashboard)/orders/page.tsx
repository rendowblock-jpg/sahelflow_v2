import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Banknote, CheckCircle2, Clock, ShieldAlert, ShoppingBag } from "lucide-react";

import { OrdersDataTable } from "@/components/orders/orders-data-table";
import { OrdersHeaderActions } from "@/components/orders/orders-header-actions";
import {
  WorkbenchSummaryCurrencyValue,
  WorkbenchSummaryRibbon,
} from "@/components/system/workbench-summary-ribbon";
import { CreateParamDialog } from "@/components/shared/create-param-dialog";
import { ImportExportButtons } from "@/components/shared/import-export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { OrdersStatusTabsList } from "@/components/orders/orders-status-tabs-list";
import { Tabs, TabsTrigger } from "@/components/ui/tabs";
import { db } from "@/lib/db";
import { getI18n } from "@/lib/i18n-server";
import {
  requireTrustedAction,
  trustedActionAllowed,
} from "@/lib/identity/authorization";
import {
  getOrdersWorkbenchPage,
  getOrdersWorkbenchStatusCounts,
  resolveOrdersWorkbenchAccess,
} from "@/lib/orders/order-list-workbench";
import { shopDayBounds } from "@/lib/time/shop-day";
import { orderStatusSchema } from "@/lib/validation";
import type { OrderStatus } from "@/types/domain";
import { computeActiveOrderCount } from "./active-orders";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("metadata.title.orders") };
}

/**
 * R2-c: server-passed seed rows for the create-order comboboxes. The
 * searchable pickers query /api/customers/search and /api/products for
 * the rest of the catalog, so the page no longer serializes the entire
 * customer base and active catalog into the dialog trigger button.
 */
const ORDER_FORM_INITIAL_SLICE = 50;

const STATUS_FILTERS: Array<{ value: "all" | OrderStatus; labelKey: string }> = [
  { value: "all", labelKey: "common.all" },
  { value: "pending", labelKey: "orders.status.pending" },
  { value: "confirmed", labelKey: "orders.status.confirmed" },
  { value: "shipped", labelKey: "orders.status.shipped" },
  { value: "delivered", labelKey: "orders.status.delivered" },
  { value: "returned", labelKey: "orders.status.returned" },
  { value: "cancelled", labelKey: "orders.status.cancelled" },
];

// Secondary statuses included dynamically whenever they hold orders (or are
// actively selected) so the "All" tab always equals the sum of visible tabs.
const EXTRA_STATUS_FILTERS: Array<{ value: OrderStatus; labelKey: string }> = [
  { value: "draft", labelKey: "orders.status.draft" },
  { value: "refused", labelKey: "orders.status.refused" },
];

/**
 * Status tabs are real links so the scope stays shareable: switching a tab
 * keeps the active search/wilaya/date/sort context and restarts at page 1.
 */
function buildOrdersHref(
  status: "all" | OrderStatus,
  scope: {
    statusFilter?: OrderStatus;
    q?: string;
    wilayaCode?: number;
    dateFrom?: string;
    dateTo?: string;
    sortRaw?: string;
  },
): string {
  const params = new URLSearchParams();
  if (status !== "all") params.set("status", status);
  if (scope.q) params.set("q", scope.q);
  if (scope.wilayaCode) params.set("wilaya", String(scope.wilayaCode));
  if (scope.dateFrom) params.set("from", scope.dateFrom);
  if (scope.dateTo) params.set("to", scope.dateTo);
  if (scope.sortRaw) params.set("sort", scope.sortRaw);
  const query = params.toString();
  return query ? `/orders?${query}` : "/orders";
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    risk?: string;
    page?: string;
    sort?: string;
    q?: string;
    wilaya?: string;
    from?: string;
    to?: string;
    /** R4-f create deep-link (`/orders?create=1` opens the order form). */
    create?: string;
  }>;
}) {
  const actorContext = await requireTrustedAction("orders.read");
  const { t, locale } = await getI18n();
  const {
    status: statusFilterRaw,
    risk: riskFilter,
    page: pageRaw,
    sort: sortRaw,
    q: qRaw,
    wilaya: wilayaRaw,
    from: fromRaw,
    to: toRaw,
  } = await searchParams;

  if (riskFilter === "high") redirect("/risk");

  const statusFilter =
    statusFilterRaw && statusFilterRaw !== "all"
      ? orderStatusSchema.safeParse(statusFilterRaw).success
        ? (statusFilterRaw as OrderStatus)
        : undefined
      : undefined;
  const page = Math.max(1, Number.parseInt(pageRaw ?? "1", 10) || 1);

  // URL-driven scope (q / wilaya / date range) shared by the SSR fallback, the
  // filtered status-tab counts and the filtered export.
  const q = qRaw?.trim() || undefined;
  const wilayaCodeRaw = Number.parseInt(wilayaRaw ?? "", 10);
  const wilayaCode =
    Number.isSafeInteger(wilayaCodeRaw) && wilayaCodeRaw > 0
      ? wilayaCodeRaw
      : undefined;
  const dateFrom = fromRaw?.trim() || undefined;
  const dateTo = toRaw?.trim() || undefined;
  const hasListFilters = Boolean(q || wilayaCode || dateFrom || dateTo);
  const resource = { shopId: actorContext.shop.shopId };
  const can = (action: Parameters<typeof trustedActionAllowed>[1]) =>
    trustedActionAllowed(actorContext, action, resource);

  const canCreateOrder =
    can("orders.create") &&
    can("customers.read") &&
    can("customers.contact.read") &&
    can("customers.contact.update") &&
    can("orders.financials.read") &&
    can("orders.financials.update") &&
    can("products.read");
  const canExport =
    can("data.export") &&
    can("customers.contact.read") &&
    can("orders.financials.read");
  const canImport =
    can("data.import") &&
    can("orders.create") &&
    can("customers.contact.read") &&
    can("customers.contact.update") &&
    can("orders.financials.read") &&
    can("orders.financials.update");

  const { start, end } = shopDayBounds(new Date());
  const fieldAccess = resolveOrdersWorkbenchAccess(actorContext);
  const deliveredWhere = {
    deletedAt: null,
    status: "delivered" as const,
    deliveredAt: { gte: start, lt: end },
  };
  const [
    fallback,
    statusGroups,
    totalCount,
    filteredStatusCounts,
    deliveredTodayCount,
    deliveredRevenue,
    creationData,
  ] = await Promise.all([
    getOrdersWorkbenchPage(actorContext, {
      status: statusFilter,
      q,
      wilayaCode,
      dateFrom,
      dateTo,
      page,
      pageSize: 25,
      sort: sortRaw,
    }),
    db.order.groupBy({
      by: ["status"],
      where: { deletedAt: null },
      _count: { _all: true },
    }),
    db.order.count({ where: { deletedAt: null } }),
    hasListFilters
      ? getOrdersWorkbenchStatusCounts(actorContext, {
          q,
          wilayaCode,
          dateFrom,
          dateTo,
        })
      : Promise.resolve(null),
    db.order.count({ where: deliveredWhere }),
    fieldAccess.financials
      ? db.order.aggregate({
          where: deliveredWhere,
          _sum: { totalPrice: true },
        })
      : Promise.resolve(null),
    canCreateOrder
      ? Promise.all([
          // R2-c: the create dialog renders a capped most-recent seed slice
          // only - its comboboxes search the live catalog on demand instead
          // of the page shipping every customer/product into the DOM.
          db.customer.findMany({
            where: { deletedAt: null },
            orderBy: { createdAt: "desc" },
            take: ORDER_FORM_INITIAL_SLICE,
            select: {
              id: true,
              name: true,
              phone: true,
              phoneEnc: true,
              wilaya: true,
              commune: true,
              address: true,
            },
          }),
          db.product.findMany({
            where: { isActive: true, deletedAt: null },
            orderBy: { createdAt: "desc" },
            take: ORDER_FORM_INITIAL_SLICE,
            select: {
              id: true,
              name: true,
              sku: true,
              price: true,
              stock: true,
              lowStockThreshold: true,
              isActive: true,
              productVariants: {
                orderBy: { sortOrder: "asc" },
                select: {
                  id: true,
                  name: true,
                  sku: true,
                  price: true,
                  stock: true,
                  isActive: true,
                },
              },
            },
          }),
        ])
      : Promise.resolve(null),
  ]);

  const lastPage = Math.max(1, Math.ceil(fallback.total / fallback.pageSize));
  if (page > lastPage) {
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (q) params.set("q", q);
    if (wilayaCode) params.set("wilaya", String(wilayaCode));
    if (dateFrom) params.set("from", dateFrom);
    if (dateTo) params.set("to", dateTo);
    params.set("sort", fallback.sort);
    params.set("page", String(lastPage));
    redirect(`/orders?${params.toString()}`);
  }

  // Global counts keep the confirmation-queue badge and KPI cards shop-wide;
  // the status tab badges switch to the filtered truth while a scope is active.
  const counts: Record<string, number> = { all: totalCount };
  for (const group of statusGroups) counts[group.status] = group._count._all;
  const tabCounts = filteredStatusCounts?.counts ?? counts;

  const activeOrders = computeActiveOrderCount(statusGroups);
  const pendingCount = counts.pending ?? 0;
  const todayRevenue = fieldAccess.financials
    ? (deliveredRevenue?._sum.totalPrice ?? 0)
    : null;
  const customers = creationData?.[0] ?? [];
  const products = creationData?.[1] ?? [];
  const statusTabHref = (status: "all" | OrderStatus) =>
    buildOrdersHref(status, { q, wilayaCode, dateFrom, dateTo, sortRaw });

  return (
    <div className="app-content page-sections">
      <PageHeader
        title={t("nav.orders")}
        description={t("orders.subtitle")}
        actions={
          pendingCount > 0 || canExport || canImport || canCreateOrder ? (
            <OrdersHeaderActions
              queue={
                pendingCount > 0 ? (
                  <Button variant="outline" size="sm" asChild>
                    <Link href="/orders/confirmation-queue">
                      <CheckCircle2 className="me-1.5 size-4" aria-hidden="true" />
                      {t("confirmationQueue.title")}
                      <Badge variant="secondary" className="ms-1 px-1.5 py-0 text-xs">
                        {pendingCount}
                      </Badge>
                    </Link>
                  </Button>
                ) : null
              }
              importExport={
                canExport || canImport ? (
                  <ImportExportButtons
                    exportRoute={canExport ? "/api/export/orders" : undefined}
                    importRoute={canImport ? "/api/import/orders" : undefined}
                    filterParams={["q", "wilaya", "from", "to", "status", "sort"]}
                  />
                ) : null
              }
              primary={
                canCreateOrder ? (
                  <CreateParamDialog
                    kind="order"
                    customers={customers}
                    products={products}
                  />
                ) : null
              }
            />
          ) : null
        }
      />

      <WorkbenchSummaryRibbon
        label={t("orders.kpiStrip")}
        items={[
          {
            id: "active",
            label: t("orders.activeOrders"),
            value: activeOrders,
            icon: <ShoppingBag />,
            href: statusTabHref("all"),
            active: !statusFilter,
          },
          {
            id: "pending",
            label: t("orders.pendingConfirmation"),
            value: pendingCount,
            icon: <Clock />,
            tone: pendingCount > 0 ? "warning" : "neutral",
            href:
              statusFilter === "pending"
                ? statusTabHref("all")
                : statusTabHref("pending"),
            active: statusFilter === "pending",
          },
          {
            id: "delivered",
            label: t("orders.deliveredToday"),
            value: deliveredTodayCount,
            icon: <CheckCircle2 />,
            tone: "positive",
            href:
              statusFilter === "delivered"
                ? statusTabHref("all")
                : statusTabHref("delivered"),
            active: statusFilter === "delivered",
          },
          {
            id: "revenue",
            label: t("money.revenueDeliveredToday"),
            value: (
              <WorkbenchSummaryCurrencyValue
                amount={todayRevenue}
                locale={locale}
              />
            ),
            icon: <Banknote />,
            href: "/analytics",
          },
        ]}
      />

      <Tabs key={statusFilter ?? "all"} defaultValue={statusFilter ?? "all"} className="min-w-0">
        <OrdersStatusTabsList className="w-fit max-w-full min-w-0 justify-start">
          {[
            ...STATUS_FILTERS,
            ...EXTRA_STATUS_FILTERS.filter(
              (filter) => (tabCounts[filter.value] ?? 0) > 0 || statusFilter === filter.value,
            ),
          ].map((filter) => (
            // The tabs are links to a re-rendered page, so no panel with the
            // generated id exists; see TabsTrigger for why this is a prop.
            <TabsTrigger
              key={filter.value}
              value={filter.value}
              linksToPage
              asChild
            >
              <Link
                href={statusTabHref(filter.value)}
                className="flex max-w-full !flex-none items-center gap-1.5"
              >
                {t(filter.labelKey)}
                {tabCounts[filter.value] !== undefined ? (
                  <Badge variant="secondary" className="px-1.5 py-0 text-xs">
                    {tabCounts[filter.value]}
                  </Badge>
                ) : null}
              </Link>
            </TabsTrigger>
          ))}
        </OrdersStatusTabsList>
      </Tabs>

      <OrdersDataTable
        fallback={fallback}
        locale={locale}
        statusFilter={statusFilter ?? "all"}
        canCreateOrder={canCreateOrder}
        customers={canCreateOrder ? customers : undefined}
        products={canCreateOrder ? products : undefined}
        extraActions={
          fallback.fieldAccess.risk ? (
            <Button variant="outline" size="sm" asChild>
              <Link href="/risk">
                <ShieldAlert className="me-1.5 size-4" aria-hidden="true" />
                {t("nav.risk")}
              </Link>
            </Button>
          ) : null
        }
      />
    </div>
  );
}
