"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, Megaphone, Save, Shield, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/hooks/use-i18n";

type Stage = "checkout" | "confirmed" | "delivered";
interface PlatformState {
  configured: boolean;
  enabled: boolean;
  stage: Stage;
}

export function AdCapiPanel() {
  const { locale } = useI18n();
  const isAr = locale === "ar";
  const isFr = locale === "fr";
  const ui = (ar: string, fr: string, en: string) => (isAr ? ar : isFr ? fr : en);

  const [status, setStatus] = useState<{ tiktok: PlatformState; snapchat: PlatformState } | null>(null);
  const [editing, setEditing] = useState<"tiktok" | "snapchat" | null>(null);
  const [pixelId, setPixelId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [stage, setStage] = useState<Stage>("confirmed");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/integrations/ad-capi", { cache: "no-store" });
      if (!res.ok) return;
      setStatus((await res.json()) as { tiktok: PlatformState; snapchat: PlatformState });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(id);
  }, [refresh]);

  async function save(platform: "tiktok" | "snapchat", enabled: boolean, nextStage: Stage) {
    setBusy(platform);
    setMessage(null);
    try {
      const res = await fetch("/api/integrations/ad-capi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          enabled,
          stage: nextStage,
          ...(pixelId.trim() ? { pixelId: pixelId.trim() } : {}),
          ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !body.ok) {
        setMessage({ ok: false, text: body.error || "Save failed" });
      } else {
        setEditing(null);
        setPixelId("");
        setAccessToken("");
        setMessage({ ok: true, text: ui("تم حفظ إعدادات CAPI بنجاح", "Configuration CAPI enregistrée", "CAPI configuration saved") });
        await refresh();
      }
    } finally {
      setBusy(null);
    }
  }

  async function remove(platform: "tiktok" | "snapchat") {
    setBusy(platform);
    try {
      await fetch(`/api/integrations/ad-capi?platform=${platform}`, { method: "DELETE" });
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Megaphone className="size-5 text-primary" aria-hidden="true" />
          {ui("تتبع الخادم TikTok Events API و Snapchat CAPI", "TikTok Events API & Snapchat CAPI", "TikTok Events API & Snapchat CAPI")}
        </CardTitle>
        <CardDescription>
          {ui(
            "أرسل أحداث الشراء المؤكدة أو المسلّمة مباشرة من الخادم لتحسين نتائج الإعلانات ومنع الطلبات الوهمية من إفساد البكسل.",
            "Envoyez les achats confirmés ou livrés côté serveur pour optimiser vos pubs sans polluer le pixel avec de fausses commandes.",
            "Fire server-side Purchase events strictly on Confirmed or Delivered COD orders so fake leads never poison your ad pixels.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {(["tiktok", "snapchat"] as const).map((platform) => {
          const item = status?.[platform] ?? { configured: false, enabled: false, stage: "confirmed" as Stage };
          const title = platform === "tiktok" ? "TikTok Events API (v1.3)" : "Snapchat Conversions API (v3)";
          const isEditing = editing === platform;
          return (
            <div key={platform} className="space-y-3 rounded-surface border p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">{title}</span>
                  <Badge variant={item.configured ? "success" : "neutral"}>
                    {item.configured ? ui("مُهيأ", "Configuré", "Configured") : ui("غير مهيأ", "Non configuré", "Not set")}
                  </Badge>
                </div>
                {item.configured ? (
                  <Switch
                    checked={item.enabled}
                    disabled={busy !== null}
                    onCheckedChange={(checked) => void save(platform, checked, item.stage)}
                    aria-label={ui(`تبديل ${title}`, `Activer ${title}`, `Toggle ${title}`)}
                  />
                ) : null}
              </div>

              {isEditing ? (
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor={`${platform}-pixel`}>{ui("معرّف البكسل (Pixel ID)", "ID Pixel", "Pixel ID")}</Label>
                    <Input id={`${platform}-pixel`} dir="ltr" value={pixelId} onChange={(e) => setPixelId(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${platform}-token`}>{ui("رمز الوصول (Access Token)", "Jeton d'accès", "Access Token")}</Label>
                    <Input id={`${platform}-token`} type="password" dir="ltr" value={accessToken} onChange={(e) => setAccessToken(e.target.value)} />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <Label>{ui("متى يتم إرسال الحدث؟", "Déclencheur d'envoi", "Trigger stage")}</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {(["checkout", "confirmed", "delivered"] as const).map((s) => (
                        <Button key={s} type="button" size="sm" variant={stage === s ? "default" : "outline"} onClick={() => setStage(s)}>
                          {s === "checkout"
                            ? ui("عند الطلب", "Checkout", "Checkout")
                            : s === "confirmed"
                              ? ui("بعد التأكيد الهاتفي (موصى به)", "Confirmé (Recommandé)", "Confirmed (Recommended)")
                              : ui("عند التسليم الفعلي", "Livré", "Delivered")}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div className="flex gap-2 md:col-span-2">
                    <Button type="button" size="sm" disabled={busy !== null} onClick={() => void save(platform, true, stage)}>
                      {busy === platform ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                      {ui("حفظ", "Enregistrer", "Save")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setEditing(null)}>
                      {ui("إلغاء", "Annuler", "Cancel")}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditing(platform);
                      setStage(item.stage);
                      setPixelId("");
                      setAccessToken("");
                    }}
                  >
                    {item.configured ? ui("تعديل", "Modifier", "Edit") : ui("إعداد", "Configurer", "Configure")}
                  </Button>
                  {item.configured ? (
                    <Button type="button" size="sm" variant="outline" className="text-destructive" onClick={() => void remove(platform)}>
                      <Trash2 className="size-4" />
                    </Button>
                  ) : null}
                </div>
              )}
            </div>
          );
        })}
        {message ? (
          <div role={message.ok ? "status" : "alert"} className={message.ok ? "flex items-center gap-2 rounded-control bg-success-soft p-2.5 text-xs text-success-ink" : "rounded-control bg-destructive-soft p-2.5 text-xs text-destructive-ink"}>
            {message.ok ? <CheckCircle2 className="size-4" /> : null}
            {message.text}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function SahelShieldPanel({ canManage }: { canManage: boolean }) {
  const { locale } = useI18n();
  const isAr = locale === "ar";
  const isFr = locale === "fr";
  const ui = (ar: string, fr: string, en: string) => (isAr ? ar : isFr ? fr : en);

  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/risk/sahelshield", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as { enabled?: boolean };
      setEnabled(body.enabled === true);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(id);
  }, [refresh]);

  async function toggle(next: boolean) {
    setBusy(true);
    try {
      const res = await fetch("/api/risk/sahelshield", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      if (res.ok) setEnabled(next);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Shield className="size-5 text-primary" aria-hidden="true" />
            {ui("SahelShield — شبكة الحماية المشتركة من الطلبات الوهمية", "SahelShield — Réseau anti-refus anonyme", "SahelShield — Zero-PII Algerian Refuser Shield")}
          </CardTitle>
          <Switch
            checked={enabled}
            disabled={!canManage || busy}
            onCheckedChange={(v) => void toggle(v)}
            aria-label={ui("تفعيل SahelShield", "Activer SahelShield", "Toggle SahelShield")}
          />
        </div>
        <CardDescription>
          {ui(
            "اختياري 100%: يفحص سمعة رقم الهاتف عبر بصمة مشفرة SHA-256 دون مشاركة أي أسماء أو عناوين أو أرقام حقيقية لحمايتك من زبائن الروتور المتكرر.",
            "100% optionnel : vérifie les refus répétés via empreinte HMAC-SHA256 anonyme sans jamais partager ni noms ni numéros en clair.",
            "100% opt-in: checks repeat refusers using irreversible salted HMAC-SHA256 phone hashes — zero customer PII or merchant data ever leaves your device.",
          )}
        </CardDescription>
      </CardHeader>
    </Card>
  );
}
