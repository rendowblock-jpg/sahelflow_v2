"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  CircleDollarSign,
  Loader2,
  PackageCheck,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  XCircle,
} from "lucide-react";
import useSWR from "swr";

import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/hooks/use-i18n";
import { ReasonCodeField } from "@/components/orders/reason-code-field";
import { mutatePrefix } from "@/lib/swr/mutate";
import { formatDZD } from "@/lib/utils";
import {
  RETURN_COPY,
  type CatalogProduct,
  type CustomerReturnPosition,
  type ExchangeDraftLine,
  type ReturnAction,
  type ReturnDisposition,
} from "@/components/orders/canonical-customer-return-ui";
import { localizeServerMessage } from "@/lib/i18n/localize-server-message";
import { orderStateLabel } from "@/lib/orders/order-state-label";

type TransitionAction = Exclude<ReturnAction, "request">;
type RefundMethod = "cash" | "bank" | "credit" | "courier_deduction";
type DialogState =
  | { kind: "request" }
  | { kind: "transition"; action: TransitionAction }
  | { kind: "refund" }
  | { kind: "reverse"; refundId: string }
  | null;

const TRANSITION_ICON = {
  approve: CheckCircle2,
  reject: XCircle,
  cancel: XCircle,
  mark_in_transit: RotateCcw,
  receive: PackageCheck,
  inspect: PackageCheck,
  complete: CheckCircle2,
} as const;

async function fetchPosition(url: string): Promise<CustomerReturnPosition> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("return-position-failed");
  const body = (await response.json()) as { position: CustomerReturnPosition };
  return body.position;
}

async function fetchProducts(url: string): Promise<CatalogProduct[]> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("catalog-load-failed");
  const body = (await response.json()) as { products: CatalogProduct[] };
  return body.products;
}

