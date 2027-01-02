"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye, PanelRightOpen } from "lucide-react";

import { DataTable } from "@/components/data-table/data-table";
import { TechnicalValue } from "@/components/i18n/technical-value";
import { ReturnQuickInspector } from "@/components/returns/return-quick-inspector";
import { ReturnStatusBadge } from "@/components/returns/return-status-badge";
import { ReturnsEmptyState } from "@/components/shared/empty-states";
import { ListErrorState, ListStatusBanner } from "@/components/orders/list-status-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  useReturns,
  type ReturnListItem,
  type ReturnsResponse,
} from "@/hooks/swr/use-returns";
import { useI18n } from "@/hooks/use-i18n";
import { useOnlineStatus } from "@/hooks/use-online-status";
import type { Locale } from "@/lib/i18n";
import { formatDate } from "@/lib/utils";

const TYPE_I18N: Record<string, string> = {
  return: "returns.type.return",
  exchange: "returns.type.exchange",
};

interface ReturnsDataTableProps {
  fallback: ReturnsResponse;
  locale: Locale;
}

export function ReturnsDataTable({ fallback, locale }: ReturnsDataTableProps) {
  const { t } = useI18n();
  const router = useRouter();
  const { data, error, isLoading, mutate, pagination } = useReturns({ fallback });
  const online = useOnlineStatus();
  const access = data?.fieldAccess ?? fallback.fieldAccess;
  const canViewDetail = access.contact && access.financials;
  const returns = data?.returns ?? [];
  const [inspectedReturnId, setInspectedReturnId] = useState<string | null>(null);
  const inspectedIndex = inspectedReturnId
    ? returns.findIndex((entry) => entry.id === inspectedReturnId)
    : -1;
  const inspectedReturn =
    inspectedIndex >= 0 ? (returns[inspectedIndex] ?? null) : null;

  const columns: ColumnDef<ReturnListItem, unknown>[] = [
    {
      id: "order",
      accessorKey: "order.orderNumber",
      header: () => t("returns.table.order"),
      cell: ({ row }) =>
        canViewDetail ? (
          <Link
            href={`/orders/${row.original.orderId}`}
            className="rounded-control font-mono text-sm font-medium text-foreground/85 underline-offset-4 outline-none transition-colors hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            <TechnicalValue data-order-number>
              {row.original.order?.orderNumber ?? "—"}
            </TechnicalValue>
          </Link>
        ) : (
          <TechnicalValue className="text-sm font-medium" data-order-number>
            {row.original.order?.orderNumber ?? "—"}
          </TechnicalValue>
        ),
      meta: { mobile: { slot: "title" } },
      enableSorting: false,
    },
    ...(access.contact
      ? [
          {
            id: "customer",
            header: () => t("returns.table.customer"),
            cell: ({ row }: { row: { original: ReturnListItem } }) =>
              row.original.order?.customer?.name ?? "—",
            meta: { mobile: { slot: "subtitle" as const } },
            enableSorting: false,
          } satisfies ColumnDef<ReturnListItem, unknown>,
        ]
      : []),
    {
      accessorKey: "type",
      header: () => t("returns.table.type"),
      cell: ({ row }) => (
        <Badge variant="outline">
          {t(TYPE_I18N[row.original.type] ?? row.original.type)}
        </Badge>
      ),
      meta: { mobile: { slot: "field" } },
      enableSorting: false,
    },
    {
      accessorKey: "reason",
      header: () => t("returns.table.reason"),
      cell: ({ row }) => <span>{row.original.reason}</span>,
      // Seller free-text — wrap it instead of silently clipping (F26).
      meta: { hideOn: "md", wrap: true, mobile: { slot: "field" } },
      enableSorting: false,
    },
    {
      accessorKey: "status",
      header: () => t("returns.table.status"),
      cell: ({ row }) => (
        <ReturnStatusBadge
          returnId={row.original.id}
          status={row.original.status as "requested" | "approved" | "rejected" | "completed"}
          size="sm"
          disabled={!access.manage || !online}
        />
      ),
      meta: { align: "center", mobile: { slot: "status" } },
      enableSorting: false,
    },
    {
      accessorKey: "createdAt",
      header: () => t("returns.table.date"),
      cell: ({ row }) => (
        <span className="text-sm text-muted-foreground">
          {formatDate(row.original.createdAt, locale)}
        </span>
      ),
      meta: { hideOn: "lg", mobile: { slot: "time" } },
      enableSorting: false,
    },
    {
      id: "actions",
      header: () => t("common.actions"),
      cell: ({ row }: { row: { original: ReturnListItem } }) => (
        <div
          className="flex items-center justify-end gap-1"
          onClick={(event) => event.stopPropagation()}
        >
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            data-no-row-click
            data-testid="returns-row-inspect"
            title={t("inspector.quickInspect")}
            aria-label={t("inspector.quickInspect")}
            onClick={() => setInspectedReturnId(row.original.id)}
          >
            <PanelRightOpen className="size-4" aria-hidden="true" />
          </Button>
          {canViewDetail ? (
            <Button
              variant="ghost"
              size="icon-sm"
              asChild
              title={t("returns.view")}
            >
              <Link
                href={`/returns/${row.original.id}`}
                aria-label={t("returns.view")}
              >
                <Eye className="size-4" aria-hidden="true" />
              </Link>
            </Button>
          ) : null}
        </div>
      ),
      meta: { align: "end" as const, width: "w-24", mobile: { slot: "actions" as const } },
      enableSorting: false,
    },
  ];

  const refetch = () => {
    void Promise.resolve(mutate()).catch(() => undefined);
  };

  if (error && !data) {
    return (
      <div className="space-y-3">
        <ListStatusBanner offline={!online} error={error} rows={undefined} onRefresh={refetch} />
        <ListErrorState error={error} onRetry={refetch} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <ListStatusBanner
        offline={!online}
        error={error}
        rows={data?.returns}
       
        onRefresh={refetch}
      />
      <DataTable
        columns={columns}
        data={returns}
        isLoading={isLoading}
        pagination={pagination}
        onRowClick={canViewDetail ? (row) => router.push(`/returns/${row.id}`) : undefined}
        getRowId={(row) => row.id}
        emptyState={<ReturnsEmptyState />}
      />
      <ReturnQuickInspector
        entry={inspectedReturn}
        open={inspectedReturn !== null}
        onOpenChange={(open) => {
          if (!open) setInspectedReturnId(null);
        }}
        locale={locale}
        access={access}
        stepping={
          inspectedIndex >= 0
            ? {
                currentIndex: inspectedIndex,
                total: returns.length,
                onPrevious: () => {
                  const prev = returns[inspectedIndex - 1];
                  if (prev) setInspectedReturnId(prev.id);
                },
                onNext: () => {
                  const next = returns[inspectedIndex + 1];
                  if (next) setInspectedReturnId(next.id);
                },
              }
            : undefined
        }
        onUpdated={refetch}
      />
    </div>
  );
}
