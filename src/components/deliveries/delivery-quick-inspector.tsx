"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  ExternalLink,
  Hash,
  Loader2,
  MapPin,
  Phone,
  Printer,
  RefreshCw,
  Truck,
} from "lucide-react";
import { BRAND_ICONS, BrandLogo } from "@/components/brand/brand-icons";
import {
  EntityInspector,
  EntityLink,
  EntityPreview,
  EntityTimeline,
  type EntityInspectorStepping,
  type EntityTimelineItem,
} from "@/components/entities/entity-context";
import { TechnicalValue } from "@/components/i18n/technical-value";
import { useOfflineWrites } from "@/components/orders/offline-write-gate";
import { WorkbenchSummaryCurrencyValue } from "@/components/system/workbench-summary-ribbon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { DeliveryListItem } from "@/hooks/swr/use-deliveries";
import { useI18n } from "@/hooks/use-i18n";
import { openBatchA6PrintSheet } from "@/lib/delivery/print-batch-labels-client";
import type { Locale } from "@/lib/i18n";
import { deliveryProviderConfig, deliveryProviderLabel } from "@/lib/shared";
import {
  deliveryStatusBadgeVariant,
  deliveryStatusI18nKey,
} from "@/lib/shared/status-colors";
import { mutatePrefix } from "@/lib/swr/mutate";
import { toast } from "@/lib/toast";
import { formatDate } from "@/lib/utils";
import { displayWilaya } from "@/lib/wilaya-display";

const PROVIDER_TRACKING_URLS: Record<string, string> = {
  yalidine: "https://yalidine.app/suivi-colis",
  zrexpress: "https://zrexpress.com/ZREXPRESS_WEB/FR/",
  maystro: "https://maystro-delivery.com",
  ecotrack: "https://ecotrack.dz",
  procolis: "https://procolis.com",
  guepex: "https://guepex.com",
  noest: "https://noest-dz.com",
  kazitour: "https://kazitour.com",
};

const HAPPY_PATH_STATUSES = [
  "created",
  "pending",
  "picked_up",
  "in_transit",
  "at_hub",
  "out_for_delivery",
  "delivered",
] as const;

interface DeliveryQuickInspectorProps {
  delivery: DeliveryListItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: Locale;
  access: {
    contact: boolean;
    financials: boolean;
    manage: boolean;
  };
  stepping?: EntityInspectorStepping;
  onSynced?: () => void;
}

