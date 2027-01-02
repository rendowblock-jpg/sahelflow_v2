"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ban, ExternalLink, Eye, MoreVertical, PanelRightOpen, RefreshCw } from "lucide-react";

import { useOfflineWrites } from "@/components/orders/offline-write-gate";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/hooks/use-i18n";
import { mutatePrefix } from "@/lib/swr/mutate";
import { toast } from "@/lib/toast";

interface DeliveryRowActionsProps {
  deliveryId: string;
  provider: string;
  trackingNumber: string | null;
  canManage?: boolean;
  canViewDetail?: boolean;
  /** Wave 2 Phase 2D: open the 480px Delivery Quick-Inspector Drawer. */
  onInspect?: () => void;
}

const PROVIDER_TRACKING_URLS: Record<string, string> = {
  yalidine: "https://suivi.yalidine.app/",
  maystro: "https://www.maystro-delivery.com/",
  noest: "https://noest-dz.com/",
  zrexpress: "https://zrexpress.com/",
};
const PROVIDER_DASHBOARD_URLS: Record<string, string> = {
  zrexpress: "https://zrexpress.com/ZREXPRESS_WEB/FR/",
};

function getTrackingUrl(provider: string): string | null {
  return PROVIDER_TRACKING_URLS[provider] ?? null;
}

export function DeliveryRowActions({
  deliveryId,
  provider,
  trackingNumber,
  canManage = false,
  canViewDetail = false,
  onInspect,
}: DeliveryRowActionsProps) {
  const { t } = useI18n();
  const router = useRouter();
  const [syncing, setSyncing] = useState(false);
  const { offline, reason } = useOfflineWrites();

  async function handleSync() {
    if (!canManage || offline) return;
    setSyncing(true);
    try {
      const response = await fetch("/api/delivery/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryId }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(data?.error ?? `Request failed (${response.status})`);
      }
      toast.success(t("deliveries.syncSuccess"));
      await mutatePrefix("/api/delivery");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("deliveries.syncFailed"));
    } finally {
      setSyncing(false);
    }
  }

  const dashboardUrl = PROVIDER_DASHBOARD_URLS[provider];
  function handleCancel() {
    if (!canManage || !dashboardUrl || offline) return;
    toast.warning(t("deliveries.cancelTitle"), {
      description: t("deliveries.cancelZrExpressMessage"),
      duration: 20_000,
      action: {
        label: t("deliveries.cancelOpenDashboard"),
        onClick: () => window.open(dashboardUrl, "_blank", "noopener,noreferrer"),
      },
    });
  }

  const trackUrl = trackingNumber ? getTrackingUrl(provider) : null;
  const hasSecondaryActions = Boolean(
    onInspect || trackUrl || (canManage && dashboardUrl) || (canManage && canViewDetail),
  );

  // Unified row-actions geometry matching Orders/Customers/Products:
  // one primary size-8 icon button + one size-8 MoreVertical (⋮) overflow menu.
  return (
    <div
      className="flex items-center justify-end gap-1"
      onClick={(event) => event.stopPropagation()}
    >
      {onInspect ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          data-no-row-click
          data-testid="deliveries-row-inspect"
          onClick={onInspect}
          title={t("inspector.quickInspect")}
          aria-label={t("inspector.quickInspect")}
        >
          <PanelRightOpen className="size-4" aria-hidden="true" />
        </Button>
      ) : null}
      {canManage ? (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={handleSync}
          disabled={syncing || !trackingNumber || offline}
          title={offline ? reason : t("deliveries.sync")}
          aria-label={t("deliveries.sync")}
        >
          <RefreshCw className={`size-4 ${syncing ? "animate-spin" : ""}`} aria-hidden="true" />
        </Button>
      ) : canViewDetail ? (
        <Button variant="ghost" size="icon-sm" asChild title={t("common.view")}>
          <Link href={`/deliveries/${deliveryId}`} aria-label={t("common.view")}>
            <Eye className="size-4" aria-hidden="true" />
          </Link>
        </Button>
      ) : null}

      {hasSecondaryActions ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("common.actions")}
              title={t("common.actions")}
            >
              <MoreVertical className="size-4" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onInspect ? (
              <DropdownMenuItem onClick={onInspect}>
                <PanelRightOpen className="me-2 size-4" aria-hidden="true" />
                {t("inspector.quickInspect")}
              </DropdownMenuItem>
            ) : null}
            {canViewDetail ? (
              <DropdownMenuItem asChild>
                <Link href={`/deliveries/${deliveryId}`}>
                  <Eye className="me-2 size-4" aria-hidden="true" />
                  {t("common.view")}
                </Link>
              </DropdownMenuItem>
            ) : null}
            {trackUrl ? (
              <DropdownMenuItem asChild>
                <Link href={trackUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="me-2 size-4" aria-hidden="true" />
                  {t("deliveries.track")}
                </Link>
              </DropdownMenuItem>
            ) : null}
            {canManage && dashboardUrl ? (
              <>
                {canViewDetail || trackUrl ? <DropdownMenuSeparator /> : null}
                <DropdownMenuItem
                  onClick={handleCancel}
                  disabled={offline}
                  title={offline ? reason : undefined}
                  className="text-destructive focus:text-destructive"
                >
                  <Ban className="me-2 size-4" aria-hidden="true" />
                  {t("deliveries.cancel")}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}
