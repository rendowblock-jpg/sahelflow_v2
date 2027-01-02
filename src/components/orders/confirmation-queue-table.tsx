"use client";

import { useEffect, useRef, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  PanelRightOpen,
  Phone,
  Printer,
  X,
  XCircle,
} from "lucide-react";

import {
  DataTable,
  selectColumn,
  type BulkAction,
} from "@/components/data-table/data-table";
import { TechnicalValue } from "@/components/i18n/technical-value";
import { OrderStatusBadge } from "@/components/orders/order-status-badge";
import { RiskLevelBadge } from "@/components/risk/risk-badges";
import { OrderWhatsAppButton } from "@/components/orders/order-whatsapp-button";
import { OrderQuickInspector, type QuickInspectOrderSummary } from "@/components/orders/order-quick-inspector";
import {
  loadDeliverySlipsForOrders,
  useDeliverySlipPrinting,
} from "@/components/orders/delivery-slip";
import { StateSurface } from "@/components/shared/state-surface";
import { ListErrorState, ListStatusBanner } from "@/components/orders/list-status-banner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useConfirmationQueue } from "@/hooks/swr/use-confirmation-queue";
import { useI18n } from "@/hooks/use-i18n";
import { useOnlineStatus } from "@/hooks/use-online-status";
import {
  dispatchQueueDecision,
  isQueueDecisionActionable,
  runQueueDecisionBatch,
  summarizeBatchFailures,
  type QueueDecision,
} from "@/lib/orders/confirmation-queue-dispatch";
import {
  REJECTION_REASONS,
  resolveRejectionReasonSubmit,
  type RejectionReasonKey,
} from "@/lib/orders/rejection-reasons";
import { mutatePrefix } from "@/lib/swr/mutate";
import { translateServerError } from "@/lib/i18n/translate-server-error";
import { toast } from "@/lib/toast";
import { buildOrderWhatsAppMessage } from "@/lib/i18n/order-actions-runtime";
import { buildWhatsAppLink } from "@/lib/whatsapp/deep-link";
import { cn, formatDZD, formatOperationalAge } from "@/lib/utils";
import type {
  ConfirmationQueueItem,
  ConfirmationQueueResponse,
} from "@/types/workbench";
import { displayWilaya } from "@/lib/wilaya-display";

interface ConfirmationQueueTableProps {
  fallback: ConfirmationQueueResponse;
  locale: "ar" | "fr" | "en";
}

/** MENA confirmation economics: deciding within 60 minutes cuts refusals. */
const CONFIRMATION_SLA_MINUTES = 60;

interface RejectReasonFormProps {
  title: string;
  submitLabel: string;
  busy: boolean;
  legacyHint: string | null;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}

/**
 * Compact rejection form shared by the per-row popover and the bulk bar
 * popover: one-click quick reasons (COD reality: fake orders, unreachable
 * customers) plus an optional free note, mirroring the governed decision
 * contract that requires a reason for every rejection.
 *
 * Quick-picks submit a locale-stable enum key (see rejection-reasons.ts); the
 * textarea shows the localized label for reading while the pick is active.
 */