export function DeliveryQuickInspector({
  delivery,
  open,
  onOpenChange,
  locale,
  access,
  stepping,
  onSynced,
}: DeliveryQuickInspectorProps) {
  const { t } = useI18n();
  const router = useRouter();
  const { offline, reason } = useOfflineWrites();
  const [syncing, setSyncing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setCopiedTarget(null);
    }
    onOpenChange(nextOpen);
  }

  if (!delivery) {
    return (
      <EntityInspector open={false} onOpenChange={onOpenChange} title="">
        <div />
      </EntityInspector>
    );
  }

  const deliveryId = delivery.id;
  const canViewDetail = access.contact && access.financials;
  const providerConfig = deliveryProviderConfig[delivery.provider];
  const providerName =
    providerConfig?.label ?? deliveryProviderLabel(delivery.provider, t);
  const hasBrandLogo = delivery.provider in BRAND_ICONS;
  const copiedKey =
    open && copiedTarget?.startsWith(`${deliveryId}:`)
      ? (copiedTarget.slice(deliveryId.length + 1) as "tracking" | "phone")
      : null;
  const trackUrl = delivery.trackingNumber
    ? (PROVIDER_TRACKING_URLS[delivery.provider] ?? null)
    : null;

  const terminalFailure = ["returned", "refused", "failed"].includes(
    delivery.status,
  );
  const statusSteps: string[] = terminalFailure
    ? ["created", "picked_up", "in_transit", "out_for_delivery", delivery.status]
    : [...HAPPY_PATH_STATUSES];
  const currentIdx = statusSteps.indexOf(delivery.status);

  const timelineItems: EntityTimelineItem[] = statusSteps.map((step, index) => ({
    id: step,
    title: t(deliveryStatusI18nKey(step)),
    timestamp: index === 0 ? formatDate(delivery.createdAt, locale) : undefined,
    icon: index === currentIdx ? "truck" : "package",
    tone:
      index === currentIdx
        ? terminalFailure
          ? "danger"
          : delivery.status === "delivered"
            ? "success"
            : "warning"
        : index < currentIdx
          ? "success"
          : "neutral",
  }));

  async function handleCopy(value: string, kind: "tracking" | "phone") {
    try {
      await navigator.clipboard.writeText(value);
      const targetKey = `${deliveryId}:${kind}`;
      setCopiedTarget(targetKey);
      toast.success(
        kind === "tracking"
          ? t("inspector.trackingCopied")
          : t("inspector.phoneCopied"),
      );
      window.setTimeout(() => {
        setCopiedTarget((current) => (current === targetKey ? null : current));
      }, 1800);
    } catch {
      toast.error(t("common.error"));
    }
  }

  async function handleSync() {
    if (!delivery || !access.manage || !delivery.trackingNumber || offline || syncing) {
      return;
    }
    setSyncing(true);
    try {
      const response = await fetch("/api/delivery/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryId: delivery.id }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(payload?.error ?? t("deliveries.syncFailed"));
      }
      toast.success(t("deliveries.syncSuccess"));
      await mutatePrefix("/api/delivery");
      onSynced?.();
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : t("deliveries.syncFailed"),
      );
    } finally {
      setSyncing(false);
    }
  }

  async function handleReprintA6() {
    if (!delivery || offline || printing) return;
    setPrinting(true);
    try {
      const result = await openBatchA6PrintSheet([delivery.id]);
      if (!result.ok) {
        toast.error(result.error || t("inspector.reprintFailed"));
      }
    } finally {
      setPrinting(false);
    }
  }

  return (
    <EntityInspector
      open={open}
      onOpenChange={handleOpenChange}
      stepping={stepping}
      title={
        delivery.trackingNumber ? (
          <TechnicalValue className="font-mono text-base font-semibold">
            {delivery.trackingNumber}
          </TechnicalValue>
        ) : (
          <span className="text-base font-semibold">
            {delivery.order?.orderNumber ?? t("deliveries.noTracking")}
          </span>
        )
      }
      badge={
        <Badge variant={deliveryStatusBadgeVariant(delivery.status)}>
          {t(deliveryStatusI18nKey(delivery.status))}
        </Badge>
      }
      description={
        <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1">
            {hasBrandLogo ? (
              <BrandLogo id={delivery.provider} size="xs" className="size-4" />
            ) : (
              <Truck className="size-3.5" aria-hidden="true" />
            )}
            {providerName}
          </span>
          <span>{formatDate(delivery.createdAt, locale)}</span>
        </span>
      }
      fullHref={canViewDetail ? `/deliveries/${delivery.id}` : undefined}
      fullLabel={t("inspector.openFullPage")}
    >
      <div className="space-y-4">
        <div
          className="flex flex-wrap items-center gap-2"
          data-testid="delivery-inspector-actions"
        >
          {access.manage ? (
            <Button
              type="button"
              size="sm"
              disabled={syncing || !delivery.trackingNumber || offline}
              title={offline ? reason : t("deliveries.sync")}
              onClick={() => void handleSync()}
              data-testid="delivery-inspector-sync"
            >
              <RefreshCw
                className={`me-1.5 size-4 ${syncing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {t("deliveries.sync")}
            </Button>
          ) : null}

          {access.contact ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={printing || offline}
              title={offline ? reason : t("inspector.reprintA6")}
              onClick={() => void handleReprintA6()}
              data-testid="delivery-inspector-reprint-a6"
            >
              {printing ? (
                <Loader2 className="me-1.5 size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Printer className="me-1.5 size-4" aria-hidden="true" />
              )}
              {t("inspector.reprintA6")}
            </Button>
          ) : null}

          {delivery.trackingNumber ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => { if (delivery.trackingNumber) void handleCopy(delivery.trackingNumber, "tracking"); }}
              data-testid="delivery-inspector-copy-tracking"
            >
              {copiedKey === "tracking" ? (
                <Check className="me-1.5 size-4 text-success" aria-hidden="true" />
              ) : (
                <Copy className="me-1.5 size-4" aria-hidden="true" />
              )}
              {copiedKey === "tracking"
                ? t("common.copied")
                : t("inspector.copyTracking")}
            </Button>
          ) : null}

          {trackUrl ? (
            <Button type="button" size="sm" variant="ghost" asChild>
              <Link href={trackUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="me-1.5 size-3.5" aria-hidden="true" />
                {t("deliveries.track")}
              </Link>
            </Button>
          ) : null}
        </div>

        <EntityPreview
          title={t("inspector.parentOrder")}
          actions={
            delivery.order ? (
              canViewDetail ? (
                <EntityLink
                  href={`/orders/${delivery.order.id}`}
                  label={
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Hash className="size-3.5" aria-hidden="true" />
                      {delivery.order.orderNumber}
                    </span>
                  }
                />
              ) : (
                <TechnicalValue className="text-sm font-medium">
                  {delivery.order.orderNumber}
                </TechnicalValue>
              )
            ) : undefined
          }
        >
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {access.contact ? (
              <div>
                <dt className="text-xs text-muted-foreground">
                  {t("deliveries.table.customer")}
                </dt>
                <dd className="mt-1 font-medium">
                  <bdi dir="auto">
                    {delivery.order?.customer?.name ?? "—"}
                  </bdi>
                </dd>
              </div>
            ) : null}
            {access.contact ? (
              <div>
                <dt className="text-xs text-muted-foreground">
                  {t("customers.location")}
                </dt>
                <dd className="mt-1 inline-flex items-center gap-1 text-sm">
                  <MapPin className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>{displayWilaya(delivery.order?.wilaya, locale) || "—"}</span>
                </dd>
              </div>
            ) : null}
            {access.financials ? (
              <div>
                <dt className="text-xs text-muted-foreground">
                  {t("deliveries.table.cost")}
                </dt>
                <dd className="mt-1 font-medium tabular-nums">
                  {delivery.cost != null ? (
                    <WorkbenchSummaryCurrencyValue
                      amount={delivery.cost}
                      locale={locale}
                    />
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
            ) : null}
            <div>
              <dt className="text-xs text-muted-foreground">
                {t("deliveries.estimatedDelivery")}
              </dt>
              <dd className="mt-1 text-sm">
                {delivery.estimatedDelivery
                  ? formatDate(delivery.estimatedDelivery, locale)
                  : "—"}
              </dd>
            </div>
          </dl>

          {access.contact && delivery.order?.customer?.phone ? (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-control border border-border/70 bg-muted/30 px-3 py-2">
              <a
                href={`tel:${delivery.order.customer.phone}`}
                className="inline-flex items-center gap-1.5 text-sm font-medium hover:text-primary hover:underline"
              >
                <Phone className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <TechnicalValue>{delivery.order.customer.phone}</TechnicalValue>
              </a>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => {
                  const phone = delivery.order?.customer?.phone;
                  if (phone) void handleCopy(phone, "phone");
                }}
              >
                {copiedKey === "phone" ? (
                  <Check className="me-1 size-3.5 text-success" aria-hidden="true" />
                ) : (
                  <Copy className="me-1 size-3.5" aria-hidden="true" />
                )}
                {copiedKey === "phone" ? t("common.copied") : t("inspector.copyPhone")}
              </Button>
            </div>
          ) : null}
        </EntityPreview>

        <EntityPreview title={t("deliveries.timeline")}>
          <EntityTimeline items={timelineItems} />
        </EntityPreview>
      </div>
    </EntityInspector>
  );
}
