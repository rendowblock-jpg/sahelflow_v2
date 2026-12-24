"use client";

import { FORM_ERROR_ID, describedByFor, isInvalid, useFocusOnFailure, type FormFailure } from "@/components/auth/form-focus";
import { isWhatsAppReportedConnected } from "@/components/inbox/whatsapp-pairing-state";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  CircleDashed,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Rocket,
  Store,
  Truck,
} from "lucide-react";

import { FlagshipLoopExplainer } from "@/components/onboarding/flagship-loop-explainer";
import {
  OnboardingChecklist,
  type OnboardingChecklistItem,
} from "@/components/onboarding/onboarding-checklist";
import {
  ONBOARDING_FINISH_STEP,
  ONBOARDING_PROGRESS_SETTING_KEY,
  ONBOARDING_STEP_COUNT,
  clampOnboardingStep,
  parseOnboardingProgress,
  serializeOnboardingProgress,
  type OnboardingProgress,
} from "@/components/onboarding/onboarding-progress";
import { OnboardingPairingPanel } from "@/components/onboarding/onboarding-pairing-panel";
import { OnboardingPinNotice } from "@/components/onboarding/onboarding-pin-notice";
import { readSetupFlag } from "@/components/onboarding/onboarding-status-read";
import { OnboardingChatGptOption } from "@/components/onboarding/chatgpt-onboarding-option";
import { AiKeyPanel } from "@/components/settings/ai-key-panel";
import { DeliveryCredentialsPanel } from "@/components/settings/delivery-credentials-panel";
import { WilayaCommuneSelect } from "@/components/shared/wilaya-commune-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/hooks/use-i18n";
import { toast } from "@/lib/toast";
import {
  DZ_PHONE_PLACEHOLDER,
  formatDZPhone,
  isValidDZMobilePhone,
  normalizeDZPhone,
} from "@/lib/validation/phone";
import { SahelFlowMark } from "@/components/brand/sahelflow-mark";
import { Panel } from "@/components/system";
import { cn } from "@/lib/utils";
import wilayasData from "../../../data/wilayas.json";
import { localizeServerMessage } from "@/lib/i18n/localize-server-message";

const WILAYAS = wilayasData as Array<{ code: number | string; name: string; nameAr: string }>;

/**
 * Checklist-driven onboarding wizard (R4-b).
 *
 * New IA (Shopify personalized setup checklist — worklog d7-a):
 *   (1) Shop basics   — name + WilayaCommuneSelect (no free-text wilaya) +
 *                       canonical DZ phone mask (type=tel / dir=ltr).
 *   (2) WhatsApp      — embedded pairing panel (QR + live status), skippable.
 *   (3) Couriers      — embedded settings DeliveryCredentialsPanel: registry
 *                       providers (Yalidine / Maystro / ZR Express / EcoTrack)
 *                       with per-provider credentials + test-connection.
 *   (4) AI key        — embedded settings AiKeyPanel (typed key, test & save,
 *                       consent), skippable.
 *   (5) "You're ready" — completion summary (configured ✓ / skipped ○ with
 *                       settings deep links) + the flagship-loop explainer
 *                       (WhatsApp message → AI extracts → Confirm & ship).
 *
 * Every step is skippable-with-return: the persistent checklist tracks
 * completion DERIVED from real configuration state (settings, WhatsApp
 * status, delivery credentials, Gemini key) and every item links back to its
 * step. Progress (resume step + finished flag) persists through the generic
 * settings API key `onboarding_progress` — the same mechanism as
 * `business_wilaya` — so the checklist survives restarts.
 */
type StepId = "shop" | "whatsapp" | "couriers" | "ai" | "summary";

interface OnboardingWizardProps {
  /** Server-computed capability flags (mirrors the settings workspace). */
  access: {
    aiKey: boolean;
    aiConsent: boolean;
    delivery: boolean;
  };
}

interface SetupStatus {
  shop: boolean;
  whatsapp: boolean;
  couriers: boolean;
  ai: boolean;
}

const JSON_HEADERS = {
  "Content-Type": "application/json",
  "x-requested-with": "sahelflow",
} as const;

