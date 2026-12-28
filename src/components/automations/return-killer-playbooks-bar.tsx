"use client";

import { useState } from "react";
import Link from "next/link";
import { Building2, PhoneMissed, ShoppingCart, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import type { ReturnKillerPlaybook, ReturnKillerPlaybookId } from "@/lib/automations/return-killers";
import type { Locale } from "@/lib/i18n";
import { toast } from "@/lib/toast";

interface ReturnKillerPlaybooksBarProps {
  initialPlaybooks: ReturnKillerPlaybook[];
  relanceCount: number;
  canManage: boolean;
  locale: Locale;
}

/**
 * 1-click Algerian COD Return-Killer Playbooks directly at the top of
 * `/automations` — lets any seller activate high-impact COD recovery flows in
 * one switch without touching an IF/THEN workflow builder.
 */
export function ReturnKillerPlaybooksBar({
  initialPlaybooks,
  relanceCount,
  canManage,
  locale,
}: ReturnKillerPlaybooksBarProps) {
  const isAr = locale === "ar";
  const isFr = locale === "fr";
  const ui = (ar: string, fr: string, en: string) => (isAr ? ar : isFr ? fr : en);

  const [playbooks, setPlaybooks] = useState(initialPlaybooks);
  const [busyId, setBusyId] = useState<ReturnKillerPlaybookId | null>(null);

  async function togglePlaybook(id: ReturnKillerPlaybookId, enabled: boolean) {
    if (!canManage || busyId) return;
    setBusyId(id);
    setPlaybooks((prev) =>
      prev.map((item) => (item.id === id ? { ...item, enabled } : item)),
    );
    try {
      const res = await fetch("/api/automations/return-killers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, enabled }),
      });
      if (!res.ok) throw new Error();
      const body = (await res.json()) as { playbooks?: ReturnKillerPlaybook[] };
      if (body.playbooks) setPlaybooks(body.playbooks);
      toast.success(
        enabled
          ? ui("تم تفعيل الأتمتة بنجاح", "Automatisation activée", "Playbook enabled")
          : ui("تم إيقاف الأتمتة مؤقتاً", "Automatisation mise en pause", "Playbook paused"),
      );
    } catch {
      setPlaybooks((prev) =>
        prev.map((item) => (item.id === id ? { ...item, enabled: !enabled } : item)),
      );
      toast.error(
        ui("تعذر تحديث حالة الأتمتة", "Impossible de mettre à jour", "Could not update playbook"),
      );
    } finally {
      setBusyId(null);
    }
  }

  const iconFor = (id: ReturnKillerPlaybookId) => {
    switch (id) {
      case "abandoned_cart_recovery":
        return ShoppingCart;
      case "stopdesk_48h_reminder":
        return Building2;
      case "failed_attempt_relance":
        return PhoneMissed;
    }
  };

  return (
    <section className="space-y-3" aria-label={ui("قواعد جاهزة بنقرة واحدة للدفع عند الاستلام", "Automatisations COD en 1 clic", "1-Click COD Playbooks")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-foreground">
            {ui("قواعد تقليل المرتجعات (تفعيل بنقرة واحدة)", "Playbooks anti-retour COD (1 clic)", "1-Click Return-Killer Playbooks")}
          </h2>
        </div>
        {relanceCount > 0 ? (
          <Link
            href="/orders/confirmation-queue"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink hover:underline"
          >
            <Badge variant="warning" className="text-xs">
              {ui(
                `${relanceCount} طرود تحتاج متابعة الآن`,
                `${relanceCount} colis à relancer`,
                `${relanceCount} parcels to follow up`,
              )}
            </Badge>
          </Link>
        ) : null}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {playbooks.map((playbook) => {
          const Icon = iconFor(playbook.id);
          const title = isAr ? playbook.titleAr : isFr ? playbook.titleFr : playbook.titleEn;
          const desc = isAr
            ? playbook.descriptionAr
            : isFr
              ? playbook.descriptionFr
              : playbook.descriptionEn;
          return (
            <div
              key={playbook.id}
              className="flex flex-col justify-between gap-3 rounded-surface border bg-card p-4 transition-colors hover:border-primary/30"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-control bg-primary/10 text-primary-ink">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold leading-snug text-foreground">{title}</p>
                    <p className="text-xs leading-5 text-muted-foreground">{desc}</p>
                  </div>
                </div>
                <Switch
                  checked={playbook.enabled}
                  disabled={!canManage || busyId === playbook.id}
                  onCheckedChange={(next) => void togglePlaybook(playbook.id, next)}
                  aria-label={title}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
