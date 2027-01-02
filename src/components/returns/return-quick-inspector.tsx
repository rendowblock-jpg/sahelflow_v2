"use client";

import { Hash, RotateCcw } from "lucide-react";
import {
  EntityInspector,
  EntityLink,
  EntityPreview,
  type EntityInspectorStepping,
} from "@/components/entities/entity-context";
import { TechnicalValue } from "@/components/i18n/technical-value";
import { ReturnDetailActions } from "@/components/returns/return-detail-actions";
import { ReturnStatusBadge } from "@/components/returns/return-status-badge";
import { Badge } from "@/components/ui/badge";
import type { ReturnListItem } from "@/hooks/swr/use-returns";
import { useI18n } from "@/hooks/use-i18n";
import type { Locale } from "@/lib/i18n";
import { formatDate } from "@/lib/utils";

const TYPE_I18N: Record<string, string> = {
  return: "returns.type.return",
  exchange: "returns.type.exchange",
};

interface ReturnQuickInspectorProps {
  entry: ReturnListItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: Locale;
  access: {
    contact: boolean;
    financials: boolean;
    manage: boolean;
  };
  stepping?: EntityInspectorStepping;
  onUpdated?: () => void;
}

export function ReturnQuickInspector({
  entry,
  open,
  onOpenChange,
  locale,
  access,
  stepping,
  onUpdated,
}: ReturnQuickInspectorProps) {
  const { t } = useI18n();

  if (!entry) {
    return (
      <EntityInspector open={false} onOpenChange={onOpenChange} title="">
        <div />
      </EntityInspector>
    );
  }

  const canViewDetail = access.contact && access.financials;
  const isActionable = entry.status === "requested" || entry.status === "approved";

  return (
    <EntityInspector
      open={open}
      onOpenChange={onOpenChange}
      stepping={stepping}
      title={
        <span className="inline-flex items-center gap-1.5">
          <RotateCcw className="size-4 text-muted-foreground" aria-hidden="true" />
          <TechnicalValue className="font-mono text-base font-semibold">
            {entry.order?.orderNumber ?? "—"}
          </TechnicalValue>
        </span>
      }
      badge={
        <ReturnStatusBadge
          returnId={entry.id}
          status={entry.status as "requested" | "approved" | "rejected" | "completed"}
          size="sm"
          disabled
        />
      }
      description={formatDate(entry.createdAt, locale)}
      fullHref={canViewDetail ? `/returns/${entry.id}` : undefined}
      fullLabel={t("inspector.openFullPage")}
    >
      <div className="space-y-4">
        <EntityPreview
          title={t("returns.customerAndOrder")}
          actions={
            <Badge variant="outline">
              {t(TYPE_I18N[entry.type] ?? entry.type)}
            </Badge>
          }
        >
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">
                {t("returns.table.order")}
              </dt>
              <dd className="mt-1">
                {canViewDetail ? (
                  <EntityLink
                    href={`/orders/${entry.orderId}`}
                    label={
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Hash className="size-3.5" aria-hidden="true" />
                        {entry.order?.orderNumber ?? "—"}
                      </span>
                    }
                  />
                ) : (
                  <TechnicalValue className="text-sm font-medium">
                    {entry.order?.orderNumber ?? "—"}
                  </TechnicalValue>
                )}
              </dd>
            </div>
            {access.contact ? (
              <div>
                <dt className="text-xs text-muted-foreground">
                  {t("returns.table.customer")}
                </dt>
                <dd className="mt-1 font-medium">
                  <bdi dir="auto">{entry.order?.customer?.name ?? "—"}</bdi>
                </dd>
              </div>
            ) : null}
          </dl>
        </EntityPreview>

        <EntityPreview title={t("returns.reason")}>
          <p className="whitespace-pre-wrap text-sm leading-6 text-foreground">
            {entry.reason}
          </p>
          {entry.notes ? (
            <div className="mt-3 border-t border-border/60 pt-2.5">
              <div className="text-xs font-medium text-muted-foreground">
                {t("inspector.returnNotes")}
              </div>
              <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">
                {entry.notes}
              </p>
            </div>
          ) : null}
        </EntityPreview>

        {access.manage ? (
          <EntityPreview title={t("inspector.returnActions")}>
            {isActionable ? (
              <ReturnDetailActions
                returnId={entry.id}
                orderId={entry.orderId}
                status={entry.status}
                returnType={entry.type}
                orderStatus={entry.order?.status ?? ""}
                onUpdated={onUpdated}
              />
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("inspector.returnClosed")}
              </p>
            )}
          </EntityPreview>
        ) : null}
      </div>
    </EntityInspector>
  );
}
