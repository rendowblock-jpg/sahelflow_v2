"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import {
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  MapPin,
  Package,
  Phone,
  Printer,
  ShieldAlert,
  Truck,
  XCircle,
} from "lucide-react";
import {
  EntityInspector,
  EntityPreview,
  type EntityInspectorStepping,
} from "@/components/entities/entity-context";
import { TechnicalValue } from "@/components/i18n/technical-value";
import { CreateShipment } from "@/components/orders/create-shipment";
import { OrderStatusBadge } from "@/components/orders/order-status-badge";
import { OrderWhatsAppButton } from "@/components/orders/order-whatsapp-button";
import { RiskBadge } from "@/components/risk/risk-badge";
import { RiskLevelBadge } from "@/components/risk/risk-badges";
import { WorkbenchSummaryCurrencyValue } from "@/components/system/workbench-summary-ribbon";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/hooks/use-i18n";
import { useOnlineStatus } from "@/hooks/use-online-status";
import type { Locale } from "@/lib/i18n";
import { translateServerError } from "@/lib/i18n/translate-server-error";
import {
  dispatchQueueDecision,
  isQueueDecisionActionable,
} from "@/lib/orders/confirmation-queue-dispatch";
import {
  REJECTION_REASONS,
  resolveRejectionReasonSubmit,
  type RejectionReasonKey,
} from "@/lib/orders/rejection-reasons";
import type { RiskLevel } from "@/lib/risk-engine/types";
import { fetcher } from "@/lib/swr/fetcher";
import { mutatePrefix } from "@/lib/swr/mutate";
import { toast } from "@/lib/toast";
import { cn, formatDate } from "@/lib/utils";
import { displayWilaya } from "@/lib/wilaya-display";
import type { OrderStatus } from "@/types/domain";
import type {
  ConfirmationQueueRisk,
  MutationAuthority,
  RiskListProjection,
} from "@/types/workbench";

interface OrderDetailApiItem {
  id: string;
  productName: string;
  productVariantName: string | null;
  quantity: number;
  unitPrice: number | null;
  total: number | null;
}

interface OrderDetailApiResponse {
  order: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    version: number;
    totalPrice: number | null;
    deliveryCost: number | null;
    discountDzd: number | null;
    wilaya: string | null;
    commune: string | null;
    address: string | null;
    phone: string | null;
    notes: string | null;
    createdAt: string;
    items: OrderDetailApiItem[];
  };
}

export interface QuickInspectOrderSummary {
  id: string;
  orderNumber: string;
  status: OrderStatus | string;
  version?: number;
  customerName: string | null;
  phone: string | null;
  wilaya: string | null;
  totalPrice: number | null;
  createdAt?: Date | string;
  mutationAuthority: MutationAuthority;
  canUpdate: boolean;
  riskScore?: RiskListProjection | null;
  queueRisk?: ConfirmationQueueRisk | null;
}

interface OrderQuickInspectorProps {
  order: QuickInspectOrderSummary | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: Locale;
  fieldAccess: {
    contact: boolean;
    financials: boolean;
    risk?: boolean;
    update: boolean;
  };
  stepping?: EntityInspectorStepping;
  /** Optional external confirm handler (Confirmation Queue fast path). */
  onConfirm?: () => void | Promise<void>;
  /** Optional external reject-with-reason handler (Confirmation Queue fast path). */
  onReject?: (reason: string) => void | Promise<void>;
  /** Print A6 delivery slip handler shared with the parent table. */
  onPrintSlip?: () => void;
  /** Called after an internal confirm/cancel mutation succeeds. */
  onMutated?: () => void;
  busy?: boolean;
}

