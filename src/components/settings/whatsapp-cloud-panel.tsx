"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Cloud, Loader2, Save, ShieldAlert, ShieldCheck, Smartphone, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  const [editing, setEditing] = useState(false);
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
        setFeedback({ ok: false, text: body.error || ui("احفظ مفاتيح Cloud API أولاً", "Enregistrez d'abord les clés Cloud API", "Save Cloud API keys first") });
      } else {
        setFeedback({ ok: true, text: ui("تم تحديث وضع واتساب بنجاح", "Mode WhatsApp mis à jour", "WhatsApp transport updated") });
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
        setFeedback({ ok: false, text: body.error || body.message || "Failed to save" });
      } else {
        setEditing(false);
        setAccessToken("");
        setAppSecret("");
        setFeedback({ ok: true, text: ui("تم حفظ مفاتيح WhatsApp Cloud API مشفرة", "Clés WhatsApp Cloud API enregistrées", "WhatsApp Cloud API credentials saved securely") });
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
      setFeedback({ ok: Boolean(body.ok), text: body.message || (body.ok ? "OK" : "Test failed") });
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
        setFeedback({ ok: true, text: ui("تم تحديث حماية منع الحظر", "Protection anti-ban mise à jour", "Anti-ban guard updated") });
        await refresh();
      }
    } finally {
      setBusy(null);
    }
  }

  async function deleteCreds() {
    setBusy("delete");
    try {
      await fetch("/api/integrations/whatsapp-cloud", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete" }),
      });
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  const riskLevel = data?.antiBan.risk.level ?? "low";
  const riskVariant = riskLevel === "high" ? "destructive" : riskLevel === "medium" ? "warning" : "success";

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Cloud className="size-5 text-primary" aria-hidden="true" />
            {ui("واتساب الرسمي (Cloud API BYOK) وحماية منع الحظر", "WhatsApp Cloud API (BYOK) & Anti-Ban", "Official WhatsApp Cloud API (BYOK) & Anti-Ban")}
          </CardTitle>
          <Badge variant={data?.mode === "cloud_api" ? "success" : "neutral"}>
            {data?.mode === "cloud_api"
              ? ui("وضع Cloud API الرسمي", "Cloud API Officiel", "Official Cloud API")
              : ui("وضع الهاتف المحلي (Baileys)", "Téléphone local (Baileys)", "Local Phone (Baileys)")}
          </Badge>
        </div>
        <CardDescription>
          {ui(
            "استخدم مفاتيحك الخاصة من Meta Business بدون أي مراجعة تطبيق، أو فعّل حماية الإيقاع البشري لتفادي حظر رقمك على Baileys.",
            "Connectez votre propre jeton Meta System User (sans App Review) ou activez la cadence humaine anti-ban pour Baileys.",
            "Bring your own Meta System User token (zero App Review needed) or use the human-cadence Anti-Ban Guard for Baileys.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={data?.mode !== "cloud_api" ? "default" : "outline"}
            disabled={!canManage || busy !== null}
            onClick={() => void switchMode("baileys")}
            className="gap-1.5"
          >
            <Smartphone className="size-4" aria-hidden="true" />
            {ui("الهاتف المحلي (Baileys)", "Local (Baileys)", "Local Phone (Baileys)")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={data?.mode === "cloud_api" ? "default" : "outline"}
            disabled={!canManage || busy !== null || !data?.configured}
            onClick={() => void switchMode("cloud_api")}
            className="gap-1.5"
          >
            <Cloud className="size-4" aria-hidden="true" />
            {ui("WhatsApp Cloud API الرسمي", "WhatsApp Cloud API", "Official Cloud API")}
          </Button>
        </div>

        {/* Baileys Anti-Ban Human Cadence Guard */}
        <div className="space-y-3 rounded-surface border p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
              <span className="text-sm font-semibold">
                {ui("حارس منع الحظر لـ Baileys (إيقاع بشري)", "Garde Anti-Ban Baileys (Cadence humaine)", "Baileys Anti-Ban Cadence Guard")}
              </span>
            </div>
            <Badge variant={riskVariant}>
              {ui("خطر الحظر:", "Risque :", "Ban Risk:")}{" "}
              {riskLevel.toUpperCase()} ({data?.antiBan.risk.sentToday ?? 0}/{data?.antiBan.config.dailyLimit ?? 120})
            </Badge>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Switch
                checked={data?.antiBan.config.enabled ?? true}
                disabled={!canManage || busy !== null}
                onCheckedChange={(checked) =>
                  void saveAntiBan(checked, Number(dailyLimit))
                }
                aria-label={ui("تفعيل حماية منع الحظر", "Activer la garde anti-ban", "Toggle Baileys Anti-Ban Guard")}
              />
              <span className="text-xs text-muted-foreground">
                {ui("تأخير عشوائي 2.5–6.5 ثوانٍ + حد يومي آمن", "Délai aléatoire 2.5–6.5s + plafond journalier", "2.5–6.5s randomized human jitter + daily warm-up cap")}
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
                onClick={() => void saveAntiBan(data?.antiBan.config.enabled ?? true, Number(dailyLimit))}
              >
                {ui("حفظ", "Enregistrer", "Save")}
              </Button>
            </div>
          </div>
        </div>

        {/* Official Cloud API BYOK Credentials */}
        <div className="space-y-3 rounded-surface border p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold">
              {ui("مفاتيح Meta Cloud API (BYOK)", "Identifiants Meta Cloud API (BYOK)", "Meta Cloud API Credentials (BYOK)")}
            </span>
            <Badge variant={data?.configured ? "success" : "neutral"}>
              {data?.configured
                ? ui("مُهيأ", "Configuré", "Configured")
                : ui("غير مهيأ", "Non configuré", "Not configured")}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {ui(
              `الاستهلاك الشهري لرسائل الخدمة المجانية: ${data?.monthlyUsage.used ?? 0} / ${data?.monthlyUsage.freeLimit ?? 1000} (إعلانات Click-to-WhatsApp تمنح 72 ساعة مجانية).`,
              `Quota mensuel gratuit (service) : ${data?.monthlyUsage.used ?? 0} / ${data?.monthlyUsage.freeLimit ?? 1000} (72h gratuites via Click-to-WhatsApp).`,
              `Free monthly service replies: ${data?.monthlyUsage.used ?? 0} / ${data?.monthlyUsage.freeLimit ?? 1000} (Click-to-WhatsApp ads unlock 72h free window).`,
            )}
          </p>

          {editing ? (
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="wa-cloud-token">{ui("رمز مستخدم النظام الدائم", "Jeton System User permanent", "Permanent System User Token")}</Label>
                <Input id="wa-cloud-token" type="password" dir="ltr" value={accessToken} onChange={(e) => setAccessToken(e.target.value)} placeholder={ui("أدخل رمز الوصول EAAG...", "Jeton EAAG...", "Enter EAAG... token")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wa-cloud-phone">{ui("معرّف رقم الهاتف", "ID du numéro de téléphone", "Phone Number ID")}</Label>
                <Input id="wa-cloud-phone" type="text" dir="ltr" value={phoneNumberId} onChange={(e) => setPhoneNumberId(e.target.value)} placeholder="109876543210987" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wa-cloud-waba">{ui("معرّف حساب الأعمال (اختياري)", "ID WABA (optionnel)", "WABA ID (optional)")}</Label>
                <Input id="wa-cloud-waba" type="text" dir="ltr" value={wabaId} onChange={(e) => setWabaId(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wa-cloud-secret">{ui("سر التطبيق للتحقق (اختياري)", "App Secret (webhook HMAC optionnel)", "App Secret (optional webhook HMAC)")}</Label>
                <Input id="wa-cloud-secret" type="password" dir="ltr" value={appSecret} onChange={(e) => setAppSecret(e.target.value)} />
              </div>
              <div className="flex gap-2 md:col-span-2">
                <Button type="button" size="sm" onClick={() => void saveCloudCreds()} disabled={busy !== null}>
                  {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                  {ui("حفظ", "Enregistrer", "Save")}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>
                  {ui("إلغاء", "Annuler", "Cancel")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" disabled={!canManage} onClick={() => setEditing(true)}>
                {data?.configured ? ui("تعديل المفاتيح", "Modifier", "Edit credentials") : ui("إعداد Cloud API", "Configurer Cloud API", "Configure Cloud API")}
              </Button>
              {data?.configured ? (
                <>
                  <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => void testCloud()} className="gap-1.5">
                    {busy === "test" ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                    {ui("اختبار الاتصال", "Tester", "Test connection")}
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="text-destructive" disabled={!canManage || busy !== null} onClick={() => void deleteCreds()}>
                    <Trash2 className="size-4" />
                  </Button>
                </>
              ) : null}
            </div>
          )}
        </div>

        {feedback ? (
          <div role={feedback.ok ? "status" : "alert"} className={feedback.ok ? "flex items-center gap-2 rounded-control bg-success-soft p-2.5 text-xs text-success-ink" : "rounded-control bg-destructive-soft p-2.5 text-xs text-destructive-ink"}>
            {feedback.ok ? <CheckCircle2 className="size-4" /> : null}
            {feedback.text}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