export function OnboardingWizard({ access }: OnboardingWizardProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<SetupStatus>({
    shop: false,
    whatsapp: false,
    couriers: false,
    ai: false,
  });
  const [finishedAt, setFinishedAt] = useState<string | null>(null);
  // Safety net only: since the Founder's decision of 3 Nov 2026 the delivery and AI reads never ask for a PIN while signed in.
  const [needsPin, setNeedsPin] = useState(false);
  const prefilledRef = useRef(false);
  // The persisted resume point applies exactly once (initial load) so it can
  // never fight deliberate checklist navigation afterwards.
  const resumedRef = useRef(false);

  // Step 1: Shop basics
  const [businessName, setBusinessName] = useState("");
  const [businessPhone, setBusinessPhone] = useState("");
  // What is wrong on the shop step: the field gets the cursor, aria-invalid and a linked sentence.
  const [shopFailure, setShopFailure] = useState<FormFailure | null>(null);
  useFocusOnFailure(shopFailure, loading);
  const [businessWilaya, setBusinessWilaya] = useState("");
  const [businessCommune, setBusinessCommune] = useState("");

  const phoneInvalid = businessPhone.trim() !== "" && !isValidDZMobilePhone(businessPhone);

  const steps: Array<{ id: StepId; icon: typeof Store; title: string; description: string }> = [
    {
      id: "shop",
      icon: Store,
      title: t("onboarding.shop.title"),
      description: t("onboarding.shop.description"),
    },
    {
      id: "whatsapp",
      icon: MessageCircle,
      title: t("onboarding.connectWhatsApp"),
      description: t("onboarding.connectWhatsAppDesc"),
    },
    {
      id: "couriers",
      icon: Truck,
      title: t("onboarding.couriers.title"),
      description: t("onboarding.couriers.description"),
    },
    {
      id: "ai",
      icon: Bot,
      title: t("onboarding.step2.title"),
      description: t("onboarding.step2.description"),
    },
    {
      id: "summary",
      icon: Rocket,
      title: t("onboarding.youreAllSet"),
      description: t("onboarding.dashboardReady"),
    },
  ];

  /**
   * Best-effort progress persistence via the generic settings API (same
   * mechanism as business_wilaya). The derived checklist keeps working even
   * when this write is unavailable.
   */
  const persistProgress = useCallback(async (progress: OnboardingProgress) => {
    setFinishedAt(progress.finishedAt);
    try {
      await fetch("/api/settings", {
        method: "PUT",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          settings: {
            [ONBOARDING_PROGRESS_SETTING_KEY]:
              serializeOnboardingProgress(progress),
          },
        }),
      });
    } catch {
      // Progress persistence is best-effort — never block onboarding on it.
    }
  }, []);

  /**
   * Derives checklist completion from live configuration truth:
   * settings (profile/wilaya + persisted progress), WhatsApp status,
   * delivery credentials and the Gemini key. Never trusts self-reported
   * "next" clicks.
   */
  const refreshStatus = useCallback(async () => {
    const [settingsResult, whatsappResult, deliveryResult, geminiResult, groqResult] =
      await Promise.allSettled([
        fetch("/api/settings", { cache: "no-store" }),
        fetch("/api/whatsapp/status", { cache: "no-store" }),
        fetch("/api/delivery/credentials", { cache: "no-store" }),
        fetch("/api/secrets/gemini-key", { cache: "no-store" }),
        fetch("/api/secrets/groq-key", { cache: "no-store" }),
      ]);

    let shopConfigured = false;
    let whatsappConnected = false;
    let resume: OnboardingProgress | null = null;

    if (settingsResult.status === "fulfilled" && settingsResult.value.ok) {
      const data = (await settingsResult.value.json().catch(() => ({}))) as {
        settings?: Record<string, string>;
      };
      const settings = data.settings ?? {};
      shopConfigured =
        (settings.profile_name ?? "").trim() !== "" &&
        (settings.business_wilaya ?? "").trim() !== "";
      resume = parseOnboardingProgress(
        settings[ONBOARDING_PROGRESS_SETTING_KEY],
      );

      // Prefill the shop form once from existing configuration so returning
      // sellers never retype their basics.
      if (!prefilledRef.current) {
        prefilledRef.current = true;
        setBusinessName((current) => current || (settings.profile_name ?? ""));
        setBusinessPhone(
          (current) =>
            current || formatDZPhone(settings.profile_phone ?? ""),
        );
        setBusinessWilaya(
          (current) => current || (settings.business_wilaya ?? ""),
        );
        setBusinessCommune(
          (current) => current || (settings.business_commune ?? ""),
        );
      }
    }
    if (whatsappResult.status === "fulfilled" && whatsappResult.value.ok) {
      const data: unknown = await whatsappResult.value.json().catch(() => null);
      whatsappConnected = isWhatsAppReportedConnected(data);
    }
    const [deliveryRead, geminiRead, groqRead] = await Promise.all([
      readSetupFlag(deliveryResult, (data) => {
        const providers = (data as { providers?: Record<string, Record<string, boolean>> }).providers;
        return Object.values(providers ?? {}).some((fields) => Object.values(fields ?? {}).some(Boolean));
      }),
      readSetupFlag(geminiResult, (body) => {
        const data = body as { configured?: unknown };
        return data.configured === true;
      }),
      readSetupFlag(groqResult, (body) => {
        const data = body as { configured?: unknown };
        return data.configured === true;
      }),
    ]);

    const aiKnown = geminiRead.kind === "known" || groqRead.kind === "known";
    const aiConfigured =
      (geminiRead.kind === "known" && geminiRead.value) ||
      (groqRead.kind === "known" && groqRead.value);

    // A read that needs the PIN says nothing about the truth: keep what the checklist knew and ask for the PIN.
    setStatus((current) => ({
      shop: shopConfigured,
      whatsapp: whatsappConnected,
      couriers: deliveryRead.kind === "known" ? deliveryRead.value : current.couriers,
      ai: aiKnown ? aiConfigured : current.ai,
    }));
    setNeedsPin(
      deliveryRead.kind === "needs-pin" ||
        geminiRead.kind === "needs-pin" ||
        groqRead.kind === "needs-pin",
    );

    if (resume) {
      setFinishedAt(resume.finishedAt);
      if (!resumedRef.current) {
        resumedRef.current = true;
        // Apply the persisted resume point only while the seller is still on
        // the initial screen — a deliberate navigation wins over the resume.
        setStep((current) =>
          current === 0 ? clampOnboardingStep(resume.lastStep) : current,
        );
      }
    }
    return { resume };
  }, []);

  // Initial load: derive checklist truth + resume point in one pass.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshStatus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refreshStatus]);

  // Live WhatsApp truth while the pairing step is on screen (the embedded
  // panel polls the sidecar every second).
  const handleConnectedChange = useCallback((connected: boolean) => {
    // The pairing panel reports on every status poll (1s) — keep the state
    // referentially stable unless the connection truth actually flips.
    setStatus((current) =>
      current.whatsapp === connected
        ? current
        : { ...current, whatsapp: connected },
    );
  }, []);

  function goToStep(next: number) {
    // A deliberate navigation always wins over a resume point still loading.
    resumedRef.current = true;
    const clamped = clampOnboardingStep(next);
    setStep(clamped);
    void persistProgress({
      version: 1,
      lastStep: clamped,
      finishedAt,
    });
    if (clamped !== 1) void refreshStatus();
  }

  async function saveShopBasics(): Promise<boolean> {
    setLoading(true);
    try {
      const profileRes = await fetch("/api/profile", {
        method: "PUT",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          name: businessName.trim(),
          // Canonical national digits ("0555123456"); omitted when blank so
          // an untouched field never overwrites an existing phone with "".
          ...(businessPhone.trim()
            ? { phone: normalizeDZPhone(businessPhone) }
            : {}),
        }),
      });
      if (!profileRes.ok) {
        throw new Error(`Profile save failed (${profileRes.status})`);
      }
      if (businessWilaya) {
        const settingRes = await fetch("/api/settings", {
          method: "PUT",
          headers: JSON_HEADERS,
          body: JSON.stringify({
            settings: {
              business_wilaya: businessWilaya,
              ...(businessCommune ? { business_commune: businessCommune } : {}),
            },
          }),
        });
        if (!settingRes.ok) {
          throw new Error(`Settings save failed (${settingRes.status})`);
        }
      }
      return true;
    } catch (err) {
      // AUDIT-5 C3 discipline: surface the failure and DO NOT advance.
      toast.error(
        err instanceof Error ? localizeServerMessage(err.message) : t("onboarding.saveFailed"),
      );
      return false;
    } finally {
      setLoading(false);
    }
  }

  async function nextStep() {
    if (step === 0) {
      if (!businessName.trim()) {
        setShopFailure({ field: "biz-name", message: t("firstRun.onboarding.nameRequired") });
        return;
      }
      if (phoneInvalid) {
        setShopFailure({ field: "biz-phone", message: t("onboarding.phone.invalid") });
        return;
      }
      setShopFailure(null);
      const saved = await saveShopBasics();
      if (!saved) {
        setShopFailure({ field: "biz-name", message: t("onboarding.saveFailed") });
        return;
      }
      await refreshStatus();
      goToStep(1);
      return;
    }
    if (step === 2 || step === 3) {
      // The embedded panels persist their own credentials; re-derive the
      // checklist before moving on so the summary never lies.
      await refreshStatus();
    }
    if (step < ONBOARDING_FINISH_STEP) {
      goToStep(step + 1);
    }
  }

  function skipStep() {
    if (step < ONBOARDING_FINISH_STEP) {
      goToStep(step + 1);
    }
  }

  async function launchDashboard() {
    setLoading(true);
    await persistProgress({
      version: 1,
      lastStep: ONBOARDING_FINISH_STEP,
      finishedAt: new Date().toISOString(),
    });
    toast.success(t("onboarding.complete"));
    router.push("/dashboard");
    router.refresh();
  }

  const checklistItems: OnboardingChecklistItem[] = [
    { id: "shop", step: 0, done: status.shop },
    { id: "whatsapp", step: 1, done: status.whatsapp },
    { id: "couriers", step: 2, done: status.couriers },
    { id: "ai", step: 3, done: status.ai },
  ];

  const doneCount = checklistItems.filter((item) => item.done).length;
  const allDone = doneCount === checklistItems.length;
  const onSummary = step === ONBOARDING_FINISH_STEP;
  const currentStepMeta = steps[step];
  const headerTitle = onSummary
    ? allDone
      ? t("onboarding.youreAllSet")
      : t("onboarding.summary.partialTitle")
    : currentStepMeta?.title;
  const headerDescription = onSummary
    ? allDone
      ? t("onboarding.summary.allDoneBody")
      : t("onboarding.summary.partialBody", {
          left: checklistItems.length - doneCount,
          total: checklistItems.length,
        })
    : currentStepMeta?.description;

  const selectedWilaya = WILAYAS.find((entry) => entry.name === businessWilaya);
  const previewWilaya = selectedWilaya
    ? `${String(selectedWilaya.code).padStart(2, "0")} · ${
        locale === "ar" ? selectedWilaya.nameAr || selectedWilaya.name : selectedWilaya.name
      }`
    : null;

  const summaryRows: Array<{
    id: OnboardingChecklistItem["id"];
    label: string;
    done: boolean;
    href: string;
    actionLabel: string;
  }> = [
    {
      id: "shop",
      label: t("onboarding.shop.title"),
      done: status.shop,
      href: "#",
      actionLabel: t("common.edit"),
    },
    {
      id: "whatsapp",
      label: t("onboarding.connectWhatsApp"),
      done: status.whatsapp,
      href: "/inbox",
      actionLabel: t("onboarding.summary.openInbox"),
    },
    {
      id: "couriers",
      label: t("onboarding.couriers.title"),
      done: status.couriers,
      href: "/settings?group=connections",
      actionLabel: t("onboarding.summary.openSettings"),
    },
    {
      id: "ai",
      label: t("onboarding.steps.ai"),
      done: status.ai,
      href: "/settings?group=intelligence",
      actionLabel: t("onboarding.summary.openSettings"),
    },
  ];

  return (
    <div
      data-onboarding-wizard="v2"
      data-sf-entry=""
      className="min-h-full bg-surface-0"
    >
      <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 pt-6 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:pt-10">
        <div className="min-w-0 space-y-4 lg:col-span-4">
          {needsPin ? <OnboardingPinNotice onConfirmed={refreshStatus} /> : null}
          <OnboardingChecklist
            items={checklistItems}
            currentStep={step}
            finished={finishedAt != null}
            onSelectStep={(target) => goToStep(target)}
            onSelectFinish={() => goToStep(ONBOARDING_FINISH_STEP)}
          />
        </div>

        <section className="flex min-w-0 flex-col lg:col-span-8">
          <div key={step} data-sf-entry-reveal="" className="flex-1 space-y-6">
            {/* Step header */}
            <header className="space-y-4">
              <p className="text-caption font-medium text-primary">
                {onSummary
                  ? t("onboarding.eyebrow")
                  : `${t("onboarding.eyebrow")} · ${t("onboarding.stepOf", {
                      step: step + 1,
                      total: ONBOARDING_STEP_COUNT,
                    })}`}
              </p>
              <div className="space-y-2">
                <h1 className="text-title-1 text-foreground">{headerTitle}</h1>
                <p className="max-w-2xl text-body text-muted-foreground">
                  {headerDescription}
                </p>
              </div>
              <div className="flex gap-1.5" aria-hidden="true">
                {checklistItems.map((item) => (
                  <span
                    key={item.id}
                    className={cn(
                      "h-1 flex-1 rounded-full transition-colors duration-300",
                      item.done
                        ? "bg-success"
                        : item.step === step
                          ? "bg-primary"
                          : "bg-border",
                    )}
                  />
                ))}
              </div>
            </header>

            {step === 0 && (
              <Panel data-onboarding-step="shop" flush className="grid md:grid-cols-5">
                <div className="space-y-5 p-5 sm:p-6 md:col-span-3">
                  <div className="space-y-2">
                    <Label htmlFor="biz-name">{t("onboarding.business.name")}</Label>
                    <Input
                      id="biz-name"
                      value={businessName}
                      onChange={(e) => {
                        setBusinessName(e.target.value);
                        if (shopFailure?.field === "biz-name") setShopFailure(null);
                      }}
                      placeholder={t("onboarding.storeNamePlaceholder")}
                      autoComplete="organization"
                      aria-invalid={isInvalid(shopFailure, "biz-name")}
                      aria-describedby={describedByFor(shopFailure, "biz-name")}
                    />
                    {shopFailure?.field === "biz-name" ? (
                      <p id={FORM_ERROR_ID} role="alert" className="text-caption text-destructive">
                        {shopFailure.message}
                      </p>
                    ) : null}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="biz-phone">{t("onboarding.business.phone")}</Label>
                    {/* Canonical DZ phone field (audit d6 #1): digits are LTR
                        technical content — type=tel + dir=ltr keep the mask
                        stable inside the Arabic RTL layout. */}
                    <Input
                      id="biz-phone"
                      type="tel"
                      inputMode="tel"
                      dir="ltr"
                      autoComplete="tel-national"
                      className="text-start"
                      value={businessPhone}
                      onChange={(e) => {
                        setBusinessPhone(formatDZPhone(e.target.value));
                        if (shopFailure?.field === "biz-phone") setShopFailure(null);
                      }}
                      placeholder={DZ_PHONE_PLACEHOLDER}
                      aria-invalid={phoneInvalid || undefined}
                      aria-describedby={phoneInvalid ? "biz-phone-error" : undefined}
                    />
                    {phoneInvalid ? (
                      <p id="biz-phone-error" role="alert" className="text-caption text-destructive">
                        {t("onboarding.phone.invalid")}
                      </p>
                    ) : null}
                  </div>
                  {/* Localized wilaya/commune pair replaces the old free-text
                      wilaya Input (d5 finding). */}
                  <WilayaCommuneSelect
                    wilaya={businessWilaya}
                    commune={businessCommune}
                    onWilayaChange={setBusinessWilaya}
                    onCommuneChange={setBusinessCommune}
                    wilayaLabel={t("onboarding.business.wilaya")}
                    communeLabel={t("orders.commune")}
                    required
                  />
                </div>

                {/* Live preview of where these basics appear. */}
                <div
                  data-onboarding-shop-preview=""
                  className="flex flex-col gap-3 border-t bg-surface-1 p-5 sm:p-6 md:col-span-2 md:border-s md:border-t-0"
                >
                  <p className="text-caption font-medium text-muted-foreground">
                    {t("onboarding.preview.title")}
                  </p>
                  <div className="rounded-surface border bg-card p-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-caption text-muted-foreground">
                        {t("onboarding.preview.sender")}
                      </span>
                      <SahelFlowMark className="size-5" />
                    </div>
                    <p
                      className={cn(
                        "mt-2 truncate text-title-3",
                        businessName.trim() ? "text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {businessName.trim() || t("onboarding.preview.namePlaceholder")}
                    </p>
                    <div className="mt-3 space-y-1.5 border-t border-dashed pt-3 text-body-sm">
                      <p className="flex items-center gap-2 text-muted-foreground">
                        <Phone className="size-3.5 shrink-0" aria-hidden="true" />
                        <span dir="ltr" className="numeric-value bidi-isolate text-foreground">
                          {businessPhone.trim() || DZ_PHONE_PLACEHOLDER}
                        </span>
                      </p>
                      <p className="flex items-center gap-2 text-muted-foreground">
                        <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                        <span className={previewWilaya ? "text-foreground" : undefined}>
                          {previewWilaya ?? "—"}
                        </span>
                      </p>
                    </div>
                  </div>
                </div>
              </Panel>
            )}

            {step === 1 && (
              <div data-onboarding-step="whatsapp" className="space-y-4">
                <OnboardingPairingPanel onConnectedChange={handleConnectedChange} />
                {status.whatsapp ? <FlagshipLoopExplainer variant="compact" /> : null}
              </div>
            )}

            {step === 2 && (
              <div data-onboarding-step="couriers" className="space-y-4">
                {/* Registry-driven provider list (Yalidine / Maystro / ZR Express
                    / EcoTrack) with credentials + test-connection, reused from
                    the settings integrations surface. */}
                <DeliveryCredentialsPanel />
              </div>
            )}

            {step === 3 && (
              <div data-onboarding-step="ai" className="space-y-4">
                {/* Reuses the settings AI key flow: typed password key,
                    test-and-save validation, consent checkbox, reauth gate. */}
                <AiKeyPanel
                  provider="groq"
                  canManageKey={access.aiKey}
                  canManageConsent={access.aiConsent}
                />
                <AiKeyPanel
                  canManageKey={access.aiKey}
                  canManageConsent={access.aiConsent}
                />
                <OnboardingChatGptOption canManage={access.aiKey} />
              </div>
            )}

            {step === 4 && (
              <div data-onboarding-step="summary" className="space-y-6">
                <section aria-labelledby="onboarding-summary-title" className="space-y-3">
                  <h2 id="onboarding-summary-title" className="text-title-3 text-foreground">
                    {t("onboarding.summary.title")}
                  </h2>
                  <ul className="divide-y divide-border/70 rounded-surface border border-border/80 bg-card">
                    {summaryRows.map((row) => (
                      <li
                        key={row.id}
                        data-onboarding-summary-item={row.id}
                        data-done={row.done}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          {row.done ? (
                            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-success-soft text-success-ink">
                              <CheckCircle2 className="size-4" aria-hidden="true" />
                            </span>
                          ) : (
                            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-1 text-muted-foreground">
                              <CircleDashed className="size-4" aria-hidden="true" />
                            </span>
                          )}
                          <span className="min-w-0">
                            <span className="block text-body-sm font-medium text-foreground">
                              {row.label}
                            </span>
                            <span
                              className={cn(
                                "block text-caption",
                                row.done ? "text-success" : "text-muted-foreground",
                              )}
                            >
                              {row.done
                                ? t("onboarding.status.done")
                                : t("onboarding.summary.skipped")}
                            </span>
                          </span>
                        </span>
                        {row.done && row.id !== "whatsapp" ? null : row.id === "shop" ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => goToStep(0)}
                          >
                            {row.actionLabel}
                          </Button>
                        ) : (
                          <Button asChild variant={row.done ? "ghost" : "outline"} size="sm">
                            <Link href={row.href}>{row.actionLabel}</Link>
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>

                {/* The flagship loop the old wizard never taught. */}
                <FlagshipLoopExplainer variant="full" />
              </div>
            )}
          </div>

          {/* Navigation */}
          <div className="sticky bottom-0 z-10 mt-8 flex items-center justify-between gap-3 border-t bg-surface-0 py-4">
            {step > 0 ? (
              <Button variant="ghost" onClick={() => goToStep(step - 1)}>
                <ArrowLeft className="size-4 icon-rtl-flip" aria-hidden="true" />
                {t("common.back")}
              </Button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              {step < ONBOARDING_FINISH_STEP ? (
                <Button
                  variant="ghost"
                  onClick={skipStep}
                  data-onboarding-skip={steps[step]?.id}
                  className="text-muted-foreground"
                >
                  {t("common.skip")}
                </Button>
              ) : null}
              {step === ONBOARDING_FINISH_STEP ? (
                <Button onClick={() => void launchDashboard()} disabled={loading}>
                  <Rocket className="size-4" aria-hidden="true" />
                  {t("onboarding.launchDashboard")}
                </Button>
              ) : (
                <Button
                  onClick={() => void nextStep()}
                  disabled={loading}
                >
                  {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                  {step === ONBOARDING_FINISH_STEP - 1
                    ? t("onboarding.finish")
                    : t("common.next")}
                  <ArrowRight className="size-4 icon-rtl-flip" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