function positiveInteger(value: string): number | null {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function nonNegativeInteger(value: string): number | null {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function newExchangeLine(): ExchangeDraftLine {
  return {
    key: crypto.randomUUID(),
    productId: "",
    productVariantId: "",
    quantity: "1",
  };
}

export function CanonicalCustomerReturnActions({
  orderId,
}: {
  orderId: string;
}) {
  const { locale, t } = useI18n();
  const copy = RETURN_COPY[locale];
  const router = useRouter();
  const {
    data: position,
    error: positionError,
    isLoading,
    mutate,
  } = useSWR<CustomerReturnPosition>(
    `/api/orders/${orderId}/customer-return`,
    fetchPosition,
    { revalidateOnFocus: true, keepPreviousData: true },
  );

  const [dialog, setDialog] = useState<DialogState>(null);
  const [reasonCode, setReasonCode] = useState("");
  const [caseType, setCaseType] = useState<"return" | "exchange">("return");
  const [returnQuantities, setReturnQuantities] = useState<Record<string, string>>(
    {},
  );
  const [exchangeLines, setExchangeLines] = useState<ExchangeDraftLine[]>([]);
  const [exchangeDeliveryCost, setExchangeDeliveryCost] = useState("0");
  const [dispositions, setDispositions] = useState<
    Record<string, ReturnDisposition | "">
  >({});
  const [refundAmount, setRefundAmount] = useState("");
  const [refundMethod, setRefundMethod] = useState<RefundMethod>("cash");
  const [refundReference, setRefundReference] = useState("");
  const [includeDeliveryCost, setIncludeDeliveryCost] = useState(false);
  const [reversalAmount, setReversalAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const currentCase = position?.returnCase ?? null;
  const selectedRefund =
    dialog?.kind === "reverse"
      ? position?.refunds.find((refund) => refund.refundId === dialog.refundId)
      : undefined;
  const { data: catalog = [], error: catalogError } = useSWR<CatalogProduct[]>(
    dialog?.kind === "request" && caseType === "exchange"
      ? "/api/products?activeOnly=true&limit=100"
      : null,
    fetchProducts,
    { revalidateOnFocus: false },
  );

  const itemRefundMaximum = currentCase
    ? Math.max(0, currentCase.itemValue - currentCase.effectiveRefundAmount)
    : 0;
  const refundMaximum = currentCase
    ? includeDeliveryCost
      ? currentCase.remainingItemRefundableAmount
      : itemRefundMaximum
    : 0;
  const inspectionComplete = useMemo(
    () =>
      currentCase?.requestedItems.every(
        (item) => Boolean(dispositions[item.orderItemId]),
      ) ?? false,
    [currentCase, dispositions],
  );

  function storageKey(scope: string): string {
    return `sf-customer-return:${orderId}:${position?.orderVersion ?? "unknown"}:${scope}`;
  }

  function commandKey(scope: string): string {
    const key = storageKey(scope);
    const prior = window.localStorage.getItem(key);
    if (prior && prior.length >= 8) return prior;
    const created = crypto.randomUUID();
    window.localStorage.setItem(key, created);
    return created;
  }

  function resetFeedback(): void {
    setNotice(null);
    setError(null);
  }

  function openRequest(): void {
    if (!position) return;
    setReturnQuantities(
      Object.fromEntries(position.orderItems.map((item) => [item.orderItemId, "0"])),
    );
    setCaseType("return");
    setExchangeLines([]);
    setExchangeDeliveryCost("0");
    setReasonCode("");
    resetFeedback();
    setDialog({ kind: "request" });
  }

  function openTransition(action: TransitionAction): void {
    setReasonCode("");
    if (action === "inspect" && currentCase) {
      setDispositions(
        Object.fromEntries(
          currentCase.requestedItems.map((item) => [item.orderItemId, ""]),
        ),
      );
    }
    resetFeedback();
    setDialog({ kind: "transition", action });
  }

  function openRefund(): void {
    setRefundAmount(String(itemRefundMaximum));
    setRefundMethod("cash");
    setRefundReference("");
    setIncludeDeliveryCost(false);
    setReasonCode("");
    resetFeedback();
    setDialog({ kind: "refund" });
  }

  function openReversal(refundId: string, maximum: number): void {
    setReversalAmount(String(maximum));
    setReasonCode("");
    resetFeedback();
    setDialog({ kind: "reverse", refundId });
  }

  async function postCommand(
    url: string,
    payload: Readonly<Record<string, unknown>>,
    scope: string,
  ): Promise<boolean> {
    const idempotencyKey = commandKey(scope);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          idempotencyKey,
          correlationId: `customer-return-ui:${idempotencyKey}`,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message =
          body.code === "CONFLICT"
            ? copy.conflict
            : body.code === "VALIDATION_ERROR"
              ? copy.invalid
              : copy.failed;
        throw new Error(message);
      }
      window.localStorage.removeItem(storageKey(scope));
      setDialog(null);
      setNotice(body.command?.replayed ? copy.replayed : copy.committed);
      await mutate();
      await mutatePrefix("/api/orders");
      await mutatePrefix("/api/returns");
      router.refresh();
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? localizeServerMessage(caught.message) : copy.failed);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submitRequest(): Promise<void> {
    if (!position || !reasonCode.trim()) {
      setError(copy.invalid);
      return;
    }

    const items = position.orderItems.flatMap((item) => {
      const quantity = positiveInteger(returnQuantities[item.orderItemId] ?? "0");
      return quantity && quantity <= item.quantity
        ? [{ orderItemId: item.orderItemId, quantity }]
        : [];
    });
    if (items.length === 0) {
      setError(copy.invalid);
      return;
    }

    const exchangeDelivery = nonNegativeInteger(exchangeDeliveryCost);
    if (exchangeDelivery === null) {
      setError(copy.invalid);
      return;
    }

    let exchangeItems:
      | Array<{
          productId: string;
          productVariantId: string | null;
          quantity: number;
        }>
      | undefined;
    if (caseType === "exchange") {
      exchangeItems = [];
      for (const line of exchangeLines) {
        const product = catalog.find((entry) => entry.id === line.productId);
        const quantity = positiveInteger(line.quantity);
        const activeVariants =
          product?.productVariants.filter((variant) => variant.isActive) ?? [];
        const selectedVariant = line.productVariantId
          ? activeVariants.find((variant) => variant.id === line.productVariantId)
          : undefined;
        if (
          !product ||
          !quantity ||
          (activeVariants.length > 0 && !selectedVariant) ||
          (activeVariants.length === 0 && line.productVariantId)
        ) {
          setError(copy.invalid);
          return;
        }
        exchangeItems.push({
          productId: product.id,
          productVariantId: selectedVariant?.id ?? null,
          quantity,
        });
      }
      if (exchangeItems.length === 0) {
        setError(copy.invalid);
        return;
      }
    }

    await postCommand(
      `/api/orders/${orderId}/customer-return`,
      {
        expectedVersion: position.orderVersion,
        caseType,
        reasonCode: reasonCode.trim(),
        items,
        exchangeItems,
        exchangeDeliveryCost: caseType === "exchange" ? exchangeDelivery : 0,
        occurredAt: new Date().toISOString(),
      },
      `request:${caseType}`,
    );
  }

  async function submitTransition(action: TransitionAction): Promise<void> {
    if (!position || !currentCase || !reasonCode.trim()) {
      setError(copy.invalid);
      return;
    }
    if (action === "inspect" && !inspectionComplete) {
      setError(copy.invalid);
      return;
    }
    await postCommand(
      `/api/orders/${orderId}/customer-return/${currentCase.id}/transition`,
      {
        action,
        expectedVersion: position.orderVersion,
        reasonCode: reasonCode.trim(),
        occurredAt: new Date().toISOString(),
        items:
          action === "inspect"
            ? currentCase.requestedItems.map((item) => ({
                orderItemId: item.orderItemId,
                quantity: item.requestedQuantity,
                disposition: dispositions[item.orderItemId],
              }))
            : undefined,
      },
      `transition:${currentCase.id}:${action}`,
    );
  }

  async function submitRefund(): Promise<void> {
    if (!position || !currentCase || !reasonCode.trim()) {
      setError(copy.invalid);
      return;
    }
    const amount = positiveInteger(refundAmount);
    if (
      !amount ||
      amount > refundMaximum ||
      (["bank", "courier_deduction"].includes(refundMethod) &&
        !refundReference.trim())
    ) {
      setError(copy.invalid);
      return;
    }
    await postCommand(
      `/api/orders/${orderId}/refunds`,
      {
        returnId: currentCase.id,
        expectedVersion: position.orderVersion,
        amount,
        method: refundMethod,
        reasonCode: reasonCode.trim(),
        reference: refundReference.trim() || undefined,
        includeDeliveryCost,
        occurredAt: new Date().toISOString(),
      },
      `refund:${currentCase.id}:${refundMethod}:${amount}`,
    );
  }

  async function submitReversal(): Promise<void> {
    if (!position || !selectedRefund || !reasonCode.trim()) {
      setError(copy.invalid);
      return;
    }
    const amount = positiveInteger(reversalAmount);
    if (!amount || amount > selectedRefund.effectiveAmount) {
      setError(copy.invalid);
      return;
    }
    await postCommand(
      `/api/orders/${orderId}/refunds/${selectedRefund.refundId}/reverse`,
      {
        expectedVersion: position.orderVersion,
        amount,
        reasonCode: reasonCode.trim(),
        occurredAt: new Date().toISOString(),
      },
      `reverse:${selectedRefund.refundId}:${amount}`,
    );
  }

  async function commitDialog(): Promise<void> {
    if (!dialog) return;
    if (dialog.kind === "request") return submitRequest();
    if (dialog.kind === "transition") return submitTransition(dialog.action);
    if (dialog.kind === "refund") return submitRefund();
    return submitReversal();
  }

  if (isLoading && !position) {
    return <p className="text-sm text-muted-foreground">{copy.loading}</p>;
  }
  if (positionError || !position) {
    return (
      <p className="text-sm text-destructive" role="alert">
        {copy.loadFailed}
      </p>
    );
  }

  const canRefund =
    currentCase !== null &&
    ["inspected", "completed"].includes(currentCase.currentState) &&
    currentCase.remainingItemRefundableAmount > 0;
  const dialogTitle =
    dialog?.kind === "request"
      ? copy.request
      : dialog?.kind === "transition"
        ? copy[dialog.action]
        : dialog?.kind === "refund"
          ? copy.refund
          : dialog?.kind === "reverse"
            ? copy.reverse
            : copy.heading;

  return (
    <div className="space-y-5 border-t pt-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium">{copy.heading}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {copy.authority}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {position.availableActions.map((action) => {
            if (action === "request") {
              return (
                <Button key={action} size="sm" variant="outline" onClick={openRequest}>
                  <RotateCcw className="me-1.5 h-4 w-4" />
                  {copy.request}
                </Button>
              );
            }
            const Icon = TRANSITION_ICON[action];
            return (
              <Button
                key={action}
                size="sm"
                variant={["reject", "cancel"].includes(action) ? "destructive" : "outline"}
                onClick={() => openTransition(action)}
              >
                <Icon className="me-1.5 h-4 w-4" />
                {copy[action]}
              </Button>
            );
          })}
          {canRefund ? (
            <Button size="sm" variant="outline" onClick={openRefund}>
              <CircleDollarSign className="me-1.5 h-4 w-4" />
              {copy.refund}
            </Button>
          ) : null}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-muted-foreground">{copy.state}</dt>
          <dd className="font-medium" dir="auto">{orderStateLabel(position.returnState ?? "none", t)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{copy.refundState}</dt>
          <dd className="font-medium" dir="auto">{orderStateLabel(position.refundState ?? "none", t)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{copy.refunded}</dt>
          <dd className="font-medium tabular-nums">{formatDZD(position.effectiveRefundAmount, locale)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{copy.refundable}</dt>
          <dd className="font-medium tabular-nums">{formatDZD(position.remainingOrderRefundableAmount, locale)}</dd>
        </div>
      </dl>

      {currentCase ? (
        <div className="space-y-3 rounded-surface border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge>{currentCase.caseType === "exchange" ? copy.exchange : copy.return}</Badge>
              <span className="text-sm font-medium" dir="auto">{orderStateLabel(currentCase.currentState, t)}</span>
            </div>
            {currentCase.replacementOrderId ? (
              <Button asChild size="sm" variant="ghost">
                <Link href={`/orders/${currentCase.replacementOrderId}`}>
                  {copy.openReplacement}
                  <ArrowRight className="ms-1.5 h-4 w-4 rtl:rotate-180" />
                </Link>
              </Button>
            ) : null}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">{copy.requestedItems}</p>
            {currentCase.requestedItems.map((item) => (
              <div key={item.orderItemId} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate" dir="auto">
                  {item.productName}{item.variantName ? ` · ${item.variantName}` : ""}
                </span>
                <span className="shrink-0 tabular-nums">
                  {item.requestedQuantity}/{item.purchasedQuantity} · {formatDZD(item.unitPrice, locale)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="space-y-2">
        <p className="text-sm font-medium">{copy.refunds}</p>
        {position.refunds.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noRefunds}</p>
        ) : (
          position.refunds.map((refund) => (
            <div key={refund.refundId} className="flex flex-wrap items-center justify-between gap-3 rounded-surface border p-3 text-sm">
              <div>
                <p className="font-medium tabular-nums">{copy.issued}: {formatDZD(refund.amount, locale)}</p>
                <p className="text-xs text-muted-foreground">
                  {copy.reversed}: {formatDZD(refund.reversedAmount, locale)} · {copy.effective}: {formatDZD(refund.effectiveAmount, locale)}
                </p>
              </div>
              {refund.canReverse ? (
                <Button size="sm" variant="outline" onClick={() => openReversal(refund.refundId, refund.effectiveAmount)}>
                  <Undo2 className="me-1.5 h-4 w-4" />
                  {copy.reverse}
                </Button>
              ) : null}
            </div>
          ))
        )}
      </div>

      {position.availableActions.length === 0 && !canRefund && !currentCase ? (
        <p className="text-sm text-muted-foreground">{copy.noAction}</p>
      ) : null}
      {notice ? <p className="text-sm text-success" role="status">{notice}</p> : null}
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}

      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => !open && !busy && setDialog(null)}
      >
        <DialogContent className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
          <DialogHeader className="shrink-0 border-b border-border/70 px-6 py-4">
            <DialogTitle>{dialogTitle}</DialogTitle>
            <DialogDescription>{copy.authority}</DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4 px-6 py-5">
            <ReasonCodeField
              id="customer-return-reason"
              context="return"
              locale={locale}
              value={reasonCode}
              onChange={setReasonCode}
            />

            {dialog?.kind === "request" ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="customer-return-type">{copy.caseType}</Label>
                  <Select
                    value={caseType}
                    onValueChange={(value) => {
                      const next = value as "return" | "exchange";
                      setCaseType(next);
                      setExchangeLines(next === "exchange" ? [newExchangeLine()] : []);
                    }}
                  >
                    <SelectTrigger id="customer-return-type" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="return">{copy.returnCase}</SelectItem>
                      <SelectItem value="exchange">{copy.exchangeCase}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  {position.orderItems.map((item) => (
                    <div key={item.orderItemId} className="grid gap-2 rounded-surface border p-3 sm:grid-cols-[1fr_140px] sm:items-end">
                      <div>
                        <p className="text-sm font-medium" dir="auto">
                          {item.productName}{item.variantName ? ` · ${item.variantName}` : ""}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {copy.purchased}: {item.quantity} · {copy.unitPrice}: {formatDZD(item.unitPrice, locale)}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`return-quantity-${item.orderItemId}`} className="text-xs">{copy.quantity}</Label>
                        <Input
                          id={`return-quantity-${item.orderItemId}`}
                          type="number"
                          min={0}
                          max={item.quantity}
                          step={1}
                          value={returnQuantities[item.orderItemId] ?? "0"}
                          onChange={(event) =>
                            setReturnQuantities((current) => ({
                              ...current,
                              [item.orderItemId]: event.target.value,
                            }))
                          }
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {caseType === "exchange" ? (
                  <div className="space-y-3 border-t pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">{copy.exchangeItems}</p>
                      <Button type="button" size="sm" variant="outline" onClick={() => setExchangeLines((current) => [...current, newExchangeLine()])}>
                        <Plus className="me-1.5 h-4 w-4" />
                        {copy.addReplacement}
                      </Button>
                    </div>
                    {catalogError ? <p className="text-sm text-destructive">{copy.loadFailed}</p> : null}
                    {exchangeLines.map((line) => {
                      const product = catalog.find((entry) => entry.id === line.productId);
                      const variants = product?.productVariants.filter((variant) => variant.isActive) ?? [];
                      return (
                        <div key={line.key} className="grid gap-2 rounded-surface border p-3 sm:grid-cols-2">
                          <Select
                            value={line.productId || "__none__"}
                            onValueChange={(value) =>
                              setExchangeLines((current) =>
                                current.map((entry) =>
                                  entry.key === line.key
                                    ? { ...entry, productId: value === "__none__" ? "" : value, productVariantId: "" }
                                    : entry,
                                ),
                              )
                            }
                          >
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder={copy.chooseProduct} />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">{copy.chooseProduct}</SelectItem>
                              {catalog.map((entry) => (
                                <SelectItem key={entry.id} value={entry.id}>
                                  {entry.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Select
                            value={line.productVariantId || "__none__"}
                            onValueChange={(value) =>
                              setExchangeLines((current) =>
                                current.map((entry) =>
                                  entry.key === line.key
                                    ? { ...entry, productVariantId: value === "__none__" ? "" : value }
                                    : entry,
                                ),
                              )
                            }
                            disabled={!product || variants.length === 0}
                          >
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder={variants.length > 0 ? copy.chooseVariant : copy.noVariant} />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">
                                {variants.length > 0 ? copy.chooseVariant : copy.noVariant}
                              </SelectItem>
                              {variants.map((variant) => (
                                <SelectItem key={variant.id} value={variant.id}>
                                  {variant.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Input
                            type="number"
                            min={1}
                            step={1}
                            value={line.quantity}
                            onChange={(event) =>
                              setExchangeLines((current) =>
                                current.map((entry) =>
                                  entry.key === line.key
                                    ? { ...entry, quantity: event.target.value }
                                    : entry,
                                ),
                              )
                            }
                          />
                          <div className="flex justify-end">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={exchangeLines.length === 1}
                              onClick={() => setExchangeLines((current) => current.filter((entry) => entry.key !== line.key))}
                            >
                              <Trash2 className="me-1.5 h-4 w-4" />
                              {copy.remove}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                    <div className="space-y-1.5">
                      <Label htmlFor="exchange-delivery-cost">{copy.exchangeDelivery}</Label>
                      <Input
                        id="exchange-delivery-cost"
                        type="number"
                        min={0}
                        step={1}
                        value={exchangeDeliveryCost}
                        onChange={(event) => setExchangeDeliveryCost(event.target.value)}
                      />
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}

            {dialog?.kind === "transition" && dialog.action === "inspect" && currentCase ? (
              <div className="space-y-2">
                {currentCase.requestedItems.map((item) => (
                  <div key={item.orderItemId} className="grid gap-2 rounded-surface border p-3 sm:grid-cols-[1fr_180px] sm:items-center">
                    <span className="text-sm" dir="auto">
                      {item.productName}{item.variantName ? ` · ${item.variantName}` : ""} · {item.requestedQuantity}
                    </span>
                    <Select
                      value={dispositions[item.orderItemId] || "__none__"}
                      onValueChange={(value) =>
                        setDispositions((current) => ({
                          ...current,
                          [item.orderItemId]: (value === "__none__" ? "" : value) as ReturnDisposition | "",
                        }))
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder={copy.chooseDisposition} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">{copy.chooseDisposition}</SelectItem>
                        {(["available", "damaged", "quarantine", "lost"] as const).map((value) => (
                          <SelectItem key={value} value={value}>
                            {copy[value]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            ) : null}

            {dialog?.kind === "refund" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="refund-method">{copy.method}</Label>
                  <Select
                    value={refundMethod}
                    onValueChange={(value) => setRefundMethod(value as RefundMethod)}
                  >
                    <SelectTrigger id="refund-method" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(["cash", "bank", "credit", "courier_deduction"] as const).map((value) => (
                        <SelectItem key={value} value={value}>
                          {copy[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="refund-amount">{copy.amount}</Label>
                  <Input id="refund-amount" type="number" min={1} max={refundMaximum} step={1} value={refundAmount} onChange={(event) => setRefundAmount(event.target.value)} />
                  <p className="text-xs text-muted-foreground">{copy.maximum}: {formatDZD(refundMaximum, locale)}</p>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="refund-reference">{copy.reference}</Label>
                  <Input id="refund-reference" value={refundReference} onChange={(event) => setRefundReference(event.target.value)} placeholder={copy.referencePlaceholder} dir="auto" />
                </div>
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <Checkbox checked={includeDeliveryCost} onCheckedChange={(checked) => setIncludeDeliveryCost(checked === true)} />
                  {copy.includeDelivery}
                </label>
              </div>
            ) : null}

            {dialog?.kind === "reverse" && selectedRefund ? (
              <div className="space-y-1.5">
                <Label htmlFor="refund-reversal-amount">{copy.amount}</Label>
                <Input id="refund-reversal-amount" type="number" min={1} max={selectedRefund.effectiveAmount} step={1} value={reversalAmount} onChange={(event) => setReversalAmount(event.target.value)} />
                <p className="text-xs text-muted-foreground">{copy.maximum}: {formatDZD(selectedRefund.effectiveAmount, locale)}</p>
              </div>
            ) : null}
          </DialogBody>

          <DialogFooter className="shrink-0 border-t border-border/70 bg-card px-6 py-4">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setDialog(null)}>
              {copy.cancelDialog}
            </Button>
            <Button
              type="button"
              disabled={busy}
              onClick={() => void commitDialog()}
            >
              {busy ? <Loader2 className="me-1.5 h-4 w-4 animate-spin" /> : null}
              {copy.commit}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
