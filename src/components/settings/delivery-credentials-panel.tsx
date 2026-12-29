"use client";

import { reauthFailureText } from "@/components/auth/reauth-failure-message";
import { reauthenticateWithPin } from "@/lib/auth/reauthenticate-client";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
} from "lucide-react";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/hooks/use-i18n";
import { translateServerError } from "@/lib/i18n/translate-server-error";
import { BrandLogo } from "@/components/brand/brand-icons";
import { ProviderHeading } from "@/components/integrations/provider-heading";
import {
  DELIVERY_PROVIDER_TO_INTEGRATION,
  integrationStatus,
  type IntegrationStatus,
} from "@/lib/integrations/certification";
import {
  ECOTRACK_CARRIER_PRESETS,
  YALIDINE_GROUP_PRESETS,
} from "@/lib/integrations/delivery/carrier-presets";
import {
  getSettingsWorkspaceCopy,
  type SettingsWorkspaceLocale,
} from "@/lib/i18n/settings-workspace";

type ProviderId = "yalidine" | "maystro" | "zrexpress" | "ecotrack";
type ProviderStatus = Record<string, boolean>;
type CapabilityCertification = {
  status: string;
  expiresAt: string | null;
  lastCheckedAt: string | null;
  reasonCode: string | null;
  lastErrorCode: string | null;
};

type Certification = {
  provider: string;
  capabilities: {
    connection?: CapabilityCertification;
    fees?: CapabilityCertification;
    booking?: CapabilityCertification;
    tracking?: CapabilityCertification;
  };
};

/** Connection-probe success is not a live booking certification. */
export function deliveryCredentialBadge(input: {
  connectionStatus: string | undefined;
  bookingStatus: string | undefined;
  /** What the registry says about this courier; a stored "certified" only shows once the registry says live. */
  registryStatus: IntegrationStatus;
}): "certified" | "connection_checked" | null {
  if (input.bookingStatus === "certified" && input.registryStatus === "live") return "certified";
  if (input.bookingStatus === "certified" || input.connectionStatus === "certified") return "connection_checked";
  return null;
}

/** Booking that rests on a source review only was never tried with the courier. */
export function deliveryIsExperimental(input: {
  bookingStatus: string | undefined;
}): boolean {
  return input.bookingStatus === "source_reviewed";
}
type ProviderField = {
  key: string;
  label: string;
  labelAr?: string;
  labelFr?: string;
  type?: "text" | "password";
  advanced?: boolean;
};
type ProviderConfig = {
  id: ProviderId;
  credentialRouteId: ProviderId;
  name: string;
  fields: ProviderField[];
};
type ApiBody = {
  ok?: boolean;
  message?: string;
  error?: string;
  code?: string;
  providers?: Record<string, ProviderStatus>;
  certifications?: Certification[];
};

