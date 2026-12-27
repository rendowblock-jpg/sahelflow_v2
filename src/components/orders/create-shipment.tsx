"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Truck,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Printer,
  Home,
  Building2,
  Sparkles,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { mutatePrefix } from "@/lib/swr/mutate";
import { useI18n } from "@/hooks/use-i18n";
import { getBrandIcon } from "@/components/brand/brand-icons";
import { useDeliveryFeeQuote } from "@/components/deliveries/use-delivery-fee-quote";
import { CourierTestingChip, CourierTestingHint } from "@/components/deliveries/courier-testing-note";
import { deliveryProviderConfig, deliveryProviderLabel } from "@/lib/shared";
// Registry-driven provider list (R3-d): DELIVERY_PROVIDERS is the canonical
// union that keys the server-side adapter REGISTRY.
import { DELIVERY_PROVIDERS, type StopDeskCenter } from "@/lib/integrations/delivery/types";
import { openBatchA6PrintSheet } from "@/lib/delivery/print-batch-labels-client";
import { formatDZD } from "@/lib/utils";
import { localizeServerMessage } from "@/lib/i18n/localize-server-message";
import { deliveryStatusI18nKey } from "@/lib/shared/status-colors";

interface RecommendedCarrier {
  provider: string;
  displayName: string;
  cost: number | null;
  deliveryRatePct: number | null;
  recommended: boolean;
}

interface CreateShipmentProps {
  orderId: string;
  orderStatus: string;
  wilaya?: string;
  commune?: string;
  codAmount?: number;
  /** Existing delivery (if any) so we can show tracking + sync. */
  delivery?: {
    id: string;
    provider: string;
    trackingNumber: string | null;
    labelUrl: string | null;
    cost: number | null;
    status: string;
  } | null;
}

