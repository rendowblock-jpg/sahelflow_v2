import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  PackageCheck,
  RotateCcw,
} from "lucide-react";
import { ReturnsDataTable } from "@/components/returns/returns-data-table";
import { ImportExportButtons } from "@/components/shared/import-export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import { WorkbenchSummaryRibbon } from "@/components/system/workbench-summary-ribbon";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { getI18n } from "@/lib/i18n-server";
import { requireTrustedAction } from "@/lib/identity/authorization";
import {
  getReturnWorkbenchPage,
  resolveReturnWorkbenchAccess,
} from "@/lib/returns/return-workbench";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("metadata.title.returns") };
}

export const dynamic = "force-dynamic";

const VALID_RETURN_STATUSES = new Set([
  "requested",
  "approved",
  "rejected",
  "completed",
]);
const VALID_RETURN_TYPES = new Set(["return", "exchange"]);

export default async function ReturnsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; status?: string; type?: string }>;
}) {
  const actorContext = await requireTrustedAction("orders.read");
  const { t, locale } = await getI18n();
  const resolvedSearchParams = await searchParams;
  const requestedPage = Number.parseInt(resolvedSearchParams.page ?? "1", 10);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0
    ? requestedPage
    : 1;
  const statusFilter =
    resolvedSearchParams.status && VALID_RETURN_STATUSES.has(resolvedSearchParams.status)
      ? resolvedSearchParams.status
      : undefined;
  const typeFilter =
    resolvedSearchParams.type && VALID_RETURN_TYPES.has(resolvedSearchParams.type)
      ? resolvedSearchParams.type
      : undefined;
  const access = resolveReturnWorkbenchAccess(actorContext);

  const [fallback, statusCounts, typeCounts] = await Promise.all([
    getReturnWorkbenchPage(actorContext, {
      page,
      pageSize: 25,
      status: statusFilter,
      type: typeFilter,
    }),
    db.return.groupBy({
      by: ["status"],
      where: { deletedAt: null },
      _count: { _all: true },
    }),
    db.return.groupBy({
      by: ["type"],
      where: { deletedAt: null },
      _count: { _all: true },
    }),
  ]);

  const lastPage = Math.max(1, Math.ceil(fallback.total / fallback.pageSize));
  if (page > lastPage) {
    const params = new URLSearchParams({ page: String(lastPage) });
    if (statusFilter) params.set("status", statusFilter);
    if (typeFilter) params.set("type", typeFilter);
    redirect(`/returns?${params.toString()}`);
  }

  const statusMap = new Map(statusCounts.map((group) => [group.status, group._count._all]));
  const typeMap = new Map(typeCounts.map((group) => [group.type, group._count._all]));
  const total = statusCounts.reduce((sum, group) => sum + group._count._all, 0);
  const requestedCount = statusMap.get("requested") ?? 0;
  const completedCount = statusMap.get("completed") ?? 0;
  const exchangeCount = typeMap.get("exchange") ?? 0;
  const completedPct = total > 0 ? Math.round((completedCount / total) * 100) : 0;
  const exchangePct = total > 0 ? Math.round((exchangeCount / total) * 100) : 0;

  return (
    <div className="app-content page-sections">
      <PageHeader
        title={t("nav.returns")}
        description={t("returns.subtitle")}
        actions={access.export || access.create ? (
          <div className="flex flex-wrap items-center gap-2">
            {access.export ? <ImportExportButtons exportRoute="/api/export/returns" /> : null}
            {/* S03c-09: a return is requested from the delivered order itself
                (the governed customer-return command on the order page).
                POST /api/returns refuses every create, so this page no longer
                offers a form that can only fail. */}
            {access.create ? (
              <Button variant="outline" size="sm" asChild>
                <Link href="/orders?status=delivered">
                  <PackageCheck className="h-4 w-4" aria-hidden="true" />
                  {t("returns.empty.action")}
                </Link>
              </Button>
            ) : null}
          </div>
        ) : undefined}
      />

      <WorkbenchSummaryRibbon
        label={t("returns.kpiStrip")}
        items={[
          {
            id: "total",
            label: t("returns.totalReturns"),
            value: total,
            icon: <RotateCcw />,
            href: "/returns",
            active: !statusFilter && !typeFilter,
          },
          {
            id: "waiting",
            label: t("returns.waiting"),
            value: requestedCount,
            icon: <Clock />,
            tone: requestedCount > 0 ? "warning" : "neutral",
            hint: t("returns.waitingTrend"),
            href:
              statusFilter === "requested"
                ? "/returns"
                : "/returns?status=requested",
            active: statusFilter === "requested",
          },
          {
            id: "completed",
            label: t("returns.completed"),
            value: completedCount,
            icon: <CheckCircle2 />,
            tone: "positive",
            hint: t("returns.completedPct", { pct: completedPct }),
            href:
              statusFilter === "completed"
                ? "/returns"
                : "/returns?status=completed",
            active: statusFilter === "completed",
          },
          {
            id: "exchanges",
            label: t("returns.exchanges"),
            value: exchangeCount,
            icon: <ArrowLeftRight />,
            hint: t("returns.exchangePct", { pct: exchangePct }),
            href:
              typeFilter === "exchange"
                ? "/returns"
                : "/returns?type=exchange",
            active: typeFilter === "exchange",
          },
        ]}
      />

      <section aria-labelledby="returns-history-title" className="space-y-3">
        <h2 id="returns-history-title" className="text-base font-semibold">
          {t("returns.history")}
        </h2>
        <ReturnsDataTable
          fallback={{
            ...fallback,
            returns: fallback.returns.map((entry) => ({
              ...entry,
              createdAt:
                entry.createdAt instanceof Date
                  ? entry.createdAt.toISOString()
                  : entry.createdAt,
            })),
          }}
          locale={locale}
        />
      </section>
    </div>
  );
}
