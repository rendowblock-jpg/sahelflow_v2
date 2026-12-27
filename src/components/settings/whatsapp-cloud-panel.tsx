"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Cloud,
  Loader2,
  Save,
  ShieldCheck,
  Smartphone,
  Trash2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/hooks/use-i18n";

interface CloudStatusBody {
  mode: "baileys" | "cloud_api";
  configured: boolean;
  credentials: Record<string, boolean>;
  monthlyUsage: {
    used: number;
    freeLimit: number;
    remainingFree: number;
    overFreeQuota: boolean;
  };
  antiBan: {
    config: { enabled: boolean; minDelayMs: number; maxDelayMs: number; dailyLimit: number };
    risk: { level: "low" | "medium" | "high"; sentToday: number; dailyLimit: number; remainingToday: number };
  };
}

export function WhatsAppCloudPanel({ canManage }: { canManage: boolean }) {
  const { locale } = useI18n();
  const isAr = locale === "ar";
  const isFr = locale === "fr";
  const ui = (ar: string, fr: string, en: string) => (isAr ? ar : isFr ? fr : en);

  const [data, setData] = useState<CloudStatusBody | null>(null);
  const [selectedTab, setSelectedTab] = useState<"baileys" | "cloud_api">("baileys");
  const [editing, setEditing] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [accessToken, setAccessToken] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [wabaId, setWabaId] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [dailyLimit, setDailyLimit] = useState("120");
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/integrations/whatsapp-cloud", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as CloudStatusBody;
      setData(body);
      setSelectedTab(body.mode);
      setDailyLimit(String(body.antiBan.config.dailyLimit));
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(id);
  }, [refresh]);

  async function switchMode(mode: "baileys" | "cloud_api") {
    setSelectedTab(mode);
    if (mode === "cloud_api" && !data?.configured) {
      setEditing(true);
      return;
    }
    setBusy("mode");
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/whatsapp-cloud", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !body.ok) {
        setFeedback({
          ok: false,
          text:
            body.error ||
            ui("احفظ مفاتيح واتساب الرسمي أولاً", "Enregistrez d'abord vos clés Cloud API", "Save Official API keys first"),
        });
      } else {
        setFeedback({
          ok: true,
          text: ui("تم تحديث طريقة ربط واتساب", "Mode WhatsApp mis à jour", "WhatsApp connection mode updated"),
        });
        await refresh();
      }
    } finally {
      setBusy(null);
    }
  }

  async function saveCloudCreds() {
    setBusy("save");
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/whatsapp-cloud", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
          ...(phoneNumberId.trim() ? { phoneNumberId: phoneNumberId.trim() } : {}),
          ...(wabaId.trim() ? { wabaId: wabaId.trim() } : {}),
          ...(appSecret.trim() ? { appSecret: appSecret.trim() } : {}),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; message?: string };
      if (!res.ok || !body.ok) {
        setFeedback({
          ok: false,
          text: body.error || body.message || ui("تعذر حفظ المفاتيح", "Échec de l'enregistrement", "Failed to save"),
        });
      } else {
        setEditing(false);
        setAccessToken("");
        setAppSecret("");
        setFeedback({
          ok: true,
          text: ui("تم حفظ مفاتيح واتساب الرسمي بأمان", "Clés WhatsApp enregistrées", "WhatsApp Official API credentials saved"),
        });
        await refresh();
      }
    } finally {
      setBusy(null);
    }
  }

  async function testCloud() {
    setBusy("test");
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/whatsapp-cloud", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test" }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      setFeedback({
        ok: Boolean(body.ok),
        text:
          body.message ||
          (body.ok
            ? ui("الاتصال يعمل بنجاح", "Connexion réussie", "Connection verified")
            : ui("فشل الاتصال، تحقق من المفاتيح", "Échec du test", "Connection test failed")),
      });
    } finally {
      setBusy(null);
    }
  }

  async function saveAntiBan(enabled: boolean, limitNum: number) {
    setBusy("antiban");
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/whatsapp-cloud", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          antiBan: { enabled, dailyLimit: Math.min(1000, Math.max(10, limitNum || 120)) },
        }),
      });
      if (res.ok) {
        setFeedback({
          ok: true,
          text: ui("تم تحديث حماية الرقم", "Protection anti-blocage mise à jour", "Number safety settings updated"),
        });
        await refresh();
      }
    } finally {
      setBusy(null);
    }
  }

  async function deleteCreds() {
    setBusy("delete");
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/whatsapp-cloud", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete" }),
      });
      if (!res.ok) {
        setFeedback({
          ok: false,
          text: ui("تعذّر حذف مفاتيح WhatsApp Cloud.", "Impossible de supprimer les clés WhatsApp Cloud.", "Could not remove WhatsApp Cloud credentials."),
        });
        return;
      }
      setSelectedTab("baileys");
      await refresh();
    } catch {
      setFeedback({
        ok: false,
        text: ui("خطأ في الشبكة أثناء الحذف.", "Erreur réseau lors de la suppression.", "Network error removing credentials."),
      });
    } finally {
      setBusy(null);
      setConfirmDeleteOpen(false);
    }
  }

  const riskLevel = data?.antiBan.risk.level ?? "low";
  const riskVariant = riskLevel === "high" ? "destructive" : riskLevel === "medium" ? "warning" : "success";
  const antiBanOn = data?.antiBan.config.enabled ?? true;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Smartphone className="size-5 text-primary" aria-hidden="true" />
            {ui("ربط واتساب وحماية رقمك", "Connexion WhatsApp & sécurité", "WhatsApp Connection & Safety")}
          </CardTitle>
          <Badge variant={data?.mode === "cloud_api" ? "success" : "neutral"}>
            {data?.mode === "cloud_api"
              ? ui("API الرسمي مفعّل", "API Officielle active", "Official API active")
              : ui("الربط السريع بالهاتف", "Lien téléphone rapide", "Quick phone link")}
          </Badge>
        </div>
        <CardDescription>
          {ui(
            "اختر الطريقة الأنسب لمتجرك: الربط المجاني الفوري بهاتفك (مع حماية تلقائية ضد الحظر)، أو حساب واتساب للأعمال الرسمي للطلبيات الكثيفة.",
            "Choisissez le mode adapté à votre boutique : lien gratuit par QR code (protection anti-blocage auto) ou API officielle pour gros volumes.",
            "Pick the right mode for your store: instant free QR phone link (with automatic anti-ban protection) or Official Meta API for high daily volume.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Clean 2-choice seller mode cards */}
        <div className="grid gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={!canManage || busy !== null}
            onClick={() => void switchMode("baileys")}
            className={
              selectedTab === "baileys"
                ? "flex flex-col items-start gap-1 rounded-surface border-2 border-primary bg-primary/5 p-3.5 text-start transition-colors"
                : "flex flex-col items-start gap-1 rounded-surface border border-border p-3.5 text-start transition-colors hover:bg-muted/40"
            }
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Smartphone className="size-4 text-primary" aria-hidden="true" />
              {ui("ربط الهاتف السريع (مجاني)", "Lien téléphone (Gratuit)", "Quick Phone Link (Free)")}
            </span>
            <span className="text-xs text-muted-foreground">
              {ui("مسح QR من صندوق الوارد · مثالي للبداية والعمل اليومي", "Scan QR dans la boîte de réception · idéal au quotidien", "Scan QR in Inbox · ideal for daily selling")}
            </span>
          </button>

          <button
            type="button"
            disabled={!canManage || busy !== null}
            onClick={() => void switchMode("cloud_api")}
            className={
              selectedTab === "cloud_api"
                ? "flex flex-col items-start gap-1 rounded-surface border-2 border-primary bg-primary/5 p-3.5 text-start transition-colors"
                : "flex flex-col items-start gap-1 rounded-surface border border-border p-3.5 text-start transition-colors hover:bg-muted/40"
            }
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Cloud className="size-4 text-primary" aria-hidden="true" />
              {ui("واتساب للأعمال الرسمي (بلا حظر)", "WhatsApp Officiel (Zéro blocage)", "Official Business API (Zero Ban)")}
            </span>
            <span className="text-xs text-muted-foreground">
              {ui("للمتاجر ذات الحجم الكبير · 1000 رد مجاني شهرياً من Meta", "Gros volumes · 1 000 réponses gratuites/mois Meta", "For high volume · 1,000 free monthly Meta replies")}
            </span>
          </button>
        </div>

        {/* Mode 1: Quick Phone Link — Calm default with collapsible limits */}
        {selectedTab === "baileys" ? (
          <div className="space-y-3 rounded-surface border border-border/80 bg-muted/20 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-success" aria-hidden="true" />
                <span className="text-sm font-medium">
                  {antiBanOn
                    ? ui("حماية رقمك ضد الحظر مفعّلة تلقائياً", "Protection anti-blocage activée automatiquement", "Automatic anti-ban protection is ON")
                    : ui("حماية منع الحظر متوقفة", "Protection anti-blocage désactivée", "Anti-ban protection is paused")}
                </span>
              </div>
              <Badge variant={riskVariant}>
                {ui("اليوم:", "Aujourd'hui :", "Today:")} {data?.antiBan.risk.sentToday ?? 0}/{data?.antiBan.config.dailyLimit ?? 120}
              </Badge>
            </div>

            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
                <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
                {ui("تخصيص حدود الإرسال اليومي (اختياري)", "Personnaliser le plafond journalier (optionnel)", "Customize daily safety limits (optional)")}
              </summary>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
                <div className="flex items-center gap-2">
                  <Switch
                    checked={antiBanOn}
                    disabled={!canManage || busy !== null}
                    onCheckedChange={(checked) => void saveAntiBan(checked, Number(dailyLimit))}
                    aria-label={ui("تفعيل حماية منع الحظر", "Activer la garde anti-blocage", "Toggle anti-ban guard")}
                  />
                  <span className="text-xs text-muted-foreground">
                    {ui("فاصل طبيعي 2.5–6.5 ثوانٍ بين الرسائل الآلية", "Délai naturel 2,5–6,5s entre les envois auto", "Natural 2.5–6.5s pacing between automated messages")}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Label htmlFor="baileys-daily-limit" className="text-xs">
                    {ui("الحد اليومي", "Plafond/jour", "Daily cap")}
                  </Label>
                  <Input
                    id="baileys-daily-limit"
                    type="number"
                    className="h-8 w-24"
                    value={dailyLimit}
                    disabled={!canManage}
                    onChange={(e) => setDailyLimit(e.target.value)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!canManage || busy !== null}
                    onClick={() => void saveAntiBan(antiBanOn, Number(dailyLimit))}
                  >
                    {ui("حفظ", "Enregistrer", "Save")}
                  </Button>
                </div>
              </div>
            </details>
          </div>
        ) : (
          /* Mode 2: Official Meta Cloud API — 2 essential fields upfront, optional fields collapsed */
          <div className="space-y-3 rounded-surface border border-border/80 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold">
                {ui("بيانات حساب واتساب للأعمال (Meta)", "Identifiants WhatsApp Business (Meta)", "Meta WhatsApp Business Credentials")}
              </span>
              <Badge variant={data?.configured ? "success" : "neutral"}>
                {data?.configured
                  ? ui("مربوط", "Connecté", "Connected")
                  : ui("غير مربوط بعد", "Non configuré", "Not set up")}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {ui(
                `الرصيد المجاني الشهري: ${data?.monthlyUsage.used ?? 0} / ${data?.monthlyUsage.freeLimit ?? 1000} رد (لا يتطلب مراجعة تطبيق من Meta).`,
                `Quota gratuit du mois : ${data?.monthlyUsage.used ?? 0} / ${data?.monthlyUsage.freeLimit ?? 1000} réponses (aucune App Review requise).`,
                `Monthly free replies: ${data?.monthlyUsage.used ?? 0} / ${data?.monthlyUsage.freeLimit ?? 1000} (zero Meta App Review required).`,
              )}
            </p>

            {editing || !data?.configured ? (
              <div className="space-y-3">
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="wa-cloud-token">
                      {ui("رمز الوصول الدائم (Access Token)", "Jeton d'accès Meta", "Meta Access Token")}
                    </Label>
                    <Input
                      id="wa-cloud-token"
                      type="password"
                      dir="ltr"
                      value={accessToken}
                      onChange={(e) => setAccessToken(e.target.value)}
                      placeholder={ui("أدخل رمز EAAG...", "Jeton EAAG...", "Paste EAAG... token")}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="wa-cloud-phone">
                      {ui("معرّف رقم الهاتف (Phone Number ID)", "ID du numéro WhatsApp", "Phone Number ID")}
                    </Label>
                    <Input
                      id="wa-cloud-phone"
                      type="text"
                      dir="ltr"
                      value={phoneNumberId}
                      onChange={(e) => setPhoneNumberId(e.target.value)}
                      placeholder="109876543210987"
                    />
                  </div>
                </div>

                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
                    <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
                    {ui("خيارات متقدمة (اختياري)", "Options avancées (optionnel)", "Advanced options (optional)")}
                  </summary>
                  <div className="mt-2.5 grid gap-3 md:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="wa-cloud-waba">
                        {ui("معرّف حساب الأعمال (WABA ID)", "ID compte WABA", "WABA ID")}
                      </Label>
                      <Input id="wa-cloud-waba" type="text" dir="ltr" value={wabaId} onChange={(e) => setWabaId(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="wa-cloud-secret">
                        {ui("سر التحقق من الرسائل الواردة", "App Secret (sécurité webhook)", "App Secret (webhook security)")}
                      </Label>
                      <Input id="wa-cloud-secret" type="password" dir="ltr" value={appSecret} onChange={(e) => setAppSecret(e.target.value)} />
                    </div>
                  </div>
                </details>

                <div className="flex gap-2">
                  <Button type="button" size="sm" onClick={() => void saveCloudCreds()} disabled={busy !== null}>
                    {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                    {ui("حفظ وتفعيل", "Enregistrer", "Save")}
                  </Button>
                  {data?.configured ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>
                      {ui("إلغاء", "Annuler", "Cancel")}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" disabled={!canManage} onClick={() => setEditing(true)}>
                  {ui("تعديل المفاتيح", "Modifier", "Edit keys")}
                </Button>
                <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => void testCloud()} className="gap-1.5">
                  {busy === "test" ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                  {ui("اختبار الاتصال", "Tester", "Test connection")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="text-destructive"
                  disabled={!canManage || busy !== null}
                  aria-label={ui("حذف مفاتيح WhatsApp Cloud", "Supprimer les clés WhatsApp Cloud", "Remove WhatsApp Cloud credentials")}
                  onClick={() => setConfirmDeleteOpen(true)}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </Button>
              </div>
            )}
          </div>
        )}

        {feedback ? (
          <div role={feedback.ok ? "status" : "alert"} className={feedback.ok ? "flex items-center gap-2 rounded-control bg-success-soft p-2.5 text-xs text-success-ink" : "rounded-control bg-destructive-soft p-2.5 text-xs text-destructive-ink"}>
            {feedback.ok ? <CheckCircle2 className="size-4" /> : null}
            {feedback.text}
          </div>
        ) : null}
      </CardContent>
      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        destructive
        title={ui("حذف مفاتيح WhatsApp Cloud API", "Supprimer les clés WhatsApp Cloud API", "Remove WhatsApp Cloud API credentials")}
        description={ui(
          "سيعود الإرسال تلقائياً إلى وضع WhatsApp Web (Baileys).",
          "L'envoi reviendra automatiquement sur le mode WhatsApp Web (Baileys).",
          "Outbound messaging will switch back to WhatsApp Web (Baileys).",
        )}
        onConfirm={() => deleteCreds()}
      />
    </Card>
  );
}