export function OrderQuickInspector({
  order,
  open,
  onOpenChange,
  locale,
  fieldAccess,
  stepping,
  onConfirm,
  onReject,
  onPrintSlip,
  onMutated,
  busy = false,
}: OrderQuickInspectorProps) {
  const { t } = useI18n();
  const router = useRouter();
  const online = useOnlineStatus();
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<
    "confirm" | "cancel" | "reject" | null
  >(null);
  const [rejectDraft, setRejectDraft] = useState<{
    orderId: string;
    open: boolean;
    reason: string;
    reasonKey: RejectionReasonKey | null;
  } | null>(null);
  const [bookCourierOrderId, setBookCourierOrderId] = useState<string | null>(
    null,
  );

  const detailKey = open && order ? `/api/orders/${order.id}` : null;
  const { data: detailData, isLoading: detailLoading } =
    useSWR<OrderDetailApiResponse>(detailKey, fetcher, {
      revalidateOnFocus: false,
      dedupingInterval: 10_000,
    });

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setCopiedOrderId(null);
      setRejectDraft(null);
      setBookCourierOrderId(null);
    }
    onOpenChange(nextOpen);
  }

  if (!order) {
    return (
      <EntityInspector open={false} onOpenChange={onOpenChange} title="">
        <div />
      </EntityInspector>
    );
  }

  const orderId = order.id;
  const copiedPhone = open && copiedOrderId === orderId;
  const activeReject =
    open && rejectDraft?.orderId === orderId ? rejectDraft : null;
  const showRejectBox = Boolean(activeReject?.open);
  const rejectReason = activeReject?.reason ?? "";
  const pickedReasonKey = activeReject?.reasonKey ?? null;
  const showBookCourier = open && bookCourierOrderId === orderId;

  const detail = detailData?.order ?? null;
  const effectiveStatus = (detail?.status ?? order.status) as OrderStatus;
  const effectivePhone = fieldAccess.contact
    ? (detail?.phone ?? order.phone)
    : null;
  const effectiveWilaya = fieldAccess.contact
    ? (detail?.wilaya ?? order.wilaya)
    : null;
  const effectiveTotal = fieldAccess.financials
    ? (detail?.totalPrice ?? order.totalPrice)
    : null;
  const effectiveVersion = detail?.version ?? order.version ?? 1;
  const canOpenFull = fieldAccess.contact && fieldAccess.financials;
  const isActionBusy = busy || pendingAction !== null || !online;

  const isLegacy = order.mutationAuthority === "legacy_compatibility";
  const isCanonical = order.mutationAuthority === "canonical_v1";
  const canConfirm =
    fieldAccess.update &&
    order.canUpdate &&
    (effectiveStatus === "pending" || effectiveStatus === "draft") &&
    isQueueDecisionActionable({ mutationAuthority: order.mutationAuthority });

  const canCancelLegacy =
    !onReject &&
    fieldAccess.update &&
    order.canUpdate &&
    isLegacy &&
    (effectiveStatus === "draft" ||
      effectiveStatus === "pending" ||
      effectiveStatus === "confirmed");

  const canRejectWithReason =
    fieldAccess.update &&
    order.canUpdate &&
    effectiveStatus === "pending" &&
    (Boolean(onReject) || isCanonical);

  const canBookCourierInline =
    fieldAccess.update &&
    fieldAccess.contact &&
    order.canUpdate &&
    isLegacy &&
    effectiveStatus === "confirmed";

  const canBookCourierCanonical =
    fieldAccess.update &&
    canOpenFull &&
    isCanonical &&
    effectiveStatus === "confirmed";

  async function handleCopyPhone() {
    if (!effectivePhone) return;
    try {
      await navigator.clipboard.writeText(effectivePhone);
      const targetOrderId = orderId;
      setCopiedOrderId(targetOrderId);
      toast.success(t("inspector.phoneCopied"));
      window.setTimeout(() => {
        setCopiedOrderId((current) =>
          current === targetOrderId ? null : current,
        );
      }, 1800);
    } catch {
      toast.error(t("common.error"));
    }
  }

  async function handleConfirmClick() {
    if (!order || isActionBusy) return;
    if (onConfirm) {
      setPendingAction("confirm");
      try {
        await onConfirm();
      } finally {
        setPendingAction(null);
      }
      return;
    }

    setPendingAction("confirm");
    try {
      if (isCanonical) {
        const outcome = await dispatchQueueDecision(
          {
            id: order.id,
            version: effectiveVersion,
            mutationAuthority: "canonical_v1",
          },
          "confirm",
          {
            locale,
            fallbackMessage: t("orders.statusActions.updateFailed"),
            blockedMessage: t("confirmationQueue.bulk.blockedReason"),
          },
        );
        if (!outcome.ok) {
          throw new Error(outcome.message ?? t("orders.statusActions.updateFailed"));
        }
      } else {
        const response = await fetch(`/api/orders/${order.id}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "confirmed" }),
        });
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as
            | { error?: string }
            | null;
          throw new Error(
            translateServerError(
              payload?.error ?? "",
              t,
              t("orders.statusActions.updateFailed"),
            ),
          );
        }
      }
      toast.success(t("inspector.orderConfirmed"));
      await mutatePrefix("/api/orders");
      onMutated?.();
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : t("orders.statusActions.updateFailed"),
      );
    } finally {
      setPendingAction(null);
    }
  }

  async function handleCancelClick() {
    if (!order || isActionBusy) return;
    setPendingAction("cancel");
    try {
      const response = await fetch(`/api/orders/${order.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "cancelled" }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(
          translateServerError(
            payload?.error ?? "",
            t,
            t("orders.statusActions.updateFailed"),
          ),
        );
      }
      toast.success(t("inspector.orderCancelled"));
      await mutatePrefix("/api/orders");
      onMutated?.();
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : t("orders.statusActions.updateFailed"),
      );
    } finally {
      setPendingAction(null);
    }
  }

  async function handleRejectSubmit() {
    if (!order || isActionBusy || !rejectReason.trim()) return;
    const resolvedReason = resolveRejectionReasonSubmit(
      pickedReasonKey,
      rejectReason,
      t,
    );
    setPendingAction("reject");
    try {
      if (onReject) {
        await onReject(resolvedReason);
      } else if (isCanonical) {
        const outcome = await dispatchQueueDecision(
          {
            id: order.id,
            version: effectiveVersion,
            mutationAuthority: "canonical_v1",
          },
          "reject",
          {
            locale,
            reason: resolvedReason,
            fallbackMessage: t("orders.statusActions.updateFailed"),
            blockedMessage: t("confirmationQueue.bulk.blockedReason"),
          },
        );
        if (!outcome.ok) {
          throw new Error(outcome.message ?? t("orders.statusActions.updateFailed"));
        }
        toast.success(
          t("confirmationQueue.toast.rejected", { number: order.orderNumber }),
        );
        await mutatePrefix("/api/orders");
        onMutated?.();
        router.refresh();
      }
      setRejectDraft(null);
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : t("orders.statusActions.updateFailed"),
      );
    } finally {
      setPendingAction(null);
    }
  }

  const createdTimestamp = detail?.createdAt ?? order.createdAt;

  return (
    <EntityInspector
      open={open}
      onOpenChange={handleOpenChange}
      stepping={stepping}
      title={
        <TechnicalValue className="font-mono text-base font-semibold">
          {order.orderNumber}
        </TechnicalValue>
      }
      badge={
        <OrderStatusBadge
          status={effectiveStatus}
          size="sm"
          disabled
          showChevron={false}
        />
      }
      description={
        createdTimestamp ? formatDate(createdTimestamp, locale) : undefined
      }
      fullHref={canOpenFull ? `/orders/${order.id}` : undefined}
      fullLabel={t("inspector.openFullPage")}
    >
      <div className="space-y-4">
        <div
          className="flex flex-wrap items-center gap-2"
          data-testid="order-inspector-actions"
        >
          {canConfirm ? (
            <Button
              type="button"
              size="sm"
              disabled={isActionBusy}
              onClick={() => void handleConfirmClick()}
              data-testid="inspector-confirm-order"
            >
              {pendingAction === "confirm" ? (
                <Loader2 className="me-1.5 size-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="me-1.5 size-4" aria-hidden="true" />
              )}
              {t("inspector.confirmOrder")}
            </Button>
          ) : null}

          {canCancelLegacy ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-destructive/30 text-destructive hover:bg-destructive-soft hover:text-destructive-ink"
              disabled={isActionBusy}
              onClick={() => void handleCancelClick()}
              data-testid="inspector-cancel-order"
            >
              {pendingAction === "cancel" ? (
                <Loader2 className="me-1.5 size-4 animate-spin" aria-hidden="true" />
              ) : (
                <XCircle className="me-1.5 size-4" aria-hidden="true" />
              )}
              {t("inspector.cancelOrder")}
            </Button>
          ) : null}

          {canRejectWithReason ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-destructive/30 text-destructive hover:bg-destructive-soft hover:text-destructive-ink"
              disabled={isActionBusy}
              onClick={() =>
                setRejectDraft((prev) =>
                  prev && prev.orderId === orderId && prev.open
                    ? null
                    : {
                        orderId,
                        open: true,
                        reason:
                          prev && prev.orderId === orderId ? prev.reason : "",
                        reasonKey:
                          prev && prev.orderId === orderId
                            ? prev.reasonKey
                            : null,
                      },
                )
              }
              data-testid="inspector-reject-toggle"
            >
              <XCircle className="me-1.5 size-4" aria-hidden="true" />
              {t("inspector.rejectOrder")}
            </Button>
          ) : null}

          {canBookCourierInline ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!online}
              onClick={() =>
                setBookCourierOrderId((prev) =>
                  prev === orderId ? null : orderId,
                )
              }
              data-testid="inspector-book-courier"
            >
              <Truck className="me-1.5 size-4" aria-hidden="true" />
              {showBookCourier
                ? t("inspector.hideCourier")
                : t("inspector.bookCourier")}
            </Button>
          ) : canBookCourierCanonical ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              asChild
              data-testid="inspector-book-courier-link"
            >
              <Link href={`/orders/${order.id}`}>
                <Truck className="me-1.5 size-4" aria-hidden="true" />
                {t("inspector.bookCourier")}
              </Link>
            </Button>
          ) : null}

          {fieldAccess.contact && onPrintSlip ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!online}
              onClick={onPrintSlip}
              data-testid="inspector-print-a6"
            >
              <Printer className="me-1.5 size-4" aria-hidden="true" />
              {t("inspector.printA6")}
            </Button>
          ) : null}
        </div>

        {showRejectBox && canRejectWithReason ? (
          <div
            className="space-y-2.5 rounded-surface border border-destructive/25 bg-destructive-soft/30 p-3"
            data-testid="inspector-reject-panel"
          >
            <div className="flex flex-wrap gap-1.5">
              {REJECTION_REASONS.map(({ key, i18nKey }) => {
                const label = t(i18nKey);
                const selected = pickedReasonKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setRejectDraft({
                        orderId,
                        open: true,
                        reason: label,
                        reasonKey: key,
                      });
                    }}
                    className={cn(
                      "rounded-control border px-2 py-1 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "border-destructive/40 bg-destructive-soft text-destructive-ink"
                        : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <Textarea
              value={rejectReason}
              onChange={(event) => {
                setRejectDraft({
                  orderId,
                  open: true,
                  reason: event.target.value,
                  reasonKey: null,
                });
              }}
              placeholder={t("orders.workspace.decision.reasonPlaceholder")}
              rows={2}
              maxLength={500}
              className="bg-card text-sm"
            />
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pendingAction === "reject"}
                onClick={() => setRejectDraft(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={isActionBusy || !rejectReason.trim()}
                onClick={() => void handleRejectSubmit()}
                data-testid="inspector-reject-submit"
              >
                {pendingAction === "reject" ? (
                  <Loader2 className="me-1.5 size-4 animate-spin" aria-hidden="true" />
                ) : null}
                {t("confirmationQueue.reject.submit")}
              </Button>
            </div>
          </div>
        ) : null}

        {showBookCourier && canBookCourierInline ? (
          <div data-testid="inspector-courier-panel">
            <CreateShipment
              orderId={order.id}
              orderStatus={effectiveStatus}
              wilaya={effectiveWilaya ?? undefined}
              commune={detail?.commune ?? undefined}
              codAmount={effectiveTotal ?? undefined}
            />
          </div>
        ) : null}

        {fieldAccess.contact ? (
          <EntityPreview
            title={
              <bdi dir="auto">
                {order.customerName ?? t("orders.customer")}
              </bdi>
            }
            description={
              effectiveWilaya ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {displayWilaya(effectiveWilaya, locale) || effectiveWilaya}
                    {detail?.commune ? ` · ${detail.commune}` : ""}
                  </span>
                </span>
              ) : undefined
            }
          >
            <div className="space-y-2.5">
              {effectivePhone ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border/70 bg-muted/30 px-3 py-2">
                  <a
                    href={`tel:${effectivePhone}`}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground hover:text-primary hover:underline"
                  >
                    <Phone className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    <TechnicalValue>{effectivePhone}</TechnicalValue>
                  </a>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => void handleCopyPhone()}
                      data-testid="inspector-copy-phone"
                    >
                      {copiedPhone ? (
                        <Check className="me-1 size-3.5 text-success" aria-hidden="true" />
                      ) : (
                        <Copy className="me-1 size-3.5" aria-hidden="true" />
                      )}
                      {copiedPhone ? t("common.copied") : t("inspector.copyPhone")}
                    </Button>
                    <OrderWhatsAppButton
                      phone={effectivePhone}
                      customerName={order.customerName}
                      orderNumber={order.orderNumber}
                      total={effectiveTotal}
                      variant="outline"
                      size="sm"
                      label={t("inspector.whatsapp")}
                      className="h-7 px-2 text-xs text-success hover:text-success"
                      testId="inspector-whatsapp-order"
                    />
                  </div>
                </div>
              ) : null}
              {detail?.address ? (
                <p className="text-xs leading-5 text-muted-foreground">
                  {detail.address}
                </p>
              ) : null}
            </div>
          </EntityPreview>
        ) : null}

        {fieldAccess.risk !== false && (order.riskScore || order.queueRisk) ? (
          <EntityPreview
            title={
              <span className="inline-flex items-center gap-1.5">
                <ShieldAlert className="size-4 text-muted-foreground" aria-hidden="true" />
                {t("inspector.riskVerdict")}
              </span>
            }
            actions={
              order.riskScore ? (
                <RiskBadge
                  level={order.riskScore.level as RiskLevel}
                  score={order.riskScore.score}
                />
              ) : order.queueRisk ? (
                <RiskLevelBadge level={order.queueRisk.level} />
              ) : undefined
            }
          >
            {order.queueRisk && order.queueRisk.reasons.length > 0 ? (
              <ul className="space-y-1 text-xs text-muted-foreground">
                {order.queueRisk.reasons.map((reason) => (
                  <li key={reason.code} className="leading-5">
                    • {t(reason.key)}
                  </li>
                ))}
              </ul>
            ) : null}
          </EntityPreview>
        ) : null}

        <EntityPreview
          title={
            <span className="inline-flex items-center gap-1.5">
              <Package className="size-4 text-muted-foreground" aria-hidden="true" />
              {t("orders.items")}
            </span>
          }
          actions={
            effectiveTotal !== null ? (
              <span className="text-sm font-semibold tabular-nums" data-money>
                <WorkbenchSummaryCurrencyValue
                  amount={effectiveTotal}
                  locale={locale}
                />
              </span>
            ) : undefined
          }
        >
          {detailLoading && !detail ? (
            <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              <span>{t("inspector.loadingOrder")}</span>
            </div>
          ) : detail && detail.items.length > 0 ? (
            <div className="space-y-2.5">
              <ul className="divide-y divide-border/60">
                {detail.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-baseline justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">
                        <bdi dir="auto">{item.productName}</bdi>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {item.productVariantName ? `${item.productVariantName} · ` : ""}
                        ×{item.quantity}
                      </div>
                    </div>
                    {fieldAccess.financials && item.total !== null ? (
                      <span className="shrink-0 text-xs font-medium tabular-nums" data-money>
                        <WorkbenchSummaryCurrencyValue
                          amount={item.total}
                          locale={locale}
                        />
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
              {fieldAccess.financials && effectiveTotal !== null ? (
                <div className="space-y-1 border-t border-border/70 pt-2.5 text-xs">
                  {detail.deliveryCost != null && detail.deliveryCost > 0 ? (
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>{t("deliveries.table.cost")}</span>
                      <span className="tabular-nums">
                        <WorkbenchSummaryCurrencyValue
                          amount={detail.deliveryCost}
                          locale={locale}
                        />
                      </span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between text-sm font-semibold text-foreground">
                    <span>{t("orders.total")}</span>
                    <span className="tabular-nums" data-money>
                      <WorkbenchSummaryCurrencyValue
                        amount={effectiveTotal}
                        locale={locale}
                      />
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{t("inspector.noItems")}</p>
          )}
        </EntityPreview>

        {detail?.notes ? (
          <EntityPreview title={t("orders.notes")}>
            <p className="whitespace-pre-wrap text-xs leading-5 text-muted-foreground">
              {detail.notes}
            </p>
          </EntityPreview>
        ) : null}
      </div>
    </EntityInspector>
  );
}