export function CreateShipment({
  orderId,
  orderStatus,
  wilaya,
  commune,
  codAmount,
  delivery,
}: CreateShipmentProps) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const isAr = locale === "ar";
  const isFr = locale === "fr";
  const ui = (ar: string, fr: string, en: string) => (isAr ? ar : isFr ? fr : en);

  const [provider, setProvider] = useState<string>(DELIVERY_PROVIDERS[0]);
  const [deliveryType, setDeliveryType] = useState<"home" | "stopdesk">("home");
  const [stopDeskId, setStopDeskId] = useState<string>("");
  const [centers, setCenters] = useState<StopDeskCenter[]>([]);
  const [loadingCenters, setLoadingCenters] = useState(false);
  const [bestCarrier, setBestCarrier] = useState<RecommendedCarrier | null>(null);
  const [creating, setCreating] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [printingA6, setPrintingA6] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const canCreate = orderStatus === "confirmed" && !delivery?.trackingNumber;

  // Per-wilaya fee preview (d4 fix #8): the estimate is fetched only while the
  // courier select is visible.
  const feeQuote = useDeliveryFeeQuote({
    orderId,
    provider,
    enabled: canCreate,
  });

  // Smart Carrier Comparator: silently surfaces the #1 configured courier for
  // this wilaya + delivery mode (cost + local SQLite delivery success rate %).
  useEffect(() => {
    if (!canCreate || !wilaya) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/delivery/compare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            wilaya,
            commune: commune || undefined,
            weight: 1,
            codAmount: codAmount ?? 0,
            deliveryType,
          }),
        });
        if (!res.ok || cancelled) return;
        const body = (await res.json()) as { options?: RecommendedCarrier[] };
        const configuredOptions = (body.options ?? []).filter((o) => o.recommended || o.cost !== null || o.deliveryRatePct !== null);
        const top = configuredOptions.find((o) => o.recommended) ?? null;
        if (!cancelled) {
          setBestCarrier(configuredOptions.length >= 2 ? top : null);
        }
      } catch {
        // Non-blocking intelligence hint
      }
    }, 50);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [canCreate, wilaya, commune, codAmount, deliveryType]);

  // Live Stop-Desk centers lookup when Stop-Desk mode is active.
  useEffect(() => {
    if (!canCreate || deliveryType !== "stopdesk" || !wilaya) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoadingCenters(true);
      try {
        const params = new URLSearchParams({ provider, wilaya });
        const res = await fetch(`/api/delivery/centers?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;
        const body = (await res.json()) as { centers?: StopDeskCenter[] };
        if (!cancelled) {
          const next = body.centers ?? [];
          setCenters(next);
          setStopDeskId((prev) =>
            next.some((c) => String(c.id) === prev)
              ? prev
              : next[0]
                ? String(next[0].id)
                : "",
          );
        }
      } catch {
        if (!cancelled) setCenters([]);
      } finally {
        if (!cancelled) setLoadingCenters(false);
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [canCreate, deliveryType, provider, wilaya]);

  const createInFlightRef = useRef(false);
  const syncInFlightRef = useRef(false);

  async function handleCreate() {
    if (createInFlightRef.current) return;
    createInFlightRef.current = true;
    setCreating(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/delivery/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          provider,
          deliveryType,
          ...(deliveryType === "stopdesk" && stopDeskId ? { stopDeskId } : {}),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; delivery?: { trackingNumber: string }; labelUrl?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? t("orders.shipment.createFailed"));
      }
      setResult(t("orders.shipment.createdResult", { tracking: data.delivery?.trackingNumber ?? "" }));
      router.refresh();
      void mutatePrefix("/api/orders");
      void mutatePrefix("/api/deliveries");
    } catch (err) {
      setError(err instanceof Error ? localizeServerMessage(err.message) : t("orders.shipment.errorFallback"));
    } finally {
      createInFlightRef.current = false;
      setCreating(false);
    }
  }

  async function handleSync() {
    if (!delivery || syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    setSyncing(true);
    setError(null);
    try {
      const res = await fetch("/api/delivery/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryId: delivery.id }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; status?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? t("orders.shipment.syncFailed"));
      }
      setResult(t("orders.shipment.updatedResult", { status: data.status ?? "" }));
      router.refresh();
      void mutatePrefix("/api/orders");
      void mutatePrefix("/api/deliveries");
    } catch (err) {
      setError(err instanceof Error ? localizeServerMessage(err.message) : t("orders.shipment.errorFallback"));
    } finally {
      syncInFlightRef.current = false;
      setSyncing(false);
    }
  }

  async function handlePrintA6() {
    if (!delivery) return;
    setPrintingA6(true);
    setError(null);
    try {
      const out = await openBatchA6PrintSheet([delivery.id]);
      if (!out.ok) setError(out.error);
    } finally {
      setPrintingA6(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Truck className="h-4 w-4" />
          {t("orders.shipment.title")}
        </CardTitle>
        <CardDescription>
          {delivery?.trackingNumber
            ? t("orders.shipment.descTracking")
            : t("orders.shipment.descCreate")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Create shipment */}
        {!delivery?.trackingNumber && (
          <>
            {canCreate ? (
              <div className="space-y-3">
                {/* Clean 2-option Delivery Mode toggle */}
                <div className="space-y-1.5">
                  <Label>{ui("نوع التوصيل", "Mode de livraison", "Delivery mode")}</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={deliveryType === "home" ? "default" : "outline"}
                      onClick={() => {
                        setDeliveryType("home");
                        setCenters([]);
                        setStopDeskId("");
                      }}
                      className="justify-center gap-1.5"
                    >
                      <Home className="size-3.5" aria-hidden="true" />
                      {ui("للمنزل", "Domicile", "Home")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={deliveryType === "stopdesk" ? "default" : "outline"}
                      onClick={() => setDeliveryType("stopdesk")}
                      className="justify-center gap-1.5"
                    >
                      <Building2 className="size-3.5" aria-hidden="true" />
                      {ui("مكتب التوصيل (Stop-Desk)", "Stop-Desk", "Stop-Desk")}
                    </Button>
                  </div>
                </div>

                {/* Smart Carrier Comparator recommendation pill (only shown when 2+ carriers are comparable) */}
                {bestCarrier ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-primary/25 bg-primary/5 px-3 py-2 text-xs">
                    <span className="flex items-center gap-1.5 font-medium text-foreground">
                      <Sparkles className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                      {ui(
                        `الأنسب لهذه الولاية: ${bestCarrier.displayName}`,
                        `Meilleur choix ici : ${bestCarrier.displayName}`,
                        `Best for this wilaya: ${bestCarrier.displayName}`,
                      )}
                      {bestCarrier.cost !== null ? ` · ${formatDZD(bestCarrier.cost, locale)}` : ""}
                      {bestCarrier.deliveryRatePct !== null
                        ? ` · ${bestCarrier.deliveryRatePct}% ${ui("تسليم", "livrés", "delivered")}`
                        : ""}
                    </span>
                    {provider !== bestCarrier.provider ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-xs"
                        onClick={() => setProvider(bestCarrier.provider)}
                      >
                        {ui("اختيار", "Choisir", "Select")}
                      </Button>
                    ) : null}
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Label htmlFor="provider">{t("orders.shipment.carrier")}</Label>
                    <CourierTestingChip provider={provider} />
                  </div>
                  <Select value={provider} onValueChange={setProvider}>
                    <SelectTrigger id="provider">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DELIVERY_PROVIDERS.map((registryProvider) => {
                        const BrandIcon = getBrandIcon(registryProvider);
                        return (
                          <SelectItem key={registryProvider} value={registryProvider}>
                            <span className="inline-flex items-center gap-1.5">
                              {BrandIcon ? (
                                <BrandIcon
                                  className="size-4 text-muted-foreground"
                                  aria-hidden="true"
                                />
                              ) : null}
                              {deliveryProviderConfig[registryProvider]?.label ??
                                registryProvider}
                            </span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  <CourierTestingHint provider={provider} />
                  <p className="text-xs text-muted-foreground">
                    {t("orders.shipment.configureCredentialsHint")}
                  </p>
                  {feeQuote.fee !== null && feeQuote.wilaya ? (
                    <p
                      className="text-xs text-muted-foreground"
                      data-delivery-fee-estimate
                    >
                      {t("deliveries.fee.estimate", {
                        wilaya: feeQuote.wilaya,
                        fee: formatDZD(feeQuote.fee, locale),
                      })}
                    </p>
                  ) : null}
                </div>

                {/* Live Stop-Desk center selector (when courier provides centers) */}
                {deliveryType === "stopdesk" && (loadingCenters || centers.length > 0) ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="stop-desk-center">
                      {ui("اختر مكتب الاستلام (Stop-Desk)", "Choisir le bureau Stop-Desk", "Select Stop-Desk center")}
                    </Label>
                    {loadingCenters ? (
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                        {ui("جاري جلب المكاتب المتاحة...", "Chargement des bureaux...", "Loading pickup centers...")}
                      </p>
                    ) : (
                      <Select value={stopDeskId} onValueChange={setStopDeskId}>
                        <SelectTrigger id="stop-desk-center">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {centers.map((center) => (
                            <SelectItem key={center.id} value={String(center.id)}>
                              {center.name}
                              {center.commune ? ` — ${center.commune}` : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                ) : null}

                <Button onClick={handleCreate} disabled={creating}>
                  {creating ? (
                    <>
                      <Loader2 className="h-4 w-4 me-1.5 animate-spin" />
                      {t("orders.shipment.creating")}
                    </>
                  ) : (
                    <>
                      <Truck className="h-4 w-4 me-1.5" />
                      {t("orders.shipment.create")}
                    </>
                  )}
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {orderStatus === "draft"
                  ? t("orders.shipment.mustConfirmFirst")
                  : orderStatus === "shipped" || orderStatus === "delivered"
                    ? delivery
                      ? t("orders.shipment.alreadyCreated")
                      : t("orders.shipment.noneAttached")
                    : t("orders.shipment.notShippable")}
              </p>
            )}
          </>
        )}

        {/* Sync tracking + thermal A6 label */}
        {delivery?.trackingNumber && (
          <div className="space-y-3">
            <div className="rounded-surface border p-3 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("orders.shipment.carrier")}</span>
                <span className="inline-flex flex-wrap items-center justify-end gap-2 font-medium">
                  {deliveryProviderLabel(delivery.provider, t)}
                  <CourierTestingChip provider={delivery.provider} />
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("orders.shipment.tracking")}</span>
                <span className="font-mono text-xs">{delivery.trackingNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("common.status")}</span>
                <span>{t(deliveryStatusI18nKey(delivery.status))}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={handleSync} disabled={syncing}>
                {syncing ? (
                  <>
                    <Loader2 className="h-3 w-3 me-1.5 animate-spin" />
                    {t("orders.shipment.syncing")}
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-3 w-3 me-1.5" />
                    {t("orders.shipment.syncTracking")}
                  </>
                )}
              </Button>
              <Button variant="outline" size="sm" onClick={() => void handlePrintA6()} disabled={printingA6}>
                {printingA6 ? (
                  <Loader2 className="h-3 w-3 me-1.5 animate-spin" />
                ) : (
                  <Printer className="h-3 w-3 me-1.5" />
                )}
                {ui("طباعة A6", "Étiquette A6", "Print A6")}
              </Button>
              {delivery?.labelUrl && (
                <Button variant="outline" size="sm" asChild>
                  <a href={delivery.labelUrl} target="_blank" rel="noopener noreferrer">
                    <Printer className="h-3 w-3 me-1.5" />
                    {t("orders.shipment.printLabel")}
                  </a>
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Feedback */}
        {error && (
          <div className="flex items-start gap-2 rounded-control bg-destructive-soft p-3 text-sm text-destructive-ink">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {result && (
          <div className="flex items-start gap-2 rounded-control bg-emerald-50 dark:bg-emerald-950/30 p-3 text-sm text-success">
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{result}</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