const PROVIDERS: ProviderConfig[] = [
  {
    id: "yalidine",
    credentialRouteId: "yalidine",
    name: "Yalidine / Guepex",
    fields: [
      { key: "apiId", label: "API ID", labelAr: "معرّف API (API ID)", labelFr: "ID API" },
      { key: "apiToken", label: "API Token", labelAr: "رمز الوصول (API Token)", labelFr: "Jeton API" },
      { key: "carrierName", label: "Courier brand", labelAr: "اسم الشركة", labelFr: "Nom du transporteur", type: "text", advanced: true },
      { key: "apiBaseUrl", label: "API Base URL", labelAr: "رابط API (يُملأ تلقائياً)", labelFr: "URL API (automatique)", type: "text", advanced: true },
    ],
  },
  {
    id: "maystro",
    credentialRouteId: "maystro",
    name: "Maystro Delivery",
    fields: [{ key: "apiToken", label: "API Token", labelAr: "رمز الوصول (API Token)", labelFr: "Jeton API" }],
  },
  {
    id: "zrexpress",
    credentialRouteId: "zrexpress",
    name: "ZR Express",
    fields: [
      // New api.zrexpress.app dialect (FD-061 EX-2): X-Api-Key + X-Tenant.
      { key: "apiToken", label: "API Key (api.zrexpress.app)", labelAr: "مفتاح API (الحساب الجديد)", labelFr: "Clé API (Nouveau ZR)" },
      { key: "tenant", label: "Tenant ID (api.zrexpress.app)", labelAr: "معرّف الحساب (Tenant ID)", labelFr: "Tenant ID (Nouveau ZR)" },
      // Legacy/Procolis dialect (token + key headers).
      { key: "apiId", label: "Token — Procolis (older accounts)", labelAr: "رمز Procolis (الحساب القديم)", labelFr: "Token Procolis (Ancien)", advanced: true },
      { key: "apiKey", label: "Key — Procolis (older accounts)", labelAr: "مفتاح Procolis (الحساب القديم)", labelFr: "Clé Procolis (Ancien)", advanced: true },
    ],
  },
  {
    id: "ecotrack",
    credentialRouteId: "ecotrack",
    name: "NOEST & 30+ DZ Couriers (EcoTrack)",
    fields: [
      { key: "apiToken", label: "API Token", labelAr: "رمز الوصول (API Token)", labelFr: "Jeton API" },
      { key: "userGuid", label: "User GUID (NOEST only)", labelAr: "معرّف المستخدم (NOEST فقط)", labelFr: "User GUID (NOEST)", type: "text" },
      { key: "carrierName", label: "Courier name", labelAr: "اسم الشركة", labelFr: "Nom du transporteur", type: "text", advanced: true },
      { key: "createOrderUrl", label: "Create-order URL", labelAr: "رابط إنشاء الطلبية", labelFr: "URL création colis", type: "text", advanced: true },
      { key: "validateOrderUrl", label: "Validate-order URL (NOEST)", labelAr: "رابط التأكيد (NOEST)", labelFr: "URL validation (NOEST)", type: "text", advanced: true },
      { key: "trackingsUrl", label: "Trackings URL (NOEST)", labelAr: "رابط التتبع", labelFr: "URL suivi", type: "text", advanced: true },
      { key: "feesUrl", label: "Fees URL (NOEST)", labelAr: "رابط الأسعار", labelFr: "URL tarifs", type: "text", advanced: true },
    ],
  },
];

type QuickCourierPick = {
  id: string;
  label: string;
  providerId: ProviderId;
  presetValues: Record<string, string>;
  popular?: boolean;
};

const QUICK_COURIER_PICKS: readonly QuickCourierPick[] = [
  ...YALIDINE_GROUP_PRESETS.map((p) => ({
    id: `yal-${p.id}`,
    label: p.carrierName,
    providerId: "yalidine" as const,
    presetValues: { carrierName: p.carrierName, apiBaseUrl: p.apiBaseUrl },
    popular: p.id === "yalidine" || p.id === "guepex",
  })),
  {
    id: "zrexpress",
    label: "ZR Express",
    providerId: "zrexpress",
    presetValues: {},
    popular: true,
  },
  {
    id: "maystro",
    label: "Maystro Delivery",
    providerId: "maystro",
    presetValues: {},
    popular: true,
  },
  ...ECOTRACK_CARRIER_PRESETS.map((p) => ({
    id: `eco-${p.id}`,
    label: p.carrierName,
    providerId: "ecotrack" as const,
    presetValues: {
      carrierName: p.carrierName,
      createOrderUrl: p.createOrderUrl,
      validateOrderUrl: p.validateOrderUrl ?? "",
      trackingsUrl: p.trackingsUrl ?? "",
      feesUrl: p.feesUrl ?? "",
    },
    popular: p.id === "noest" || p.id === "dhd" || p.id === "anderson" || p.id === "worldexpress",
  })),
];

