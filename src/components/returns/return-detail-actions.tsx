"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Check, CheckCircle2, Loader2, X } from "lucide-react";

import { useOfflineWrites } from "@/components/orders/offline-write-gate";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/hooks/use-i18n";
import { localizeServerMessage } from "@/lib/i18n/localize-server-message";
import { mutatePrefix } from "@/lib/swr/mutate";
import { toast } from "@/lib/toast";

interface ReturnDetailActionsProps {
  returnId: string;
  orderId: string;
  status: string;
  returnType: string;
  orderStatus: string;
  /** Optional callback invoked after a transition succeeds (e.g., inside Quick Inspector). */
  onUpdated?: () => void;
}

/**
 * Explicit Approve / Complete / Reject workflow actions for a return detail
 * page (UX-P2-01). Mirrors the state machine enforced by PATCH /api/returns/[id]:
 *   - requested → approved | rejected
 *   - approved  → completed | rejected
 *
 * When a non-exchange return is approved on a delivered order, completing it
 * requires running the governed refund flow on the order first (INV-023), so
 * we direct the seller straight to the order page instead of hitting a dead-end 409.
 */
export function ReturnDetailActions({
  returnId,
  orderId,
  status,
  returnType,
  orderStatus,
  onUpdated,
}: ReturnDetailActionsProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { offline, reason } = useOfflineWrites();
  const [pendingAction, setPendingAction] = useState<
    "approved" | "completed" | "rejected" | null
  >(null);

  if (status !== "requested" && status !== "approved") {
    return null;
  }

  const requiresRefundFirst =
    status === "approved" &&
    returnType !== "exchange" &&
    orderStatus === "delivered";

  const labels = {
    approve:
      locale === "ar" ? "موافقة" : locale === "fr" ? "Approuver" : "Approve",
    complete:
      locale === "ar"
        ? "إتمام المرتجع"
        : locale === "fr"
          ? "Finaliser le retour"
          : "Complete return",
    reject: locale === "ar" ? "رفض" : locale === "fr" ? "Rejeter" : "Reject",
    processRefundOnOrder:
      locale === "ar"
        ? "استرداد من الطلب أولاً"
        : locale === "fr"
          ? "Rembourser depuis la commande"
          : "Issue refund on order first",
    updated:
      locale === "ar"
        ? "تم تحديث حالة المرتجع"
        : locale === "fr"
          ? "Statut du retour mis à jour"
          : "Return status updated",
  };

  async function transition(nextStatus: "approved" | "completed" | "rejected") {
    if (offline || pendingAction) return;
    setPendingAction(nextStatus);
    try {
      const response = await fetch(`/api/returns/${returnId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(data?.error ?? t("common.error"));
      }
      toast.success(labels.updated);
      await Promise.all([
        mutatePrefix("/api/returns"),
        mutatePrefix("/api/orders"),
      ]);
      onUpdated?.();
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? localizeServerMessage(error.message)
          : t("common.error"),
      );
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="return-detail-actions">
      {status === "requested" ? (
        <Button
          size="sm"
          onClick={() => void transition("approved")}
          disabled={offline || pendingAction !== null}
          title={offline ? reason : undefined}
        >
          {pendingAction === "approved" ? (
            <Loader2 className="me-1.5 size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Check className="me-1.5 size-4" aria-hidden="true" />
          )}
          {labels.approve}
        </Button>
      ) : requiresRefundFirst ? (
        <Button size="sm" variant="default" asChild>
          <Link href={`/orders/${orderId}`}>
            {labels.processRefundOnOrder}
            <ArrowUpRight className="ms-1.5 size-4 rtl:-scale-x-100" aria-hidden="true" />
          </Link>
        </Button>
      ) : (
        <Button
          size="sm"
          onClick={() => void transition("completed")}
          disabled={offline || pendingAction !== null}
          title={offline ? reason : undefined}
        >
          {pendingAction === "completed" ? (
            <Loader2 className="me-1.5 size-4 animate-spin" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="me-1.5 size-4" aria-hidden="true" />
          )}
          {labels.complete}
        </Button>
      )}

      <Button
        size="sm"
        variant="outline"
        className="border-destructive/30 text-destructive hover:bg-destructive-soft hover:text-destructive-ink"
        onClick={() => void transition("rejected")}
        disabled={offline || pendingAction !== null}
        title={offline ? reason : undefined}
      >
        {pendingAction === "rejected" ? (
          <Loader2 className="me-1.5 size-4 animate-spin" aria-hidden="true" />
        ) : (
          <X className="me-1.5 size-4" aria-hidden="true" />
        )}
        {labels.reject}
      </Button>
    </div>
  );
}
