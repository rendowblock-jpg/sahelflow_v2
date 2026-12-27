"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, Megaphone, Save, Shield, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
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
  const [confirmRemove, setConfirmRemove] = useState<"tiktok" | "snapchat" | null>(null);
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
        setMessage({
          ok: false,
          text: body.error || ui("تعذر الحفظ", "Échec de l'enregistrement", "Save failed"),
        });
      } else {
        setEditing(null);
        setPixelId("");
        setAccessToken("");
        setMessage({
          ok: true,
          text: ui("تم حفظ ربط الإعلانات بنجاح", "Suivi publicitaire enregistré", "Ad tracking saved"),
        });
        await refresh();
      }
    } finally {
      setBusy(null);
    }
  }

  async function remove(platform: "tiktok" | "snapchat") {
    setBusy(platform);
    setMessage(null);
    try {
      const res = await fetch(`/api/integrations/ad-capi?platform=${platform}`, { method: "DELETE" });
      if (!res.ok) {
        setMessage({
          ok: false,
          text: ui("تعذّر حذف بيانات الربط.", "Impossible de supprimer les identifiants.", "Failed to remove credentials."),
        });
        return;
      }
      await refresh();
    } catch {
      setMessage({
        ok: false,
        text: ui("تعذّر الاتصال بالخادم.", "Erreur réseau lors de la suppression.", "Network error while removing credentials."),
      });
    } finally {
      setBusy(null);
      setConfirmRemove(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Megaphone className="size-5 text-primary" aria-hidden="true" />
          {ui("تتبع إعلانات TikTok و Snapchat تلقائياً", "Suivi pubs TikTok & Snapchat", "TikTok & Snapchat Ad Tracking")}
        </CardTitle>
        <CardDescription>
          {ui(
            "أرسل المبيعات المؤكدة فقط إلى إعلاناتك تلقائياً حتى يتعلّم البكسل من الزبائن الحقيقيين ويتجاهل الطلبات الوهمية.",
            "Envoyez uniquement les commandes confirmées à vos pubs pour améliorer votre ROAS sans être pollué par les fausses commandes.",
            "Automatically send verified COD purchases to your ad accounts so your pixel learns from real buyers, never fake leads.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2.5">
        {(["tiktok", "snapchat"] as const).map((platform) => {
          const item = status?.[platform] ?? { configured: false, enabled: false, stage: "confirmed" as Stage };
          const title = platform === "tiktok" ? "TikTok Ads" : "Snapchat Ads";
          const isEditing = editing === platform;
          return (
            <div key={platform} className="space-y-3 rounded-surface border p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">{title}</span>
                  <Badge variant={item.configured ? "success" : "neutral"}>
                    {item.configured ? ui("متصل", "Connecté", "Connected") : ui("غير متصل", "Non connecté", "Not set up")}
                  </Badge>
                </div>
                <div className="flex items-center gap-2">
                  {item.configured ? (
                    <Switch
                      checked={item.enabled}
                      disabled={busy !== null}
                      onCheckedChange={(checked) => void save(platform, checked, item.stage)}
                      aria-label={ui(`تبديل ${title}`, `Activer ${title}`, `Toggle ${title}`)}
                    />
                  ) : null}
                  {!isEditing ? (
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
                      {item.configured ? ui("تعديل", "Modifier", "Edit") : ui("ربط", "Connecter", "Connect")}
                    </Button>
                  ) : null}
                  {item.configured && !isEditing ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="text-destructive"
                      aria-label={ui(`حذف مفاتيح ${platform}`, `Supprimer les clés ${platform}`, `Remove ${platform} credentials`)}
                      onClick={() => setConfirmRemove(platform)}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              </div>

              {isEditing ? (
                <div className="grid gap-3 border-t border-border/60 pt-3 md:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor={`${platform}-pixel`}>{ui("معرّف البكسل (Pixel ID)", "ID Pixel", "Pixel ID")}</Label>
                    <Input id={`${platform}-pixel`} dir="ltr" value={pixelId} onChange={(e) => setPixelId(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${platform}-token`}>{ui("رمز الربط (Access Token)", "Jeton d'accès", "Access Token")}</Label>
                    <Input id={`${platform}-token`} type="password" dir="ltr" value={accessToken} onChange={(e) => setAccessToken(e.target.value)} />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <Label>{ui("متى يُحتسب البيع في إعلاناتك؟", "Quand compter la vente ?", "When should a sale count?")}</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {(["confirmed", "delivered", "checkout"] as const).map((s) => (
                        <Button key={s} type="button" size="sm" variant={stage === s ? "default" : "outline"} onClick={() => setStage(s)}>
                          {s === "confirmed"
                            ? ui("بعد التأكيد الهاتفي (الأفضل للـ COD)", "Après confirmation (Recommandé)", "After Confirmation (Best for COD)")
                            : s === "delivered"
                              ? ui("بعد الاستلام الفعلي", "À la livraison", "On Delivery")
                              : ui("فور إرسال الطلب", "À la commande", "At Checkout")}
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
              ) : null}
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
      <ConfirmDialog
        open={confirmRemove !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmRemove(null);
        }}
        destructive
        title={ui("حذف مفاتيح الإعلانات", "Supprimer les identifiants CAPI", "Remove ad platform credentials")}
        description={ui(
          "سيتم إيقاف إرسال أحداث التحويل لهذه المنصة حتى تعيد إدخال المفاتيح.",
          "L'envoi d'événements de conversion pour cette plateforme s'arrêtera jusqu'à reconfiguration.",
          "Server-side conversion events for this platform will stop until you reconnect it.",
        )}
        onConfirm={() => (confirmRemove ? remove(confirmRemove) : undefined)}
      />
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
  const [shieldError, setShieldError] = useState<string | null>(null);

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
    const previous = enabled;
    setEnabled(next);
    setBusy(true);
    setShieldError(null);
    try {
      const res = await fetch("/api/risk/sahelshield", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      if (!res.ok) {
        setEnabled(previous);
        setShieldError(
          ui("تعذّر تحديث إعداد SahelShield.", "Impossible de mettre à jour SahelShield.", "Could not update SahelShield setting."),
        );
      }
    } catch {
      setEnabled(previous);
      setShieldError(
        ui("تعذّر الاتصال بالخادم.", "Erreur réseau lors de la mise à jour.", "Network error updating SahelShield."),
      );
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
            {ui("SahelShield — الحماية المشتركة من الطلبات الوهمية", "SahelShield — Protection anti-refus partagée", "SahelShield — Shared Fake-Order Protection")}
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
            "اختياري 100%: ينبّهك تلقائياً عند وجود رقم له تاريخ متكرر في رفض الطرود في الجزائر، بخصوصية تامة دون مشاركة أي أسماء أو أرقام حقيقية أبداً.",
            "100% optionnel : vous alerte si un numéro cumule des refus répétés en Algérie, sans jamais partager de noms ni de numéros réels.",
            "100% opt-in: warns you before shipping to repeat parcel refusers across Algeria, with zero customer names or real phone numbers ever shared.",
          )}
        </CardDescription>
        {shieldError ? (
          <div role="alert" className="mt-2 rounded-control bg-destructive-soft px-3 py-2 text-xs text-destructive-ink">
            {shieldError}
          </div>
        ) : null}
      </CardHeader>
    </Card>
  );
}