function requiresReauthentication(response: Response, body: ApiBody): boolean {
  return response.status === 403 && body.code === "REAUTHENTICATION_REQUIRED";
}

export function DeliveryCredentialsPanel() {
  const { t, locale: rawLocale } = useI18n();
  const locale = rawLocale as SettingsWorkspaceLocale;
  const copy = (key: Parameters<typeof getSettingsWorkspaceCopy>[1]) =>
    getSettingsWorkspaceCopy(locale, key);
  const [status, setStatus] = useState<Record<string, ProviderStatus>>({});
  const [certifications, setCertifications] = useState<Record<string, Certification>>({});
  const [state, setState] = useState<"loading" | "ready" | "verification" | "unavailable">("loading");
  const [editing, setEditing] = useState<ProviderId | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [deleteProvider, setDeleteProvider] = useState<ProviderConfig | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pin, setPin] = useState("");
  const [courierSearch, setCourierSearch] = useState("");

  const fieldLabel = (field: ProviderField) =>
    locale === "ar"
      ? (field.labelAr ?? field.label)
      : locale === "fr"
        ? (field.labelFr ?? field.label)
        : field.label;

  const filteredQuickPicks = courierSearch.trim()
    ? QUICK_COURIER_PICKS.filter((item) =>
        item.label.toLowerCase().includes(courierSearch.trim().toLowerCase()),
      ).slice(0, 12)
    : QUICK_COURIER_PICKS.filter((item) => item.popular);

  const load = useCallback(async () => {
    setState("loading");
    try {
      const response = await fetch("/api/delivery/credentials", { cache: "no-store" });
      const body = (await response.json().catch(() => ({}))) as ApiBody;
      if (requiresReauthentication(response, body)) {
        setState("verification");
        return;
      }
      if (!response.ok || !body.providers) throw new Error();
      setStatus(body.providers);
      setCertifications(
        Object.fromEntries((body.certifications ?? []).map((item) => [item.provider, item])),
      );
      setState("ready");
    } catch {
      setState("unavailable");
    }
  }, []);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [load]);

  async function reauthenticate() {
    if (!pin.trim()) return;
    setBusy("reauth");
    try {
      const result = await reauthenticateWithPin(pin);
      if (result.kind !== "ok") {
        setResult({ ok: false, message: reauthFailureText(result, t) });
        return;
      }
      setPin("");
      await load();
    } catch (error) {
      setResult({
        ok: false,
        message: translateServerError(error instanceof Error ? error.message : "", t, copy("unavailableDescription")),
      });
    } finally {
      setBusy(null);
    }
  }

  async function save(provider: ProviderConfig) {
    setBusy(`save:${provider.id}`);
    setResult(null);
    const cleaned = Object.fromEntries(
      Object.entries(values)
        .map(([k, v]) => [k, (v ?? "").trim()] as const)
        .filter(([, v]) => v.length > 0),
    );
    try {
      const response = await fetch("/api/delivery/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: provider.credentialRouteId,
          credentials: cleaned,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as ApiBody;
      if (requiresReauthentication(response, body)) {
        setState("verification");
        return;
      }
      if (!response.ok || !body.ok) throw new Error(body.error ?? t("delivery.failed"));
      setEditing(null);
      setValues({});
      setResult({ ok: true, message: body.message ?? t("delivery.saved") });
      await load();
    } catch (error) {
      setResult({ ok: false, message: translateServerError(error instanceof Error ? error.message : "", t, t("delivery.connectionFailed")) });
    } finally {
      setBusy(null);
    }
  }

  async function certify(provider: ProviderConfig) {
    setBusy(`certify:${provider.id}`);
    setResult(null);
    try {
      const response = await fetch("/api/delivery/test-connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: provider.id, reasonCode: "settings_manual_certification" }),
      });
      const body = (await response.json().catch(() => ({}))) as ApiBody;
      setResult({ ok: response.ok && body.ok === true, message: body.message ?? body.error ?? t("integrations.testFailed") });
      await load();
    } catch {
      setResult({ ok: false, message: t("delivery.connectionFailed") });
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!deleteProvider) return;
    const provider = deleteProvider;
    setDeleteProvider(null);
    setBusy(`delete:${provider.id}`);
    try {
      const response = await fetch(
        `/api/delivery/credentials?provider=${encodeURIComponent(provider.credentialRouteId)}`,
        { method: "DELETE" },
      );
      const body = (await response.json().catch(() => ({}))) as ApiBody;
      if (!response.ok || !body.ok) throw new Error(body.error ?? t("delivery.failed"));
      setResult({ ok: true, message: body.message ?? t("delivery.saved") });
      await load();
    } catch (error) {
      setResult({ ok: false, message: translateServerError(error instanceof Error ? error.message : "", t, t("delivery.connectionFailed")) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Truck className="size-5 text-primary" aria-hidden="true" />
            {t("delivery.providersTitle")}
          </CardTitle>
          <CardDescription>{t("delivery.providersDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {state === "loading" ? <p className="text-sm text-muted-foreground">{copy("loading")}</p> : null}
          {state === "verification" ? (
            <Alert>
              <ShieldCheck className="size-4" aria-hidden="true" />
              <AlertTitle>{copy("verificationRequired")}</AlertTitle>
              <AlertDescription className="mt-2 flex flex-col gap-2 sm:flex-row">
                {/* IA-05: this PIN field had no accessible name at all. */}
                <Input
                  type="password"
                  value={pin}
                  onChange={(event) => setPin(event.target.value)}
                  aria-label={copy("verificationRequired")}
                  autoComplete="current-password"
                />
                <Button onClick={() => void reauthenticate()} disabled={!pin.trim() || busy === "reauth"}>
                  {busy === "reauth" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                  {copy("verify")}
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}
          {state === "unavailable" ? (
            <Alert>
              <AlertTriangle className="size-4" aria-hidden="true" />
              <AlertTitle>{copy("unavailable")}</AlertTitle>
              <AlertDescription>
                {copy("unavailableDescription")}
                <Button className="mt-3" size="sm" variant="outline" onClick={() => void load()}>{copy("retry")}</Button>
              </AlertDescription>
            </Alert>
          ) : null}

          {state === "ready" ? (
            <div className="space-y-2.5 rounded-surface border border-border/70 bg-muted/20 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-foreground">
                  {locale === "ar"
                    ? "إعداد سريع — اختر شركة التوصيل (36+ شركة جزائرية):"
                    : locale === "fr"
                      ? "Configuration rapide — choisissez votre transporteur (36+ réseaux DZ) :"
                      : "Quick setup — pick your courier (36+ Algerian networks):"}
                </p>
                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input
                    type="search"
                    value={courierSearch}
                    onChange={(event) => setCourierSearch(event.target.value)}
                    placeholder={
                      locale === "ar"
                        ? "ابحث عن شركة توصيل..."
                        : locale === "fr"
                          ? "Rechercher un transporteur..."
                          : "Search courier (Guepex, NOEST...)"
                    }
                    aria-label={
                      locale === "ar"
                        ? "البحث عن شركة التوصيل"
                        : locale === "fr"
                          ? "Rechercher un transporteur"
                          : "Search Algerian couriers"
                    }
                    className="h-8 ps-8 text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {filteredQuickPicks.map((pick) => (
                  <Button
                    key={pick.id}
                    type="button"
                    size="sm"
                    variant={
                      editing === pick.providerId &&
                      (!pick.presetValues.carrierName ||
                        values.carrierName === pick.presetValues.carrierName)
                        ? "default"
                        : "outline"
                    }
                    className="text-xs"
                    onClick={() => {
                      setEditing(pick.providerId);
                      setValues(pick.presetValues);
                      setResult(null);
                    }}
                  >
                    {pick.label}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          {state === "ready" ? PROVIDERS.map((provider) => {
            const configured = Object.values(status[provider.id] ?? {}).some(Boolean);
            const capabilities = certifications[provider.id]?.capabilities;
            const certificationBadge = deliveryCredentialBadge({
              registryStatus: integrationStatus(DELIVERY_PROVIDER_TO_INTEGRATION[provider.id]),
              connectionStatus: capabilities?.connection?.status,
              bookingStatus: capabilities?.booking?.status,
            });
            const experimental = deliveryIsExperimental({
              bookingStatus: capabilities?.booking?.status,
            });
            const isEditing = editing === provider.id;
            return (
              <section key={provider.id} className="space-y-2.5 rounded-surface border p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                    <ProviderHeading
                      logo={<BrandLogo id={provider.id} size="md" />}
                      name={provider.name}
                      integration={DELIVERY_PROVIDER_TO_INTEGRATION[provider.id]}
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      {certificationBadge === "certified" ? <Badge variant="success" className="gap-1"><ShieldCheck className="size-3" aria-hidden="true" />{t("delivery.certified")}</Badge> : null}
                      {certificationBadge === "connection_checked" ? <Badge variant="info" className="gap-1"><ShieldCheck className="size-3" aria-hidden="true" />{t("delivery.connectionChecked")}</Badge> : null}
                      {experimental ? <Badge variant="warning">{t("integrations.experimental")}</Badge> : null}
                      <Badge variant={configured ? "success" : "neutral"}>
                        {configured ? t("delivery.configured") : t("delivery.notConfigured")}
                      </Badge>
                    </div>
                  </div>
                  {!isEditing ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => { setEditing(provider.id); setValues({}); setResult(null); }}>
                        {configured ? t("common.edit") : t("delivery.configureButton")}
                      </Button>
                      {configured ? (
                        <Button size="sm" variant="outline" onClick={() => void certify(provider)} disabled={busy !== null}>
                          <ShieldCheck className="size-4" aria-hidden="true" />{t("integrations.testConnection")}
                        </Button>
                      ) : null}
                      {configured ? (
                        <Button size="sm" variant="outline" className="text-destructive" onClick={() => setDeleteProvider(provider)}>
                          <Trash2 className="size-4" aria-hidden="true" />{t("common.delete")}
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                {experimental ? <p className="text-xs text-muted-foreground">{t("integrations.experimentalHint")}</p> : null}

                {isEditing ? (
                  <div className="space-y-3">
                    {provider.id === "yalidine" ? (
                      <div className="space-y-1.5 rounded-control border border-border/60 bg-muted/30 p-3">
                        <p className="text-xs font-medium text-muted-foreground">
                          {locale === "ar"
                            ? "اختر شركة التوصيل (نفس واجهة Yalidine v1):"
                            : locale === "fr"
                              ? "Choisir le transporteur (API Yalidine v1) :"
                              : "Pick carrier preset (Yalidine v1 protocol):"}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {YALIDINE_GROUP_PRESETS.map((preset) => (
                            <Button
                              key={preset.id}
                              type="button"
                              size="sm"
                              variant={values.apiBaseUrl === preset.apiBaseUrl ? "default" : "outline"}
                              onClick={() =>
                                setValues((current) => ({
                                  ...current,
                                  carrierName: preset.carrierName,
                                  apiBaseUrl: preset.apiBaseUrl,
                                }))
                              }
                            >
                              {preset.carrierName}
                            </Button>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {provider.id === "ecotrack" ? (
                      <div className="space-y-1.5 rounded-control border border-border/60 bg-muted/30 p-3">
                        <p className="text-xs font-medium text-muted-foreground">
                          {locale === "ar"
                            ? "اختر شركة التوصيل بنقرة واحدة (32 شركة جزائرية — EcoTrack & NOEST):"
                            : locale === "fr"
                              ? "Préréglage 1 clic (32 transporteurs algériens — EcoTrack & NOEST) :"
                              : "1-click Algerian carrier presets (32 EcoTrack & NOEST networks):"}
                        </p>
                        <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto py-0.5">
                          {ECOTRACK_CARRIER_PRESETS.map((preset) => (
                            <Button
                              key={preset.id}
                              type="button"
                              size="sm"
                              variant={values.carrierName === preset.carrierName ? "default" : "outline"}
                              onClick={() =>
                                setValues((current) => ({
                                  ...current,
                                  carrierName: preset.carrierName,
                                  createOrderUrl: preset.createOrderUrl,
                                  validateOrderUrl: preset.validateOrderUrl ?? "",
                                  trackingsUrl: preset.trackingsUrl ?? "",
                                  feesUrl: preset.feesUrl ?? "",
                                }))
                              }
                            >
                              {preset.carrierName}
                            </Button>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    <div className="grid gap-3 md:grid-cols-2">
                      {provider.fields
                        .filter((field) => !field.advanced)
                        .map((field) => (
                          <div key={field.key} className="space-y-1.5">
                            <Label htmlFor={`${provider.id}-${field.key}`}>{fieldLabel(field)}</Label>
                            <Input
                              id={`${provider.id}-${field.key}`}
                              type={field.type ?? "password"}
                              dir={field.key === "carrierName" ? "auto" : "ltr"}
                              value={values[field.key] ?? ""}
                              onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                              autoComplete="off"
                              spellCheck={false}
                            />
                          </div>
                        ))}
                    </div>

                    {provider.fields.some((field) => field.advanced) ? (
                      <details className="group rounded-control border border-border/60 bg-muted/20 px-3 py-2">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-muted-foreground select-none hover:text-foreground">
                          <span>
                            {locale === "ar"
                              ? "خيارات متقدمة (الروابط واسم الشركة — تُملأ تلقائياً)"
                              : locale === "fr"
                                ? "Options avancées (URLs & nom — pré-remplies automatiquement)"
                                : "Advanced options (URLs & legacy keys — auto-filled by presets)"}
                          </span>
                          <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
                        </summary>
                        <div className="mt-3 grid gap-3 md:grid-cols-2">
                          {provider.fields
                            .filter((field) => field.advanced)
                            .map((field) => (
                              <div key={field.key} className="space-y-1.5">
                                <Label htmlFor={`${provider.id}-${field.key}`}>{fieldLabel(field)}</Label>
                                <Input
                                  id={`${provider.id}-${field.key}`}
                                  type={field.type ?? "password"}
                                  dir={field.key === "carrierName" ? "auto" : "ltr"}
                                  value={values[field.key] ?? ""}
                                  onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                                  autoComplete="off"
                                  spellCheck={false}
                                />
                              </div>
                            ))}
                        </div>
                      </details>
                    ) : null}

                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => void save(provider)} disabled={busy !== null}>
                        <Save className="size-4" aria-hidden="true" />{t("common.save")}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setEditing(null)}>{t("common.cancel")}</Button>
                    </div>
                  </div>
                ) : null}
              </section>
            );
          }) : null}

          {result ? (
            <div role={result.ok ? "status" : "alert"} className={result.ok ? "flex items-center gap-2 rounded-control bg-success-soft p-3 text-sm text-success-ink" : "rounded-control bg-destructive-soft p-3 text-sm text-destructive-ink"}>
              {result.ok ? <CheckCircle2 className="size-4" aria-hidden="true" /> : null}{result.message}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={deleteProvider !== null}
        onOpenChange={(open) => { if (!open) setDeleteProvider(null); }}
        title={t("delivery.confirmDelete", { provider: deleteProvider?.name ?? "" })}
        description={t("delivery.confirmDeleteDesc")}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        destructive
        onConfirm={remove}
      />
    </>
  );
}
