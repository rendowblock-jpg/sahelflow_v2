import { redirect } from "next/navigation";
import { AlertTriangle, TrendingUp, UserCheck, Users } from "lucide-react";

import { CustomersDataTable } from "@/components/customers/customers-data-table";
import { OfflineWriteGate } from "@/components/orders/offline-write-gate";
import { CreateParamDialog } from "@/components/shared/create-param-dialog";
import { ImportExportButtons } from "@/components/shared/import-export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import {
  WorkbenchSummaryCurrencyValue,
  WorkbenchSummaryRibbon,
} from "@/components/system/workbench-summary-ribbon";
import {
  getCustomersWorkbenchPage,
  getCustomerWorkbenchSummary,
  resolveCustomerWorkbenchAccess,
} from "@/lib/customers/customer-workbench";
import { getI18n } from "@/lib/i18n-server";
import { requireTrustedAction } from "@/lib/identity/authorization";
import { formatDZD } from "@/lib/utils";

export const dynamic = "force-dynamic";

type CustomersPageProps = {
  searchParams: Promise<{
    page?: string;
    q?: string;
    risk?: string;
    create?: string;
  }>;
};

export default async function CustomersPage({ searchParams }: CustomersPageProps) {
  const { t, locale } = await getI18n();
  const actorContext = await requireTrustedAction("customers.read");
  const access = resolveCustomerWorkbenchAccess(actorContext);
  const { page: pageRaw, q: qRaw, risk: riskRaw } = await searchParams;
  const requestedPage = Number.parseInt(pageRaw ?? "1", 10);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0
    ? requestedPage
    : 1;
  const q = qRaw?.trim() || undefined;
  const highRiskOnly = riskRaw === "high";

  const [fallback, summary] = await Promise.all([
    getCustomersWorkbenchPage(actorContext, {
      page,
      pageSize: 25,
      q,
      risk: highRiskOnly ? "high" : undefined,
    }),
    getCustomerWorkbenchSummary(actorContext),
  ]);
  const lastPage = Math.max(1, Math.ceil(fallback.total / fallback.pageSize));
  if (page > lastPage) {
    const params = new URLSearchParams({ page: String(lastPage) });
    if (q) params.set("q", q);
    if (highRiskOnly) params.set("risk", "high");
    redirect(`/customers?${params.toString()}`);
  }

  const activePct = summary.total > 0
    ? Math.round((summary.active / summary.total) * 100)
    : 0;
  const avgSpent =
    summary.total > 0 && summary.totalSpent !== null
      ? Math.round(summary.totalSpent / summary.total)
      : null;
  const atRiskPct =
    summary.total > 0 && summary.atRisk !== null
      ? Math.round((summary.atRisk / summary.total) * 100)
      : null;
  const canCreate = access.manage && access.contactUpdate;

  return (
    <div className="app-content page-sections">
      <PageHeader
        title={t("customers.title")}
        description={t("customers.subtitle")}
        actions={access.export || access.import || canCreate ? (
          <div className="flex flex-wrap items-center gap-2">
            {access.export || access.import ? (
              <ImportExportButtons
                exportRoute={access.export ? "/api/export/customers" : undefined}
                importRoute={access.import ? "/api/import/customers" : undefined}
              />
            ) : null}
            {canCreate ? (
              <OfflineWriteGate>
                <CreateParamDialog kind="customer" />
              </OfflineWriteGate>
            ) : null}
          </div>
        ) : undefined}
      />

      <WorkbenchSummaryRibbon
        label={t("customers.kpiStrip")}
        items={[
          {
            id: "total",
            label: t("customers.totalCustomers"),
            value: summary.total,
            icon: <Users />,
            href: "/customers",
            active: !highRiskOnly,
          },
          {
            id: "active",
            label: t("customers.activeCustomers"),
            value: summary.active,
            icon: <UserCheck />,
            tone: "positive",
            hint: t("customers.activePct", { pct: activePct }),
          },
          {
            id: "at-risk",
            label: t("customers.atRisk"),
            value: summary.atRisk ?? "—",
            icon: <AlertTriangle />,
            tone: summary.atRisk !== null && summary.atRisk > 0 ? "warning" : "neutral",
            hint:
              atRiskPct === null
                ? undefined
                : atRiskPct > 0
                  ? t("customers.atRiskPct", { pct: atRiskPct })
                  : t("customers.noRisk"),
            href: access.risk
              ? highRiskOnly
                ? "/customers"
                : "/customers?risk=high"
              : undefined,
            active: access.risk && highRiskOnly,
          },
          {
            id: "total-spent",
            label: t("customers.totalSpent"),
            value: (
              <WorkbenchSummaryCurrencyValue
                amount={summary.totalSpent}
                locale={locale}
              />
            ),
            icon: <TrendingUp />,
            hint:
              avgSpent === null
                ? undefined
                : t("customers.avgSpent", {
                    amount: formatDZD(avgSpent, locale),
                  }),
            href: "/analytics",
          },
        ]}
      />

      <CustomersDataTable
        fallback={{
          ...fallback,
          customers: fallback.customers.map((customer) => ({
            ...customer,
            createdAt:
              customer.createdAt instanceof Date
                ? customer.createdAt.toISOString()
                : customer.createdAt,
          })),
        }}
        locale={locale}
      />
    </div>
  );
}