function RejectReasonForm({
  title,
  submitLabel,
  busy,
  legacyHint,
  onClose,
  onSubmit,
}: RejectReasonFormProps) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [pickedKey, setPickedKey] = useState<RejectionReasonKey | null>(null);

  return (
    <div className="space-y-3" data-testid="queue-reject-form">
      <p className="text-sm font-medium text-foreground">{title}</p>
      <div
        className="flex flex-wrap gap-1.5"
        role="group"
        aria-label={t("confirmationQueue.reject.quickPicksLabel")}
      >
        {REJECTION_REASONS.map(({ key, i18nKey }) => {
          const label = t(i18nKey);
          const selected = pickedKey === key;
          return (
            <button
              key={key}
              type="button"
              data-testid="queue-reject-quickpick"
              data-reason-key={key}
              data-selected={selected}
              onClick={() => {
                setPickedKey(key);
                setReason(label);
              }}
              className={cn(
                "rounded-control border px-2 py-1 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                selected
                  ? "border-destructive/40 bg-destructive-soft text-destructive-ink"
                  : "border-border text-muted-foreground hover:bg-muted/50 hover:text-foreground",
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">
          {t("orders.workspace.decision.reasonLabel")}
        </span>
        <Textarea
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            setPickedKey(null);
          }}
          placeholder={t("orders.workspace.decision.reasonPlaceholder")}
          maxLength={500}
          rows={2}
          className="text-sm"
        />
      </label>
      {legacyHint ? (
        <p className="text-xs leading-5 text-muted-foreground">{legacyHint}</p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button
          size="sm"
          variant="destructive"
          disabled={busy || !reason.trim()}
          onClick={() =>
            onSubmit(resolveRejectionReasonSubmit(pickedKey, reason, t))
          }
        >
          {busy ? (
            <Loader2 className="me-1.5 size-4 animate-spin" aria-hidden="true" />
          ) : (
            <X className="me-1.5 size-4" aria-hidden="true" />
          )}
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}

interface QueueRowActionsProps {
  order: ConfirmationQueueItem;
  busy: boolean;
  rejectOpen: boolean;
  onRejectOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  onReject: (reason: string) => void;
  onInspect: () => void;
}

/**
 * Two compact inline actions per queue row. Confirm is a single click; reject
 * opens a small anchored popover instead of a full dialog, so the confirmation
 * loop stays inside the queue (the detail page's OrderStatusActions is
 * deliberately NOT reused — this is the queue's own authority dispatch).
 */
function QueueRowActions({
  order,
  busy,
  rejectOpen,
  onRejectOpenChange,
  onConfirm,
  onReject,
  onInspect,
}: QueueRowActionsProps) {
  const { t } = useI18n();

  return (
    <div className="flex items-center justify-end gap-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="size-8"
            disabled={busy}
            aria-label={t("inspector.quickInspect")}
            data-testid="queue-row-inspect"
            data-no-row-click
            onClick={(event) => {
              event.stopPropagation();
              onInspect();
            }}
          >
            <PanelRightOpen className="size-4" aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("inspector.quickInspect")}</TooltipContent>
      </Tooltip>
      {/* R3-b: WhatsApp confirmation deep link — the queue's fastest contact
          channel next to the governed confirm/reject actions. */}
      <OrderWhatsAppButton
        phone={order.phone}
        customerName={order.customerName}
        orderNumber={order.orderNumber}
        total={order.totalPrice}
        iconOnly
        testId="queue-row-whatsapp"
      />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="icon-sm"
            variant="outline"
            className="size-8 text-success hover:text-success"
            aria-label={t("confirmationQueue.inline.confirm")}
            data-testid="queue-row-confirm"
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="size-4" aria-hidden="true" />
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("confirmationQueue.inline.confirm")}</TooltipContent>
      </Tooltip>

      <Popover open={rejectOpen} onOpenChange={onRejectOpenChange}>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <Button
                size="icon-sm"
                variant="outline"
                className="size-8 text-destructive hover:text-destructive"
                aria-label={t("confirmationQueue.inline.reject")}
                data-testid="queue-row-reject"
                disabled={busy}
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent>{t("confirmationQueue.inline.reject")}</TooltipContent>
        </Tooltip>
        <PopoverContent align="end" className="w-80">
          <RejectReasonForm
            title={t("confirmationQueue.reject.popoverTitle", {
              number: order.orderNumber,
            })}
            submitLabel={t("confirmationQueue.reject.submit")}
            busy={busy}
            legacyHint={
              order.mutationAuthority === "legacy_compatibility"
                ? t("confirmationQueue.reject.legacyHint")
                : null
            }
            onClose={() => onRejectOpenChange(false)}
            onSubmit={onReject}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

function QueueRiskFlag({
  risk,
}: {
  risk: NonNullable<ConfirmationQueueItem["risk"]>;
}) {
  const { t } = useI18n();
  const top = risk.reasons[0];
  if (!top) return null;
  const all = risk.reasons.map((reason) => t(reason.key)).join(" · ");
  return (
    <div
      data-testid="queue-risk-flag"
      title={all}
      className="flex min-w-0 max-w-full flex-col items-start gap-0.5"
    >
      <RiskLevelBadge level={risk.level} />
      <span
        data-testid="queue-risk-reason"
        className="max-w-[180px] whitespace-normal break-words text-[11px] leading-tight text-muted-foreground"
      >
        {t(top.key)}
      </span>
    </div>
  );
}

export function ConfirmationQueueTable({
  fallback,
  locale,
}: ConfirmationQueueTableProps) {
  const { t } = useI18n();
  const router = useRouter();
  const online = useOnlineStatus();
  const { data, error, isLoading, mutate, pagination } = useConfirmationQueue({
    fallback,
  });
  const access = data?.fieldAccess ?? fallback.fieldAccess;
  const canOpenDetail = access.contact && access.financials;
  const queue = data?.queue ?? [];

  const [actingOrderId, setActingOrderId] = useState<string | null>(null);
  const [rejectOrderId, setRejectOrderId] = useState<string | null>(null);
  const [bulkRejectIds, setBulkRejectIds] = useState<string[] | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [focusedOrderId, setFocusedOrderId] = useState<string | null>(null);
  const [inspectedOrderId, setInspectedOrderId] = useState<string | null>(null);

  const focusedIndex =
    focusedOrderId !== null
      ? queue.findIndex((row) => row.id === focusedOrderId)
      : -1;
  const activeOrder =
    focusedIndex >= 0
      ? queue[focusedIndex] ?? null
      : queue.length > 0 && focusedOrderId !== null
        ? queue[0] ?? null
        : null;
  const activeRowId = activeOrder?.id ?? null;

  const shortcutContextRef = useRef({
    queue,
    activeOrder,
    online,
    bulkBusyWithRow: false,
    rejectOrderId,
    bulkRejectIds,
    canOpenDetail,
    locale,
    t,
    handleDecision: null as null | ((order: ConfirmationQueueItem, decision: QueueDecision) => Promise<void>),
  });

  // R3-b: bon de livraison printing for the courier run.
  const {
    print: printSlips,
    isPreparing: isPreparingSlips,
    printRoot: slipPrintRoot,
  } = useDeliverySlipPrinting();

  const handlePrintSlips = (orderIds: string[]) => {
    const targets = orderIds
      .map((id) => rowsById.get(id))
      .filter((row): row is ConfirmationQueueItem => row !== undefined);
    if (targets.length === 0) return;
    void printSlips(async () => {
      const { slips, failed } = await loadDeliverySlipsForOrders(
        targets.map((row) => ({
          id: row.id,
          customerName: row.customerName,
        })),
      );
      if (failed.length > 0) {
        toast.warning(
          t("orders.slip.partialLoad", {
            ok: String(slips.length),
            total: String(targets.length),
          }),
        );
      }
      return slips;
    });
  };

  const actionableRows = queue.filter(
    (row) => row.canUpdate && isQueueDecisionActionable(row),
  );
  const canSelectRows = actionableRows.length > 0;
  const rowsById = new Map(queue.map((row) => [row.id, row]));
  const bulkBusyWithRow = bulkBusy || actingOrderId !== null;

  useEffect(() => {
    shortcutContextRef.current = {
      queue,
      activeOrder,
      online,
      bulkBusyWithRow,
      rejectOrderId,
      bulkRejectIds,
      canOpenDetail,
      locale,
      t,
      handleDecision: (order, decision) => handleDecision(order, decision),
    };
  });

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const isEditableOrDialog =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          Boolean(target.isContentEditable) ||
          (typeof target.closest === "function" &&
            Boolean(
              target.closest('[role="dialog"]') ||
                target.closest('[role="alertdialog"]'),
            )));
      if (isEditableOrDialog) {
        return;
      }
      const ctx = shortcutContextRef.current;
      if (ctx.queue.length === 0 || ctx.bulkRejectIds !== null || ctx.rejectOrderId !== null) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key === "j" || event.key === "ArrowDown") {
        event.preventDefault();
        setFocusedOrderId((prev) => {
          const idx = prev ? ctx.queue.findIndex((row) => row.id === prev) : -1;
          const next = idx < 0 ? 0 : Math.min(ctx.queue.length - 1, idx + 1);
          return ctx.queue[next]?.id ?? null;
        });
        return;
      }
      if (key === "k" || event.key === "ArrowUp") {
        event.preventDefault();
        setFocusedOrderId((prev) => {
          const idx = prev ? ctx.queue.findIndex((row) => row.id === prev) : -1;
          const next = idx < 0 ? 0 : Math.max(0, idx - 1);
          return ctx.queue[next]?.id ?? null;
        });
        return;
      }

      const focused = ctx.activeOrder ?? ctx.queue[0] ?? null;
      if (!focused) return;

      if (key === "c") {
        if (!ctx.online || ctx.bulkBusyWithRow) return;
        if (!focused.canUpdate || !isQueueDecisionActionable(focused)) return;
        event.preventDefault();
        setFocusedOrderId(focused.id);
        void ctx.handleDecision?.(focused, "confirm");
        return;
      }
      if (key === "r") {
        if (!ctx.online || ctx.bulkBusyWithRow) return;
        if (!focused.canUpdate || !isQueueDecisionActionable(focused)) return;
        event.preventDefault();
        setFocusedOrderId(focused.id);
        setRejectOrderId(focused.id);
        return;
      }
      if (key === "w") {
        if (!focused.phone) return;
        const message = buildOrderWhatsAppMessage(ctx.locale, {
          name: focused.customerName ?? null,
          fallbackName: ctx.t("orders.customer"),
          orderNumber: focused.orderNumber,
          totalLabel:
            focused.totalPrice != null
              ? formatDZD(focused.totalPrice, ctx.locale)
              : null,
        });
        const href = buildWhatsAppLink(focused.phone, message);
        if (!href) return;
        event.preventDefault();
        setFocusedOrderId(focused.id);
        window.open(href, "_blank", "noopener,noreferrer");
        return;
      }
      if (key === "i") {
        event.preventDefault();
        setFocusedOrderId(focused.id);
        setInspectedOrderId(focused.id);
        return;
      }
      if (
        event.key === "Enter" &&
        ctx.activeOrder &&
        ctx.canOpenDetail &&
        target?.tagName !== "BUTTON" &&
        target?.tagName !== "A"
      ) {
        event.preventDefault();
        router.push(`/orders/${ctx.activeOrder.id}`);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router]);

  // A legacy order refused by the server (for example not enough stock) is shown in the seller's language, not as raw English.
  const translateLegacyError = (raw: string): string =>
    translateServerError(raw, t, t("orders.statusActions.updateFailed"));

  async function refreshAfterDecisions(): Promise<void> {
    await Promise.all([mutate(), mutatePrefix("/api/orders")]);
    router.refresh();
  }

  const decisionInFlightRef = useRef(false);

  async function handleDecision(
    order: ConfirmationQueueItem,
    decision: QueueDecision,
    reason?: string,
  ): Promise<void> {
    if (decisionInFlightRef.current) return;
    decisionInFlightRef.current = true;
    setActingOrderId(order.id);
    const removeRow = (
      current: ConfirmationQueueResponse | undefined,
    ): ConfirmationQueueResponse => {
      const base = current ?? fallback;
      return {
        ...base,
        queue: base.queue.filter((row) => row.id !== order.id),
        total: Math.max(0, base.total - 1),
      };
    };

    try {
      // Optimistic fast path: the row leaves the queue immediately and is
      // restored automatically if the governed/legacy command fails.
      await mutate(
        async (current: ConfirmationQueueResponse | undefined) => {
          const outcome = await dispatchQueueDecision(order, decision, {
            locale,
            reason,
            fallbackMessage: t("orders.statusActions.updateFailed"),
            blockedMessage: t("confirmationQueue.bulk.blockedReason"),
            legacyErrorTranslator: translateLegacyError,
          });
          if (!outcome.ok) {
            throw new Error(
              outcome.message ?? t("orders.statusActions.updateFailed"),
            );
          }
          return removeRow(current);
        },
        { optimisticData: removeRow, rollbackOnError: true },
      );
      toast.success(
        decision === "confirm"
          ? t("confirmationQueue.toast.confirmed", {
              number: order.orderNumber,
            })
          : t("confirmationQueue.toast.rejected", {
              number: order.orderNumber,
            }),
      );
      await refreshAfterDecisions();
    } catch (caught) {
      toast.error(
        caught instanceof Error && caught.message
          ? caught.message
          : t("orders.statusActions.updateFailed"),
      );
    } finally {
      decisionInFlightRef.current = false;
      setActingOrderId(null);
    }
  }

  async function runBulkDecision(
    targets: ConfirmationQueueItem[],
    decision: QueueDecision,
    reason?: string,
  ): Promise<void> {
    if (targets.length === 0 || decisionInFlightRef.current) return;
    decisionInFlightRef.current = true;
    setBulkBusy(true);
    try {
      // Governed orders are confirmed in bulk through their own governed
      // /decision command (per-order idempotency), legacy orders through the
      // status endpoint — one allSettled batch, honest partial results.
      const result = await runQueueDecisionBatch(targets, decision, {
        locale,
        reason,
        fallbackMessage: t("orders.statusActions.updateFailed"),
        blockedMessage: t("confirmationQueue.bulk.blockedReason"),
        legacyErrorTranslator: translateLegacyError,
      });
      if (result.failed.length === 0) {
        toast.success(
          t("orders.bulkSuccess", { count: result.succeeded.length }),
        );
      } else {
        toast.warning(
          `${t("orders.bulkPartial", {
            ok: String(result.succeeded.length),
            fail: String(result.failed.length),
          })} — ${summarizeBatchFailures(result.failed)}`,
        );
      }
      await refreshAfterDecisions();
    } finally {
      decisionInFlightRef.current = false;
      setBulkBusy(false);
    }
  }

  function handleBulkRejectSubmit(reason: string): void {
    const ids = bulkRejectIds ?? [];
    const targets = ids
      .map((id) => rowsById.get(id))
      .filter((row): row is ConfirmationQueueItem => row !== undefined);
    setBulkRejectIds(null);
    void runBulkDecision(targets, "reject", reason);
  }

  const bulkActions: BulkAction[] = [
    {
      label: t("orders.confirmSelected"),
      onClick: (ids) => {
        const targets = ids
          .map((id) => rowsById.get(id))
          .filter((row): row is ConfirmationQueueItem => row !== undefined);
        void runBulkDecision(targets, "confirm");
      },
      icon: CheckCircle2,
      disabled: bulkBusyWithRow || !online,
    },
    {
      label: t("confirmationQueue.bulk.rejectSelected"),
      onClick: (ids) => setBulkRejectIds(ids),
      variant: "destructive",
      icon: XCircle,
      disabled: bulkBusyWithRow || !online,
    },
    // R3-b: print one bon de livraison per selected order for the courier run.
    {
      label: t("orders.slip.printSelected"),
      onClick: (ids) => handlePrintSlips(ids),
      variant: "outline",
      icon: Printer,
      disabled: bulkBusyWithRow || isPreparingSlips || !online,
    },
  ];

  const columns: ColumnDef<ConfirmationQueueItem, unknown>[] = [
    ...(canSelectRows ? [selectColumn<ConfirmationQueueItem>()] : []),
    {
      accessorKey: "orderNumber",
      header: () => t("confirmationQueue.col.order"),
      cell: ({ row }) =>
        canOpenDetail ? (
          <Link
            href={`/orders/${row.original.id}`}
            className="rounded-control font-mono text-sm font-medium text-foreground/85 underline-offset-4 outline-none transition-colors hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            <TechnicalValue data-order-number>
              {row.original.orderNumber}
            </TechnicalValue>
          </Link>
        ) : (
          <TechnicalValue className="text-sm font-medium" data-order-number>
            {row.original.orderNumber}
          </TechnicalValue>
        ),
      meta: { mobile: { slot: "title" as const } },
      enableSorting: false,
    },
    ...(access.contact
      ? [
          {
            accessorKey: "customerName",
            header: () => t("confirmationQueue.col.customer"),
            cell: ({ row }: { row: { original: ConfirmationQueueItem } }) => (
              <div className="min-w-0 max-w-48">
                <span className="block truncate text-sm font-medium text-foreground">
                  {row.original.customerName ?? "—"}
                </span>
                {row.original.phone ? (
                  <a
                    href={`tel:${row.original.phone}`}
                    className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    data-no-row-click
                  >
                    <Phone className="size-3 shrink-0" aria-hidden="true" />
                    <TechnicalValue>{row.original.phone}</TechnicalValue>
                  </a>
                ) : null}
              </div>
            ),
            meta: { mobile: { slot: "subtitle" as const } },
            enableSorting: false,
          } satisfies ColumnDef<ConfirmationQueueItem, unknown>,
          {
            accessorKey: "wilaya",
            header: () => t("confirmationQueue.col.wilaya"),
            cell: ({ row }: { row: { original: ConfirmationQueueItem } }) => (
              <span className="whitespace-nowrap text-sm">{displayWilaya(row.original.wilaya, locale) || "—"}</span>
            ),
            meta: { mobile: { slot: "field" as const }, hideOn: "md" as const },
            enableSorting: false,
          } satisfies ColumnDef<ConfirmationQueueItem, unknown>,
        ]
      : []),
    ...(access.financials
      ? [
          {
            accessorKey: "totalPrice",
            header: () => t("confirmationQueue.col.total"),
            cell: ({ row }: { row: { original: ConfirmationQueueItem } }) => (
              <span className="font-medium tabular-nums" data-money>
                {row.original.totalPrice == null
                  ? "—"
                  : formatDZD(row.original.totalPrice, locale)}
              </span>
            ),
            meta: { mobile: { slot: "amount" as const }, align: "end" as const },
            enableSorting: false,
          } satisfies ColumnDef<ConfirmationQueueItem, unknown>,
        ]
      : []),
    {
      accessorKey: "ageMinutes",
      header: () => t("confirmationQueue.col.age"),
      cell: ({ row }) => {
        const stale = row.original.isStale;
        // 60-minute confirmation SLA: amber once the window has passed,
        // warning icon + emphasis once the 2-hour stale threshold is crossed.
        const late =
          !stale && row.original.ageMinutes >= CONFIRMATION_SLA_MINUTES;
        return (
          <span
            data-sla={stale ? "stale" : late ? "late" : "fresh"}
            title={late ? t("confirmationQueue.sla.overdue") : undefined}
            className={
              stale
                ? "inline-flex items-center gap-1 font-medium text-warning-ink"
                : late
                  ? "text-warning-ink decoration-warning/70 underline decoration-dotted underline-offset-4"
                  : "text-sm text-muted-foreground"
            }
          >
            {stale ? (
              <AlertTriangle className="size-3" aria-hidden="true" />
            ) : null}
            {formatOperationalAge(row.original.ageMinutes, locale)}
          </span>
        );
      },
      meta: { mobile: { slot: "time" as const } },
      enableSorting: false,
    },
    {
      id: "status",
      header: () => t("confirmationQueue.col.status"),
      cell: ({ row }) => (
        <div className="flex min-w-0 items-start gap-2">
          <div className="shrink-0">
            <OrderStatusBadge
              orderId={row.original.id}
              status="pending"
              size="sm"
              disabled
            />
          </div>
          {row.original.risk ? <QueueRiskFlag risk={row.original.risk} /> : null}
        </div>
      ),
      meta: { mobile: { slot: "status" as const } },
      enableSorting: false,
    },
    {
      id: "action",
      header: () => t("confirmationQueue.col.action"),
      cell: ({ row }) => {
        const order = row.original;
        const actionable =
          order.canUpdate && isQueueDecisionActionable(order);
        if (actionable) {
          return (
            <QueueRowActions
              order={order}
              busy={actingOrderId === order.id || bulkBusy || !online}
              rejectOpen={rejectOrderId === order.id}
              onRejectOpenChange={(open) =>
                setRejectOrderId(open ? order.id : null)
              }
              onConfirm={() => void handleDecision(order, "confirm")}
              onReject={(reason) => {
                setRejectOrderId(null);
                void handleDecision(order, "reject", reason);
              }}
              onInspect={() => {
                setFocusedOrderId(order.id);
                setInspectedOrderId(order.id);
              }}
            />
          );
        }
        // No inline mutation authority (read-only actor or imported order):
        // offer Quick Inspect alongside the review-first detail link.
        return (
          <div className="flex items-center justify-end gap-1">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className="size-8"
              disabled={actingOrderId === order.id || bulkBusy || !online}
              aria-label={t("inspector.quickInspect")}
              data-testid="queue-row-inspect"
              data-no-row-click
              onClick={(event) => {
                event.stopPropagation();
                setFocusedOrderId(order.id);
                setInspectedOrderId(order.id);
              }}
            >
              <PanelRightOpen className="size-4" aria-hidden="true" />
            </Button>
            {canOpenDetail ? (
              <Button size="sm" variant="outline" asChild>
                <Link href={`/orders/${row.original.id}`} data-no-row-click>
                  {t("orders.workspace.confirmation.review")}
                </Link>
              </Button>
            ) : null}
          </div>
        );
      },
      meta: { mobile: { slot: "actions" as const }, align: "end", width: "w-36" },
      enableSorting: false,
    },
  ];

  const inspectedIndex = inspectedOrderId
    ? queue.findIndex((row) => row.id === inspectedOrderId)
    : -1;
  const inspectedQueueOrder =
    inspectedIndex >= 0 ? (queue[inspectedIndex] ?? null) : null;
  const inspectedSummary: QuickInspectOrderSummary | null = inspectedQueueOrder
    ? {
        id: inspectedQueueOrder.id,
        orderNumber: inspectedQueueOrder.orderNumber,
        status: "pending",
        version: inspectedQueueOrder.version,
        customerName: inspectedQueueOrder.customerName,
        phone: inspectedQueueOrder.phone,
        wilaya: inspectedQueueOrder.wilaya,
        totalPrice: inspectedQueueOrder.totalPrice,
        mutationAuthority: inspectedQueueOrder.mutationAuthority,
        canUpdate: inspectedQueueOrder.canUpdate,
        queueRisk: inspectedQueueOrder.risk ?? null,
      }
    : null;
  const advanceAfterQueueDecision = (decidedId: string) => {
    const idx = queue.findIndex((row) => row.id === decidedId);
    const next = queue[idx + 1] ?? queue[idx - 1] ?? null;
    setInspectedOrderId(next ? next.id : null);
    if (next) setFocusedOrderId(next.id);
  };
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
    <div className="relative">
      <Dialog
        open={bulkRejectIds !== null}
        onOpenChange={(open) => {
          if (!open && !bulkBusy) setBulkRejectIds(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {t("confirmationQueue.bulk.rejectTitle", {
                count: bulkRejectIds?.length ?? 0,
              })}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {t("orders.workspace.decision.reasonLabel")}
            </DialogDescription>
          </DialogHeader>
          <RejectReasonForm
            title=""
            submitLabel={t("confirmationQueue.reject.submit")}
            busy={bulkBusy}
            legacyHint={
              (bulkRejectIds ?? []).some((id) => {
                const row = rowsById.get(id);
                return row?.mutationAuthority === "legacy_compatibility";
              })
                ? t("confirmationQueue.reject.legacyHint")
                : null
            }
            onClose={() => setBulkRejectIds(null)}
            onSubmit={handleBulkRejectSubmit}
          />
        </DialogContent>
      </Dialog>

      <OrderQuickInspector
        order={inspectedSummary}
        open={inspectedSummary !== null}
        onOpenChange={(open) => {
          if (!open) setInspectedOrderId(null);
        }}
        locale={locale}
        fieldAccess={{
          contact: access.contact,
          financials: access.financials,
          risk: true,
          update: Boolean(inspectedQueueOrder?.canUpdate),
        }}
        stepping={
          inspectedIndex >= 0
            ? {
                currentIndex: inspectedIndex,
                total: queue.length,
                onPrevious: () => {
                  const prev = queue[inspectedIndex - 1];
                  if (prev) {
                    setInspectedOrderId(prev.id);
                    setFocusedOrderId(prev.id);
                  }
                },
                onNext: () => {
                  const next = queue[inspectedIndex + 1];
                  if (next) {
                    setInspectedOrderId(next.id);
                    setFocusedOrderId(next.id);
                  }
                },
              }
            : undefined
        }
        busy={bulkBusyWithRow}
        onConfirm={
          inspectedQueueOrder && inspectedQueueOrder.canUpdate && isQueueDecisionActionable(inspectedQueueOrder)
            ? async () => {
                const current = inspectedQueueOrder;
                await handleDecision(current, "confirm");
                advanceAfterQueueDecision(current.id);
              }
            : undefined
        }
        onReject={
          inspectedQueueOrder && inspectedQueueOrder.canUpdate && isQueueDecisionActionable(inspectedQueueOrder)
            ? async (reason) => {
                const current = inspectedQueueOrder;
                await handleDecision(current, "reject", reason);
                advanceAfterQueueDecision(current.id);
              }
            : undefined
        }
        onPrintSlip={
          inspectedQueueOrder
            ? () => handlePrintSlips([inspectedQueueOrder.id])
            : undefined
        }
      />
      {slipPrintRoot}
      <div className="space-y-3">
      <ListStatusBanner offline={!online} error={error} rows={data?.queue} onRefresh={refetch} />
      {queue.length > 0 ? (
        <div
          data-testid="confirmation-queue-shortcuts"
          className="hidden flex-wrap items-center gap-x-4 gap-y-1 rounded-control border border-border/60 bg-surface-2/35 px-3 py-1.5 text-xs text-muted-foreground md:flex"
        >
          <span className="font-medium text-foreground/80">
            {t("confirmationQueue.shortcuts.label")}
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-foreground">J</kbd>
            <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-foreground">K</kbd>
            <span>{t("confirmationQueue.shortcuts.navigate")}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-foreground">C</kbd>
            <span>{t("confirmationQueue.shortcuts.confirm")}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-foreground">R</kbd>
            <span>{t("confirmationQueue.shortcuts.reject")}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-foreground">W</kbd>
            <span>{t("confirmationQueue.shortcuts.whatsapp")}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-foreground">I</kbd>
            <span>{t("confirmationQueue.shortcuts.inspect")}</span>
          </span>
          {canOpenDetail ? (
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-foreground">↵</kbd>
              <span>{t("confirmationQueue.shortcuts.open")}</span>
            </span>
          ) : null}
        </div>
      ) : null}
      <DataTable
        columns={columns}
        data={queue}
        isLoading={isLoading}
        pagination={pagination}
        getRowId={(row) => row.id}
        activeRowId={activeRowId}
        bulkActions={canSelectRows ? bulkActions : undefined}
        onRowClick={canOpenDetail ? (row) => router.push(`/orders/${row.id}`) : undefined}
        emptyState={
          <StateSurface
            icon={CheckCircle2}
            title={t("confirmationQueue.allCaughtUp")}
            description={
              <span className="block space-y-1">
                <span>{t("confirmationQueue.empty.slaMet")}</span>
                <span className="block text-xs text-muted-foreground">
                  {t("confirmationQueue.empty.autoRefresh")}
                </span>
              </span>
            }
            tone="success"
            size="inline"
            testId="queue-all-caught-up"
          />
        }
      />
      </div>
    </div>
  );
}
