"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Megaphone, Plus, Save, X } from "lucide-react";

import { InfoHint } from "@/components/shared/info-hint";
import { Badge } from "@/components/ui/badge";
import { BdiValue } from "@/components/ui/bdi-value";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/hooks/use-i18n";
import type { Locale } from "@/lib/i18n";
import { formatDZD } from "@/lib/utils";

interface RoasSummary {
  periodDays: number;
  totalOrders: number;
  confirmedOrders: number;
  deliveredOrders: number;
  returnedOrders: number;
  confirmationRatePct: number;
  deliveryRatePct: number;
  deliveredRevenueDzd: number;
  adSpendDzd: number;
  trueNetProfitDzd: number;
  costPerOrderDzd: number;
  costPerDeliveredOrderDzd: number;
  trueRoas: number;
  netMarginPct: number;
}

const PLATFORMS = ["meta", "tiktok", "snapchat", "google", "other"] as const;
type AdPlatform = (typeof PLATFORMS)[number];

export function CodRoasCard({
  locale: initialLocale,
  canUpdate,
}: {
  locale: Locale;
  canUpdate: boolean;
}) {
  const router = useRouter();
  const { locale: activeLocale } = useI18n();
  const locale = activeLocale ?? initialLocale;
  const isAr = locale === "ar";
  const isFr = locale === "fr";
  const ui = (ar: string, fr: string, en: string) => (isAr ? ar : isFr ? fr : en);

  const [summary, setSummary] = useState<RoasSummary | null>(null);
  const [adding, setAdding] = useState(false);
  const [platform, setPlatform] = useState<AdPlatform>("meta");
  const [amount, setAmount] = useState("");
  const [campaign, setCampaign] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/analytics/roas?days=30", { cache: "no-store" });
      if (!res.ok) {
        setErrorMsg("load_failed");
        return;
      }
      setSummary((await res.json()) as RoasSummary);
      setErrorMsg(null);
    } catch {
      setErrorMsg("load_failed");
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(id);
  }, [refresh]);

  async function logSpend() {
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0 || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/analytics/roas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          amountDzd: Math.round(num),
          ...(campaign.trim() ? { campaignName: campaign.trim() } : {}),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(body.error || "save_failed");
        return;
      }
      setAdding(false);
      setAmount("");
      setCampaign("");
      await refresh();
      router.refresh();
    } catch {
      setErrorMsg("save_failed");
    } finally {
      setSaving(false);
    }
  }

  if (!summary) return null;

  const platformLabel = (p: AdPlatform) => {
    switch (p) {
      case "meta":
        return ui("ميتا (فيسبوك/إنستغرام)", "Meta (FB/IG)", "Meta (FB/IG)");
      case "tiktok":
        return ui("تيك توك", "TikTok", "TikTok");
      case "snapchat":
        return ui("سناب شات", "Snapchat", "Snapchat");
      case "google":
        return ui("جوجل", "Google", "Google");
      case "other":
        return ui("أخرى", "Autre", "Other");
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <Megaphone className="size-4 text-primary" aria-hidden="true" />
            {ui("أداء الإعلانات والربح الصافي (آخر 30 يوماً)", "Rentabilité pubs & coût par livré (30 jours)", "Ad Spend & True COD Profit (30 days)")}
          </CardTitle>
          <CardDescription>
            {ui(
              "يحسب تكلفة كل طلبية مُسلّمة فعلياً (CPDO) وصافي ربحك بعد الإعلانات والتوصيل والروتور.",
              "Calcule le coût réel par commande livrée (CPDO) et votre bénéfice net après pubs et retours.",
              "Tracks true Cost Per Delivered Order (CPDO) and real net profit after ads, shipping, and returns.",
            )}
          </CardDescription>
        </div>
        {canUpdate ? (
          <Button
            type="button"
            size="sm"
            variant={adding ? "outline" : "default"}
            onClick={() => setAdding((prev) => !prev)}
            className="gap-1.5"
          >
            {adding ? <X className="size-3.5" aria-hidden="true" /> : <Plus className="size-3.5" aria-hidden="true" />}
            {adding
              ? ui("إغلاق", "Fermer", "Close")
              : ui("تسجيل مصروف إعلاني", "Ajouter dépense pub", "Log Ad Spend")}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {errorMsg ? (
          <div role="alert" className="flex items-center justify-between gap-2 rounded-control bg-destructive-soft px-3 py-2 text-xs text-destructive-ink">
            <span>
              {errorMsg === "load_failed"
                ? ui("تعذّر تحميل بيانات الإعلانات.", "Impossible de charger les données pubs.", "Could not load ad spend metrics.")
                : errorMsg === "save_failed"
                  ? ui("تعذّر حفظ المصروف الإعلاني.", "Impossible d'enregistrer la dépense pub.", "Could not save ad spend.")
                  : errorMsg}
            </span>
            <Button type="button" size="sm" variant="outline" onClick={() => void refresh()}>
              {ui("إعادة المحاولة", "Réessayer", "Retry")}
            </Button>
          </div>
        ) : null}
        {adding ? (
          <div className="grid gap-3 rounded-surface border border-border/80 bg-muted/25 p-3.5 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-3">
              <Label>{ui("منصة الإعلان", "Plateforme", "Ad platform")}</Label>
              <div className="flex flex-wrap gap-1.5">
                {PLATFORMS.map((p) => (
                  <Button
                    key={p}
                    type="button"
                    size="sm"
                    aria-pressed={platform === p}
                    variant={platform === p ? "default" : "outline"}
                    onClick={() => setPlatform(p)}
                    className="h-7 text-xs"
                  >
                    {platformLabel(p)}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="roas-ad-amount">{ui("المبلغ بالدينار (دج)", "Montant (DA)", "Amount (DZD)")}</Label>
              <Input
                id="roas-ad-amount"
                type="number"
                min={1}
                dir="ltr"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="5000"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="roas-ad-campaign">{ui("اسم الحملة (اختياري)", "Nom de campagne (optionnel)", "Campaign name (optional)")}</Label>
              <div className="flex gap-2">
                <Input
                  id="roas-ad-campaign"
                  type="text"
                  value={campaign}
                  onChange={(e) => setCampaign(e.target.value)}
                  placeholder={ui("مثال: حملة الساعات الشتوية", "Ex : Campagne hiver", "e.g., Winter launch")}
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={saving || !amount || Number(amount) <= 0}
                  onClick={() => void logSpend()}
                >
                  {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                  {ui("حفظ", "Enregistrer", "Save")}
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-surface border border-border/70 p-3">
            <p className="text-xs text-muted-foreground">
              {ui("إجمالي الإعلانات", "Dépenses pubs", "Ad Spend")}
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {formatDZD(summary.adSpendDzd, locale)}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              {ui(
                `تكلفة الطلب: ${formatDZD(summary.costPerOrderDzd, locale)}`,
                `Coût/commande : ${formatDZD(summary.costPerOrderDzd, locale)}`,
                `Cost/order: ${formatDZD(summary.costPerOrderDzd, locale)}`,
              )}
            </p>
          </div>

          <div className="rounded-surface border border-border/70 p-3">
            <p className="text-xs text-muted-foreground">
              {ui("تكلفة الطلب المُسلّم (CPDO)", "Coût par livré (CPDO)", "Cost / Delivered (CPDO)")}
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {formatDZD(summary.costPerDeliveredOrderDzd, locale)}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              {ui(
                `نسبة التسليم: ${summary.deliveryRatePct}% (${summary.deliveredOrders} مُسلّم)`,
                `Livraison : ${summary.deliveryRatePct}% (${summary.deliveredOrders} livrés)`,
                `Delivery rate: ${summary.deliveryRatePct}% (${summary.deliveredOrders} delivered)`,
              )}
            </p>
          </div>

          <div className="rounded-surface border border-border/70 p-3">
            <p className="text-xs text-muted-foreground">
              {ui("عائد الإعلانات الحقيقي (True ROAS)", "ROAS réel (sur livré)", "True Delivered ROAS")}
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {summary.adSpendDzd > 0 ? <BdiValue>{`${summary.trueRoas}×`}</BdiValue> : "—"}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              {ui(
                `نسبة التأكيد: ${summary.confirmationRatePct}%`,
                `Confirmation : ${summary.confirmationRatePct}%`,
                `Confirmation: ${summary.confirmationRatePct}%`,
              )}
            </p>
          </div>

          <div className="rounded-surface border border-border/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <p className="text-xs text-muted-foreground">
                  {ui("الربح الصافي بعد الإعلانات", "Bénéfice net après pubs", "True Net Profit")}
                </p>
                <InfoHint
                  size="sm"
                  content={ui(
                    "الربح الصافي بعد الإعلانات = صافي الربح التشغيلي (من البطاقة أعلاه) − إجمالي الإنفاق الإعلاني المسجّل خلال آخر 30 يومًا.",
                    "Bénéfice net après pubs = bénéfice net opérationnel (carte ci-dessus) − dépenses publicitaires enregistrées sur 30 jours.",
                    "Post-ad net profit = operating net profit (card above) − logged ad spend over the last 30 days.",
                  )}
                />
              </div>
              <Badge variant={summary.trueNetProfitDzd >= 0 ? "success" : "destructive"} className="text-xs tabular-nums">
                <BdiValue>{`${summary.netMarginPct}%`}</BdiValue>
              </Badge>
            </div>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              <BdiValue>{formatDZD(summary.trueNetProfitDzd, locale).replace(/[\u200E\u200F\u061C]/g, "")}</BdiValue>
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              {ui(
                `مداخيل مُسلّمة: ${formatDZD(summary.deliveredRevenueDzd, locale)}`,
                `CA livré : ${formatDZD(summary.deliveredRevenueDzd, locale)}`,
                `Delivered rev: ${formatDZD(summary.deliveredRevenueDzd, locale)}`,
              )}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
