"use client";

/**
 * Risk control panel — seller-first 1-click protection presets + SahelShield,
 * with raw statistical factor weights and numeric thresholds neatly tucked
 * under an Advanced disclosure.
 *
 * Persists via PUT /api/risk/config. Shows a toast on save.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, RotateCcw, Save, Shield, ShieldAlert, ShieldCheck, SlidersHorizontal } from "lucide-react";

import { SahelShieldPanel } from "@/components/settings/ad-capi-and-shield-panels";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/hooks/use-i18n";
import { DEFAULT_RISK_CONFIG, type RiskEngineConfig } from "@/lib/risk-engine/types";
import { toast } from "@/lib/toast";

interface Props {
  config: RiskEngineConfig;
}

type ProtectionProfileId = "relaxed" | "balanced" | "strict";

const PROTECTION_PROFILES: ReadonlyArray<{
  id: ProtectionProfileId;
  config: RiskEngineConfig;
  titleAr: string;
  titleFr: string;
  titleEn: string;
  descAr: string;
  descFr: string;
  descEn: string;
  recommended?: boolean;
}> = [
  {
    id: "relaxed",
    titleAr: "مرن (أقصى حجم مبيعات)",
    titleFr: "Souple (Max ventes)",
    titleEn: "Relaxed (Max sales)",
    descAr: "مثالي للمتاجر الجديدة — ينبّهك فقط للطلبات المشبوهة بوضوح دون تعطيل الزبائن الجدد.",
    descFr: "Idéal au démarrage — signale uniquement les risques évidents sans freiner vos ventes.",
    descEn: "Best for new stores — only flags clearly risky orders so valid buyers flow fast.",
    config: {
      ...DEFAULT_RISK_CONFIG,
      weights: {
        ...DEFAULT_RISK_CONFIG.weights,
        customerHistory: 1.0,
        geography: 0.7,
        orderValue: 0.8,
        contactQuality: 1.0,
      },
      thresholds: { low: 40, medium: 65, high: 85 },
      autoActions: {
        autoConfirmLow: true,
        autoHoldCritical: false,
        autoFlagBlacklist: true,
      },
    },
  },
  {
    id: "balanced",
    recommended: true,
    titleAr: "متوازن (موصى به للـ COD)",
    titleFr: "Équilibré (Recommandé)",
    titleEn: "Balanced (Recommended)",
    descAr: "مضبوط خصيصاً للتجارة الإلكترونية في الجزائر — يوازن بين سرعة الشحن وحماية الروتور.",
    descFr: "Calibré pour le COD en Algérie — équilibre idéal entre volume et taux de livraison.",
    descEn: "Tuned for Algerian COD — balances high conversion with strong return prevention.",
    config: DEFAULT_RISK_CONFIG,
  },
  {
    id: "strict",
    titleAr: "صارم (حماية قصوى من الروتور)",
    titleFr: "Strict (Anti-retour max)",
    titleEn: "Strict (Max return shield)",
    descAr: "للمنتجات الغالية أو الحملات عالية الروتور — يشدد الفحص قبل شحن أي طلبية.",
    descFr: "Pour produits chers ou fort taux de retour — contrôle renforcé avant chaque expédition.",
    descEn: "For high-ticket items or heavy return niches — flags marginal orders for call verification.",
    config: {
      ...DEFAULT_RISK_CONFIG,
      weights: {
        ...DEFAULT_RISK_CONFIG.weights,
        customerHistory: 1.6,
        geography: 1.4,
        orderValue: 1.2,
        contactQuality: 1.5,
      },
      thresholds: { low: 20, medium: 45, high: 65 },
      autoActions: {
        autoConfirmLow: false,
        autoHoldCritical: true,
        autoFlagBlacklist: true,
      },
    },
  },
];

function detectActiveProfile(config: RiskEngineConfig): ProtectionProfileId | "custom" {
  for (const profile of PROTECTION_PROFILES) {
    if (
      config.thresholds.low === profile.config.thresholds.low &&
      config.thresholds.medium === profile.config.thresholds.medium &&
      config.thresholds.high === profile.config.thresholds.high
    ) {
      return profile.id;
    }
  }
  return "custom";
}

export function RiskControlPanel({ config: initialConfig }: Props) {
  const { t, locale } = useI18n();
  const isAr = locale === "ar";
  const isFr = locale === "fr";
  const ui = (ar: string, fr: string, en: string) => (isAr ? ar : isFr ? fr : en);

  const router = useRouter();
  const [config, setConfig] = useState(initialConfig);
  const [saving, setSaving] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

  const activeProfile = detectActiveProfile(config);

  const updateWeight = (key: keyof RiskEngineConfig["weights"], value: number) => {
    setConfig((c) => ({ ...c, weights: { ...c.weights, [key]: value } }));
  };

  const updateThreshold = (key: keyof RiskEngineConfig["thresholds"], value: number) => {
    setConfig((c) => ({ ...c, thresholds: { ...c.thresholds, [key]: value } }));
  };

  const updateAutoAction = (key: keyof RiskEngineConfig["autoActions"], value: boolean) => {
    setConfig((c) => ({ ...c, autoActions: { ...c.autoActions, [key]: value } }));
  };

  const persistConfig = async (nextConfig: RiskEngineConfig) => {
    setSaving(true);
    try {
      const res = await fetch("/api/risk/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextConfig),
      });
      if (!res.ok) throw new Error(t("error.saveFailed"));
      setConfig(nextConfig);
      toast.success(t("risk.control.saved"));
      router.refresh();
    } catch {
      toast.error(t("error.saveConfigFailed"));
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    await persistConfig(config);
  };

  const handleReset = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/risk/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(DEFAULT_RISK_CONFIG),
      });
      if (!res.ok) throw new Error(t("error.resetFailed"));
      setConfig(DEFAULT_RISK_CONFIG);
      toast.success(t("risk.control.saved"));
      router.refresh();
    } catch {
      toast.error(t("error.resetFailed"));
    } finally {
      setSaving(false);
      setResetOpen(false);
    }
  };

  const weightEntries: Array<{ key: keyof RiskEngineConfig["weights"]; labelKey: string }> = [
    { key: "customerHistory", labelKey: "risk.control.weights.customerHistory" },
    { key: "geography", labelKey: "risk.control.weights.geography" },
    { key: "orderValue", labelKey: "risk.control.weights.orderValue" },
    { key: "contactQuality", labelKey: "risk.control.weights.contactQuality" },
    { key: "behavior", labelKey: "risk.control.weights.behavior" },
  ];

  return (
    <div className="space-y-5">
      {/* 1-Click Seller Protection Profiles */}
      <Card className="animate-fade-up">
        <CardHeader>
          <CardTitle className="text-base">
            {ui("مستوى حماية متجرك من الروتور", "Niveau de protection anti-retour", "Store Return-Protection Level")}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {ui(
              "اختر المستوى المناسب بنقرة واحدة — يُضبط المحرك تلقائياً دون الحاجة لأي معادلات معقدة.",
              "Choisissez un profil en un clic — tout est calibré automatiquement sans réglages complexes.",
              "Pick your protection preset in one click — scoring weights and thresholds configure automatically.",
            )}
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-3 md:grid-cols-3">
            {PROTECTION_PROFILES.map((profile) => {
              const selected = activeProfile === profile.id;
              const Icon =
                profile.id === "relaxed"
                  ? Shield
                  : profile.id === "balanced"
                    ? ShieldCheck
                    : ShieldAlert;
              return (
                <button
                  key={profile.id}
                  type="button"
                  disabled={saving}
                  onClick={() => void persistConfig(profile.config)}
                  className={
                    selected
                      ? "flex flex-col items-start gap-2 rounded-surface border-2 border-primary bg-primary/5 p-4 text-start transition-colors"
                      : "flex flex-col items-start gap-2 rounded-surface border border-border p-4 text-start transition-colors hover:bg-muted/40"
                  }
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <Icon className="size-4 text-primary" aria-hidden="true" />
                      {ui(profile.titleAr, profile.titleFr, profile.titleEn)}
                    </span>
                    {profile.recommended ? (
                      <Badge variant="success" className="text-[11px]">
                        {ui("موصى به", "Recommandé", "Recommended")}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-xs leading-5 text-muted-foreground">
                    {ui(profile.descAr, profile.descFr, profile.descEn)}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Auto-recommendations & alerts */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold">{t("risk.control.autoActions")}</h3>
              <p
                id="risk-control-recommendations-note"
                data-risk-control-note="recommendation-only"
                className="rounded-control border border-border/70 bg-muted/30 px-3 py-2 text-xs leading-5 text-muted-foreground"
              >
                {t("risk.control.recommendationOnlyNote")}
              </p>
            </div>
            <div className="grid gap-2.5 md:grid-cols-3">
              {([
                { key: "autoConfirmLow", labelKey: "risk.control.autoActions.autoConfirmLow" },
                { key: "autoHoldCritical", labelKey: "risk.control.autoActions.autoHoldCritical" },
                { key: "autoFlagBlacklist", labelKey: "risk.control.autoActions.autoFlagBlacklist" },
              ] as const).map(({ key, labelKey }) => (
                <div key={key} className="flex items-center justify-between gap-3 rounded-surface border p-3.5">
                  <Label htmlFor={`risk-auto-${key}`} className="cursor-pointer text-sm font-normal leading-snug">
                    {t(labelKey)}
                  </Label>
                  <Switch
                    id={`risk-auto-${key}`}
                    checked={config.autoActions[key]}
                    onCheckedChange={(v) => updateAutoAction(key, v)}
                    aria-describedby="risk-control-recommendations-note"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Advanced scoring sliders & numeric thresholds collapsed by default */}
          <details className="group rounded-surface border border-border/80 bg-muted/20">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium text-foreground select-none hover:bg-muted/40">
              <span className="flex items-center gap-2">
                <SlidersHorizontal className="size-4 text-muted-foreground" aria-hidden="true" />
                <span>
                  {ui(
                    "ضبط متقدم لأوزان التقييم والعتبات الرقمية",
                    "Réglages avancés des poids et seuils de score",
                    "Advanced scoring weights & numeric thresholds",
                  )}
                </span>
              </span>
              <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>

            <div className="space-y-6 border-t border-border/60 p-4">
              {/* Weights */}
              <div className="space-y-4">
                <h3 className="text-sm font-semibold">{t("risk.control.weights")}</h3>
                {weightEntries.map(({ key, labelKey }) => (
                  <div key={key} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-sm">{t(labelKey)}</Label>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {config.weights[key].toFixed(1)}×
                      </span>
                    </div>
                    <Slider
                      value={[config.weights[key]]}
                      onValueChange={(vals) => updateWeight(key, vals[0] ?? 0)}
                      min={0}
                      max={2}
                      step={0.1}
                    />
                    {key === "behavior" && (
                      <p data-risk-control-note="not-used-yet" className="text-xs text-muted-foreground">
                        {t("risk.control.notUsedYetNote")}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {/* Thresholds */}
              <div className="space-y-4">
                <h3 className="text-sm font-semibold">{t("risk.control.thresholds")}</h3>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="space-y-2">
                    <Label htmlFor="risk-threshold-low" className="text-xs">{t("risk.control.thresholds.low")}</Label>
                    <Input
                      id="risk-threshold-low"
                      type="number"
                      min={0}
                      max={100}
                      value={config.thresholds.low}
                      onChange={(e) => updateThreshold("low", Number(e.target.value))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="risk-threshold-medium" className="text-xs">{t("risk.control.thresholds.medium")}</Label>
                    <Input
                      id="risk-threshold-medium"
                      type="number"
                      min={0}
                      max={100}
                      value={config.thresholds.medium}
                      onChange={(e) => updateThreshold("medium", Number(e.target.value))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="risk-threshold-high" className="text-xs">{t("risk.control.thresholds.high")}</Label>
                    <Input
                      id="risk-threshold-high"
                      type="number"
                      min={0}
                      max={100}
                      value={config.thresholds.high}
                      onChange={(e) => updateThreshold("high", Number(e.target.value))}
                    />
                  </div>
                </div>
                {(() => {
                  const low = Math.max(0, Math.min(100, config.thresholds.low));
                  const medium = Math.max(low, Math.min(100, config.thresholds.medium));
                  const high = Math.max(medium, Math.min(100, config.thresholds.high));
                  return (
                    <div className="space-y-1.5">
                      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                        <div className="bg-success/80" style={{ width: `${low}%` }} />
                        <div className="bg-warning/75" style={{ width: `${medium - low}%` }} />
                        <div className="bg-warning" style={{ width: `${high - medium}%` }} />
                        <div className="bg-destructive/85" style={{ width: `${100 - high}%` }} />
                      </div>
                      <div className="flex flex-wrap justify-between gap-2 text-xs tabular-nums text-muted-foreground">
                        <span>{t("risk.level.low")}: 0–{low}</span>
                        <span>{t("risk.level.medium")}: {low + 1}–{medium}</span>
                        <span>{t("risk.level.high")}: {medium + 1}–{high}</span>
                        <span>{t("risk.level.critical")}: {high + 1}–100</span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Auto-blacklist threshold */}
              <div className="space-y-2">
                <Label htmlFor="risk-auto-blacklist-rate" className="text-sm">{t("risk.control.autoBlacklistReturnRate")}</Label>
                <div className="flex items-center gap-3">
                  <Input
                    id="risk-auto-blacklist-rate"
                    type="number"
                    min={0}
                    max={1}
                    step={0.05}
                    value={config.autoBlacklistReturnRate}
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        autoBlacklistReturnRate: Number(e.target.value),
                      }))
                    }
                    className="w-32"
                    aria-describedby="risk-control-note-autoBlacklistReturnRate"
                  />
                  <span className="text-sm text-muted-foreground">
                    ({(config.autoBlacklistReturnRate * 100).toFixed(0)}%)
                  </span>
                </div>
                <p
                  id="risk-control-note-autoBlacklistReturnRate"
                  data-risk-control-note="not-used-yet"
                  className="text-xs text-muted-foreground"
                >
                  {t("risk.control.notUsedYetNote")}
                </p>
              </div>
            </div>
          </details>

          {/* Actions */}
          <div className="flex items-center gap-3 pt-1">
            <Button onClick={handleSave} disabled={saving}>
              <Save className="me-2 h-4 w-4" />
              {saving ? t("common.processing") : t("risk.control.save")}
            </Button>
            <Button variant="outline" onClick={() => setResetOpen(true)} disabled={saving}>
              <RotateCcw className="me-2 h-4 w-4" />
              {t("risk.control.reset")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Opt-In Zero-PII Algerian Refuser Shield right inside Risk Control */}
      <SahelShieldPanel canManage />

      <ConfirmDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        title={t("risk.control.reset")}
        description={t("risk.control.resetConfirm")}
        onConfirm={handleReset}
      />
    </div>
  );
}
