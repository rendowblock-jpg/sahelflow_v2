"use client";

import {
  photoFailureRetryable,
  publishStatusView,
  activeWaitsForPublish,
  publishedActiveBaseline,
  saveThenPublish,
  withPhotoNote,
  type PublishPhase,
  type SaveOutcome,
} from "@/components/storefront/studio/publish-flow";
import { photoFailureText, photoPublishNote } from "@/components/storefront/studio/photo-state-chip";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  StudioRequestError,
  publishFailureMessage,
  studioFailureReason,
  topSheetToClose,
} from "@/components/storefront/studio/studio-feedback";
import { UnsavedChangesGuard } from "@/components/storefront/studio/unsaved-changes-guard";
import { usePhoneViewport, useUltrawideViewport } from "@/components/storefront/studio/use-phone-viewport";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

import { useI18n } from "@/hooks/use-i18n";
import type { StorefrontStudioConfig } from "@/lib/storefront/service";
import {
  addStorefrontSection,
  createStorefrontStudioDraft,
  studioThemeForWire,
  deleteStorefrontSection,
  duplicateStorefrontSection,
  moveStorefrontSection,
  reorderStorefrontSection,
  storefrontDraftFingerprint,
  toggleStorefrontSection,
  type StorefrontStudioDraft,
} from "@/lib/storefront/studio-draft";
import {
  commitStorefrontStudioHistory,
  createStorefrontStudioHistory,
  redoStorefrontStudioHistory,
  undoStorefrontStudioHistory,
} from "@/lib/storefront/studio-history";
import { storefrontStudioDraftSchema } from "@/lib/storefront/studio-schema";
import { cn } from "@/lib/utils";

import { SectionInspector } from "./section-inspector";
import { SectionTree } from "./section-tree";
import { StudioCanvas, type PreviewLocale } from "./studio-canvas";
import { PanelHeader } from "./studio-controls";
import { ProductsPanel, ThemePanel } from "./studio-design-panels";
import { StudioRail, type StudioPanel } from "./studio-rail";
import { legalPublishBlock } from "@/lib/storefront/studio-legal";
import { offersPublishBlock, saleItemsFromStudioProducts } from "@/lib/storefront/studio-offers";
import { StudioOffersPanel } from "./studio-offers-panel";
import { CheckoutPanel, ContactPanel, LegalPanel, SeoPanel, TrackingPanel } from "./studio-settings-panels";
import { StudioTopBar, type StudioReadinessItem, type StudioSaveState } from "./studio-top-bar";
import type { StorefrontStudioDevice, StorefrontStudioProduct } from "./studio-types";

type SerializedConfig = Omit<
  StorefrontStudioConfig,
  "createdAt" | "updatedAt" | "draftUpdatedAt" | "liveUpdatedAt"
> & {
  createdAt: string;
  updatedAt: string;
  draftUpdatedAt: string | null;
  liveUpdatedAt: string;
};

type Notice = { tone: "info" | "success" | "warning"; text: string };

/**
 * Storefront Studio: a three-pane editor (panels · live canvas · inspector).
 * Every edit is an undoable history step, autosaved as a private draft with
 * compare-and-set versioning; buyers only see it after an explicit Publish.
 */
export function StorefrontStudio({
  config,
  products,
}: {
  config: StorefrontStudioConfig;
  products: StorefrontStudioProduct[];
}) {
  const { t, dir, locale } = useI18n();
  const initialDraft = useMemo(() => createStorefrontStudioDraft(config), [config]);
  const [history, setHistory] = useState(() => createStorefrontStudioHistory(initialDraft));
  const [device, setDevice] = useState<StorefrontStudioDevice>("desktop");
  const [previewPage, setPreviewPage] = useState<"home" | "product" | "legal">("home");
  const [previewProductId, setPreviewProductId] = useState<string | null>(
    initialDraft.selectedProductIds[0] ?? products[0]?.id ?? null,
  );
  const [previewLegalKind, setPreviewLegalKind] = useState<"returns" | "terms" | "privacy">("returns");
  const [previewLocale, setPreviewLocale] = useState<PreviewLocale>(() =>
    locale.startsWith("ar") ? "ar" : locale.startsWith("fr") ? "fr" : "en",
  );
  const [panel, setPanel] = useState<StudioPanel>("sections");
  // null = no choice yet: a phone starts with the panel sheet closed so the canvas comes first.
  const [panelChoice, setPanelCollapsed] = useState<boolean | null>(null);
  const isPhone = usePhoneViewport();
  const isUltrawide = useUltrawideViewport();
  const panelCollapsed = panelChoice ?? isPhone;
  // null = default (docked open on >=2xl ultrawide, closed drawer on <2xl laptops so live canvas gets ~80% width).
  const [inspectorChoice, setInspectorOpen] = useState<boolean | null>(null);
  const inspectorOpen = inspectorChoice === true;
  const inspectorHiddenOnDesktop = inspectorChoice === false;
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(
    initialDraft.theme.builder.composition.sections[0]?.id ?? null,
  );
  const [reveal, setReveal] = useState<{ id: string; nonce: number } | null>(null);
  const [savedFingerprint, setSavedFingerprint] = useState(() => storefrontDraftFingerprint(initialDraft));
  const [version, setVersion] = useState<string | null>(() =>
    config.draftUpdatedAt ? dateIso(config.draftUpdatedAt) : null,
  );
  const [saveState, setSaveState] = useState<StudioSaveState>("saved");
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saveReason, setSaveReason] = useState<string | null>(null);
  const [conflict, setConflict] = useState<SerializedConfig | null>(null);
  const requestSequence = useRef(0);

  const draft = history.present;
  const fingerprint = storefrontDraftFingerprint(draft);
  const dirty = fingerprint !== savedFingerprint;
  const sections = draft.theme.builder.composition.sections;
  const selectedSection = sections.find((section) => section.id === selectedSectionId) ?? null;
  const setMessage = useCallback(
    (text: string | null, tone: Notice["tone"] = "info") => setNotice(text ? { tone, text } : null),
    [],
  );

  const commitDraft = useCallback((next: StorefrontStudioDraft) => {
    setHistory((current) =>
      storefrontDraftFingerprint(current.present) === storefrontDraftFingerprint(next)
        ? current
        : commitStorefrontStudioHistory(current, next),
    );
    setNotice(null);
    setSaveState((current) => (current === "conflict" || current === "saving" ? current : "pending"));
  }, []);

  const persist = useCallback(
    async (candidate: StorefrontStudioDraft, manual = false): Promise<SaveOutcome> => {
      const parsed = storefrontStudioDraftSchema.safeParse(candidate);
      if (!parsed.success) {
        const invalid = parsed.error.issues[0]?.message ?? t("storefront.studio.validationFailed");
        setSaveState("error");
        setSaveReason(invalid);
        setMessage(invalid, "warning");
        return { ok: false, reason: invalid };
      }

      const sequence = ++requestSequence.current;
      setSaveState("saving");
      if (manual) setMessage(t("storefront.studio.savingDraft"));

      try {
        const response = await fetch(`/api/storefront/config/${encodeURIComponent(config.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            expectedDraftUpdatedAt: version,
            name: parsed.data.name,
            slug: parsed.data.slug,
            description: parsed.data.description || null,
            theme: studioThemeForWire(parsed.data),
            productIds: parsed.data.selectedProductIds,
            isActive: parsed.data.isActive,
          }),
        });
        const body = (await response.json()) as { error?: string; config?: SerializedConfig };

        if (sequence !== requestSequence.current) {
          return { ok: false, reason: t("storefront.studioStates.publish.saveSuperseded") };
        }
        if (response.status === 409 && body.config) {
          setConflict(body.config);
          setSaveState("conflict");
          setMessage(t("storefront.studio.newerDraft"), "warning");
          return { ok: false, reason: t("storefront.studio.newerDraft") };
        }
        if (!response.ok || !body.config) {
          throw new StudioRequestError(response.status, body.error ?? null);
        }

        setVersion(body.config.draftUpdatedAt);
        setSavedFingerprint(storefrontDraftFingerprint(candidate));
        setSavedAt(new Date());
        setSaveState("saved");
        setSaveReason(null);
        if (manual) setMessage(t("storefront.studio.draftSaved"), "success");
        const savedVersion = body.config.draftUpdatedAt;
        return savedVersion
          ? { ok: true, version: savedVersion }
          : { ok: false, reason: t("storefront.studioStates.failure.serverRefused") };
      } catch (error) {
        const reason = studioFailureReason(error, t).reason;
        if (sequence !== requestSequence.current) {
          return { ok: false, reason: t("storefront.studioStates.publish.saveSuperseded") };
        }
        setSaveState("error");
        setSaveReason(reason);
        setMessage(t("storefront.studio.localDraftRetained"), "warning");
        return { ok: false, reason };
      }
    },
    [config.id, setMessage, t, version],
  );

  // What the online store shows (null = unknown): the switch changes it only at Publish.
  const [publishedActive, setPublishedActive] = useState<boolean | null>(() =>
    publishedActiveBaseline({ hasSavedDraft: config.draftUpdatedAt !== null, isActive: config.isActive }),
  );
  const [publishPhase, setPublishPhase] = useState<PublishPhase>({ phase: "idle" });
  const publishBusy = publishPhase.phase === "saving" || publishPhase.phase === "publishing";
  const publishingRef = useRef(false);

  // One click: unsaved edits are saved first, then the saved version is released.
  const publish = useCallback(async () => {
    if (publishingRef.current) return;
    // A store going live needs legal texts the seller has read; the panel opens with the reason.
    const legalBlock = draft.isActive ? legalPublishBlock(draft.legal) : null;
    if (legalBlock) {
      setPanel("legal");
      setPanelCollapsed(false);
      setMessage(t(legalBlock.messageKey), "warning");
      return;
    }
    const offersBlock = draft.isActive
      ? offersPublishBlock(draft.offers, saleItemsFromStudioProducts(products, draft.selectedProductIds))
      : null;
    if (offersBlock) {
      setPanel("offers");
      setPanelCollapsed(false);
      setMessage(t(offersBlock.messageKey), "warning");
      return;
    }
    if (draft.isActive && draft.theme.builder.shippingRules.length === 0) {
      setPanel("checkout");
      setPanelCollapsed(false);
      setMessage(t("storefront.studio.shippingEmpty"), "warning");
      return;
    }
    if (saveState === "saving" || saveState === "conflict") {
      setMessage(t("storefront.studio.saveBeforePublishing"), "warning");
      return;
    }

    publishingRef.current = true;
    setMessage(null);
    setPublishPhase({ phase: dirty ? "saving" : "publishing" });
    try {
      const plan = await saveThenPublish({
        dirty,
        version,
        save: () => persist(draft),
        release: async (releaseVersion) => {
          setPublishPhase({ phase: "publishing" });
          const response = await fetch(`/api/storefront/config/${encodeURIComponent(config.id)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              expectedDraftUpdatedAt: releaseVersion,
              locale: locale.startsWith("fr") ? "fr" : locale.startsWith("en") ? "en" : "ar",
            }),
          });
          const body = (await response.json()) as {
            error?: string;
            code?: string;
            config?: SerializedConfig;
            hostedRelease?: { status?: string; releaseId?: string; photos?: { onlyHere: number; missing?: number } | null };
          };
          if (response.status === 409 && body.config) return { kind: "conflict" as const, config: body.config };
          if (!response.ok) {
            // A photo that could not be hosted stops the publish; the server sends its code in `code`, `error` is English text.
            const photoText = photoFailureText(body.code, t);
            if (photoText && body.code) return { kind: "photo-failed" as const, code: body.code, text: photoText };
            throw new StudioRequestError(response.status, body.error ?? null);
          }
          return { kind: "ok" as const, hostedRelease: body.hostedRelease };
        },
      });

      if (plan.kind === "blocked") {
        setPublishPhase({
          phase: "failed",
          text: t("storefront.studioStates.publish.blockedBySave", { reason: plan.reason }),
        });
        return;
      }
      if (plan.kind === "no-draft") {
        setPublishPhase({ phase: "failed", text: t("storefront.studio.saveBeforePublishing") });
        return;
      }
      if (plan.value.kind === "conflict") {
        setConflict(plan.value.config);
        setVersion(plan.value.config.draftUpdatedAt);
        setSaveState("conflict");
        setMessage(t("storefront.studio.newerDraft"), "warning");
        setPublishPhase({ phase: "failed", text: t("storefront.studio.newerDraft") });
        return;
      }
      if (plan.value.kind === "photo-failed") {
        setPublishPhase({ phase: "failed", text: plan.value.text, retry: photoFailureRetryable(plan.value.code) });
        return;
      }

      setSaveReason(null);
      // "Published" only when the hosted service answered with a published release.
      const hostedStatus = plan.value.hostedRelease?.status;
      const published = hostedStatus ? hostedStatus === "published" : draft.isActive;
      setPublishedActive(published);
      setPublishPhase({
        phase: "published",
        text: published
          ? withPhotoNote(
              t("storefront.studioStates.publish.published", {
                version: (plan.value.hostedRelease?.releaseId ?? "—").slice(0, 8),
              }),
              photoPublishNote(plan.value.hostedRelease?.photos, t),
            )
          : t("storefront.inactive"),
      });
    } catch (error) {
      // The draft is saved (by this click or earlier) and untouched: say so.
      setPublishPhase({ phase: "failed", text: publishFailureMessage(studioFailureReason(error, t), t) });
    } finally {
      publishingRef.current = false;
    }
  }, [config.id, dirty, draft, locale, persist, products, saveState, setMessage, t, version]);

  // Autosave: a quiet pause after the last edit writes the private draft.
  useEffect(() => {
    if (!dirty || conflict || publishBusy || saveState === "saving" || saveState === "error") return;
    const timer = window.setTimeout(() => void persist(draft), 900);
    return () => window.clearTimeout(timer);
  }, [conflict, dirty, draft, fingerprint, persist, publishBusy, saveState]);

  // Escape closes the top sheet (inspector first, then the phone panel sheet).
  useEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector('[role="alertdialog"], [role="dialog"]')) return;
      const sheet = topSheetToClose({ inspectorOpen, panelOpen: !panelCollapsed, isPhone });
      if (sheet === "inspector") setInspectorOpen(false);
      else if (sheet === "panel") setPanelCollapsed(true);
    }
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [inspectorOpen, isPhone, panelCollapsed]);

  // Keyboard: Ctrl/⌘+Z undo, Ctrl/⌘+Shift+Z or Ctrl+Y redo, Ctrl/⌘+S save.
  // Inside text fields the browser keeps its own text undo.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === "s") {
        event.preventDefault();
        if (dirty && saveState !== "saving" && saveState !== "conflict") void persist(draft, true);
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        setHistory(undoStorefrontStudioHistory);
      } else if ((key === "z" && event.shiftKey) || key === "y") {
        event.preventDefault();
        setHistory(redoStorefrontStudioHistory);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, draft, persist, saveState]);

  function acceptServerDraft() {
    if (!conflict) return;
    const next = createStorefrontStudioDraft({
      ...conflict,
      createdAt: new Date(conflict.createdAt),
      updatedAt: new Date(conflict.updatedAt),
    });
    setHistory(createStorefrontStudioHistory(next));
    setVersion(conflict.draftUpdatedAt);
    setSavedFingerprint(storefrontDraftFingerprint(next));
    setConflict(null);
    setSaveState("saved");
    setMessage(t("storefront.studio.loadedSavedDraft"), "success");
  }

  function keepLocalDraft() {
    if (!conflict) return;
    setVersion(conflict.draftUpdatedAt);
    setConflict(null);
    setSaveState("error");
    setMessage(t("storefront.studio.confirmOverwrite"), "warning");
  }

  function selectSection(id: string, from: "tree" | "canvas") {
    setSelectedSectionId(id);
    setInspectorOpen(true);
    if (from === "tree") setReveal({ id, nonce: Date.now() });
    else if (panel !== "sections") setPanel("sections");
  }

  function selectPanel(next: StudioPanel) {
    if (next === panel) setPanelCollapsed(!panelCollapsed);
    else {
      setPanel(next);
      setPanelCollapsed(false);
    }
  }

  function generatedEntityId(type = "section") {
    return `${type}-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  }

  const handleInlineEdit = useCallback(
    (field: string, value: string) => {
      if (field === "announcement.text") {
        commitDraft({
          ...draft,
          theme: {
            ...draft.theme,
            announcement: { ...draft.theme.announcement, text: value.slice(0, 160) },
          },
        });
      } else if (field === "hero.headline") {
        commitDraft({
          ...draft,
          theme: {
            ...draft.theme,
            hero: { ...draft.theme.hero, headline: value.slice(0, 140) },
          },
        });
      } else if (field === "hero.eyebrow") {
        commitDraft({
          ...draft,
          theme: {
            ...draft.theme,
            hero: { ...draft.theme.hero, eyebrow: value.slice(0, 80) },
          },
        });
      } else if (field === "hero.body") {
        commitDraft({
          ...draft,
          theme: {
            ...draft.theme,
            hero: { ...draft.theme.hero, body: value.slice(0, 320) },
          },
        });
      } else if (field === "hero.ctaLabel") {
        commitDraft({
          ...draft,
          theme: {
            ...draft.theme,
            hero: { ...draft.theme.hero, ctaLabel: value.slice(0, 60) },
          },
        });
      }
    },
    [commitDraft, draft],
  );

  const selectedProductsList = useMemo(() => {
    const picked = new Set(draft.selectedProductIds);
    const matching = products.filter((p) => picked.has(p.id));
    return matching.length > 0 ? matching : products;
  }, [draft.selectedProductIds, products]);

  const shippingMissing = draft.isActive && draft.theme.builder.shippingRules.length === 0;
  const offersInvalid =
    draft.isActive &&
    offersPublishBlock(draft.offers, saleItemsFromStudioProducts(products, draft.selectedProductIds)) !== null;
  const legalIncomplete = draft.isActive && legalPublishBlock(draft.legal) !== null;
  const lang = locale.startsWith("ar") ? "ar" : locale.startsWith("fr") ? "fr" : "en";
  const ui = (ar: string, fr: string, en: string) =>
    lang === "ar" ? ar : lang === "fr" ? fr : en;

  const readinessItems: StudioReadinessItem[] = [
    {
      id: "products",
      label: ui(
        `المنتجات المختارة (${draft.selectedProductIds.length})`,
        `Produits sélectionnés (${draft.selectedProductIds.length})`,
        `Catalog products (${draft.selectedProductIds.length})`,
      ),
      ok: draft.selectedProductIds.length > 0,
      onFix: () => {
        setPanel("products");
        setPanelCollapsed(false);
      },
    },
    {
      id: "shipping",
      label: ui(
        "تسعيرة التوصيل للولايات",
        "Tarifs de livraison wilayas",
        "Wilaya delivery tariffs",
      ),
      ok: !shippingMissing,
      onFix: () => {
        setPanel("checkout");
        setPanelCollapsed(false);
      },
    },
    {
      id: "offers",
      label: ui("عروض الكمية والباقات", "Offres par quantité", "Quantity bundle offers"),
      ok: !offersInvalid,
      onFix: () => {
        setPanel("offers");
        setPanelCollapsed(false);
      },
    },
    {
      id: "legal",
      label: ui(
        "السياسات القانونية والاستبدال",
        "Mentions légales et retours",
        "Legal & return policy reviewed",
      ),
      ok: !legalIncomplete,
      onFix: () => {
        setPanel("legal");
        setPanelCollapsed(false);
      },
    },
  ];

  return (
    <div
      data-storefront-studio="v2"
      className="flex h-full min-h-0 flex-col overflow-hidden bg-background"
      dir={dir}
    >
      <StudioTopBar
        storefrontId={config.id}
        draft={draft}
        liveSlug={config.slug}
        device={device}
        onDevice={setDevice}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        onUndo={() => setHistory(undoStorefrontStudioHistory)}
        onRedo={() => setHistory(redoStorefrontStudioHistory)}
        saveState={saveState}
        saveReason={saveReason}
        dirty={dirty}
        savedAt={savedAt}
        onActiveChange={(isActive) => commitDraft({ ...draft, isActive })}
        onValidate={() => {
          const result = storefrontStudioDraftSchema.safeParse(draft);
          setMessage(
            result.success
              ? t("storefront.studio.validDraft")
              : result.error.issues[0]?.message ?? t("storefront.studio.validationFailed"),
            result.success ? "success" : "warning",
          );
        }}
        onSave={() => void persist(draft, true)}
        onPublish={() => void publish()}
        publishDisabled={publishBusy || (!dirty && !version) || saveState === "saving" || saveState === "conflict"}
        publishing={publishBusy}
        publishLine={publishStatusView(publishPhase, t)}
        activeWaitsForPublish={activeWaitsForPublish({ published: publishedActive, current: draft.isActive })}
        inspectorOpen={inspectorOpen || (inspectorChoice === null && isUltrawide)}
        onToggleInspector={() =>
          setInspectorOpen((current) =>
            current === null ? !isUltrawide : !current,
          )
        }
        previewPage={previewPage}
        previewProductId={previewProductId}
        previewLegalKind={previewLegalKind}
        previewProducts={selectedProductsList}
        onSelectPreviewPage={(nextPage, options) => {
          setPreviewPage(nextPage);
          if (options?.productId) setPreviewProductId(options.productId);
          if (options?.legalKind) setPreviewLegalKind(options.legalKind);
        }}
        readinessItems={readinessItems}
      />

      {conflict ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 border-b border-warning/30 bg-warning-soft px-4 py-2 text-body-sm"
        >
          <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
          <span className="min-w-0 flex-1">{t("storefront.studio.conflictNotice")}</span>
          <button
            type="button"
            onClick={acceptServerDraft}
            className="h-8 max-sm:h-11 rounded-control border bg-background px-3 font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("storefront.studio.useSavedVersion")}
          </button>
          <button
            type="button"
            onClick={keepLocalDraft}
            className="h-8 max-sm:h-11 rounded-control bg-foreground px-3 font-medium text-background outline-none hover:bg-foreground/90 focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("storefront.studio.keepChanges")}
          </button>
        </div>
      ) : null}

      <div data-studio-body="true" className="relative flex min-h-0 flex-1 max-md:flex-col">
        <aside
          aria-label={t("storefront.studio.sidePanelLabel")}
          className="flex min-h-0 shrink-0 max-md:relative max-md:order-2 max-md:w-full"
          data-studio-panels="true"
        >
          <StudioRail
            panel={panel}
            collapsed={panelCollapsed}
            onSelect={selectPanel}
            badges={{ checkout: shippingMissing, offers: offersInvalid }}
          />
          {panelCollapsed ? null : (
            <div
              data-studio-panel={panel}
              className="w-[260px] shrink-0 min-h-0 overflow-y-auto border-e bg-background px-3 py-4 max-lg:w-[244px] max-md:absolute max-md:inset-x-0 max-md:bottom-full max-md:z-30 max-md:max-h-[60vh] max-md:w-full max-md:border-e-0 max-md:border-t max-md:shadow-(--elevation-3)"
            >
              {/* Guided 3-step quick launch strip (only while draft or missing essentials; auto-vanishes when live & ready) */}
              {!draft.isActive || draft.selectedProductIds.length === 0 || shippingMissing ? (
                <div className="mb-3 space-y-1.5 rounded-surface border border-primary/20 bg-primary/5 p-2.5">
                  <p className="text-[11px] font-semibold text-foreground">
                    {ui("إطلاق سريع لمتجرك (3 خطوات)", "Lancement rapide (3 étapes)", "Quick Launch (3 steps)")}
                  </p>
                  <div className="grid grid-cols-3 gap-1" data-studio-quick-launch="true">
                    <button
                      type="button"
                      onClick={() => setPanel("theme")}
                      className={cn(
                        "flex flex-col items-center justify-center gap-1 rounded-control border px-1 py-1.5 text-[11px] font-medium leading-tight transition-colors",
                        panel === "theme"
                          ? "border-primary bg-background text-foreground"
                          : "border-transparent bg-background/70 text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <CheckCircle2 className="size-3.5 shrink-0 text-success" aria-hidden="true" />
                      <span className="whitespace-nowrap">{ui("التصميم", "Style", "Style")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPanel("products")}
                      className={cn(
                        "flex flex-col items-center justify-center gap-1 rounded-control border px-1 py-1.5 text-[11px] font-medium leading-tight transition-colors",
                        panel === "products"
                          ? "border-primary bg-background text-foreground"
                          : "border-transparent bg-background/70 text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <CheckCircle2
                        className={cn(
                          "size-3.5 shrink-0",
                          draft.selectedProductIds.length > 0 ? "text-success" : "text-muted-foreground/40",
                        )}
                        aria-hidden="true"
                      />
                      <span className="whitespace-nowrap">{ui("المنتجات", "Produits", "Products")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPanel("checkout")}
                      className={cn(
                        "flex flex-col items-center justify-center gap-1 rounded-control border px-1 py-1.5 text-[11px] font-medium leading-tight transition-colors",
                        panel === "checkout"
                          ? "border-primary bg-background text-foreground"
                          : "border-transparent bg-background/70 text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <CheckCircle2
                        className={cn(
                          "size-3.5 shrink-0",
                          !shippingMissing ? "text-success" : "text-muted-foreground/40",
                        )}
                        aria-hidden="true"
                      />
                      <span className="whitespace-nowrap">{ui("التوصيل", "Livraison", "Shipping")}</span>
                    </button>
                  </div>
                </div>
              ) : null}

              {panel === "sections" ? (
                <>
                  <PanelHeader title={t("storefront.studio.panels.sections")} />
                  <SectionTree
                    sections={sections}
                    selected={selectedSectionId}
                    onSelect={(id) => selectSection(id, "tree")}
                    onMove={(id, direction) => commitDraft(moveStorefrontSection(draft, id, direction))}
                    onReorder={(id, targetIndex) => commitDraft(reorderStorefrontSection(draft, id, targetIndex))}
                    onToggle={(id) => commitDraft(toggleStorefrontSection(draft, id))}
                    onDuplicate={(id) => {
                      const nextId = generatedEntityId("section");
                      commitDraft(duplicateStorefrontSection(draft, id, nextId));
                      setSelectedSectionId(nextId);
                    }}
                    onDelete={(id) => {
                      const next = deleteStorefrontSection(draft, id);
                      commitDraft(next);
                      if (selectedSectionId === id) {
                        setSelectedSectionId(next.theme.builder.composition.sections[0]?.id ?? null);
                      }
                    }}
                    onAdd={(type) => {
                      const id = generatedEntityId(type);
                      commitDraft(addStorefrontSection(draft, id, type));
                      selectSection(id, "tree");
                    }}
                  />
                </>
              ) : null}
              {panel === "theme" ? <ThemePanel draft={draft} commit={commitDraft} /> : null}
              {panel === "products" ? (
                <ProductsPanel
                  products={products}
                  selected={draft.selectedProductIds}
                  onChange={(id, selected) =>
                    commitDraft({
                      ...draft,
                      selectedProductIds: selected
                        ? [...new Set([...draft.selectedProductIds, id])]
                        : draft.selectedProductIds.filter((candidate) => candidate !== id),
                    })
                  }
                  onSetAll={(selectedProductIds) => commitDraft({ ...draft, selectedProductIds })}
                />
              ) : null}
              {panel === "offers" ? <StudioOffersPanel draft={draft} products={products} commit={commitDraft} /> : null}
              {panel === "checkout" ? <CheckoutPanel draft={draft} commit={commitDraft} /> : null}
              {panel === "contact" ? <ContactPanel draft={draft} commit={commitDraft} /> : null}
              {panel === "legal" ? <LegalPanel draft={draft} commit={commitDraft} /> : null}
              {panel === "tracking" ? <TrackingPanel draft={draft} commit={commitDraft} /> : null}
              {panel === "seo" ? <SeoPanel draft={draft} commit={commitDraft} /> : null}
            </div>
          )}
        </aside>

        {/* A div, not a main: the dashboard shell already owns the page's one <main>. */}
        <div data-studio-preview="true" className="relative min-h-0 min-w-0 flex-1 overflow-x-hidden max-md:order-1">
          <StudioCanvas
            draft={draft}
            products={products}
            device={device}
            selectedSectionId={selectedSectionId}
            revealSectionId={reveal}
            previewPage={previewPage}
            previewProductId={previewProductId}
            previewLegalKind={previewLegalKind}
            previewLocale={previewLocale}
            onInspectSection={(id) => selectSection(id, "canvas")}
            onMoveSection={(id, direction) => commitDraft(moveStorefrontSection(draft, id, direction))}
            onDuplicateSection={(id) => {
              const nextId = generatedEntityId("section");
              commitDraft(duplicateStorefrontSection(draft, id, nextId));
              setSelectedSectionId(nextId);
            }}
            onToggleSection={(id) => commitDraft(toggleStorefrontSection(draft, id))}
            onDeleteSection={(id) => {
              const next = deleteStorefrontSection(draft, id);
              commitDraft(next);
              if (selectedSectionId === id) {
                setSelectedSectionId(next.theme.builder.composition.sections[0]?.id ?? null);
              }
            }}
            onAddSection={(type) => {
              const id = generatedEntityId(type);
              commitDraft(addStorefrontSection(draft, id, type));
              selectSection(id, "tree");
            }}
            onModeChange={(mode) => commitDraft({ ...draft, theme: { ...draft.theme, mode } })}
            onPreviewLocaleChange={setPreviewLocale}
            onNavigateHome={() => setPreviewPage("home")}
            onNavigateProduct={(productId) => {
              setPreviewProductId(productId);
              setPreviewPage("product");
            }}
            onNavigateLegal={(legalKind) => {
              setPreviewLegalKind(legalKind);
              setPreviewPage("legal");
            }}
            onInlineEdit={handleInlineEdit}
          />
          {notice ? (
            <div
              role="status"
              className={cn(
                "absolute inset-x-0 bottom-4 mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-2.5 rounded-full border bg-background py-1.5 ps-3 pe-1.5 text-body-sm shadow-(--elevation-3)",
                notice.tone === "warning" && "border-warning/40",
              )}
            >
              {notice.tone === "success" ? (
                <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
              ) : notice.tone === "warning" ? (
                <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
              ) : (
                <Info className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              <span className="min-w-0">{notice.text}</span>
              <button
                type="button"
                aria-label={t("common.close")}
                onClick={() => setNotice(null)}
                className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>

        <aside
          aria-label={t("storefront.studio.inspector")}
          data-studio-inspector="true"
          className={cn(
            "min-h-0 w-[308px] shrink-0 overflow-y-auto border-s bg-background p-4",
            "max-2xl:absolute max-2xl:inset-y-0 max-2xl:end-0 max-2xl:z-20 max-2xl:shadow-(--elevation-3)",
            "max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:max-h-[70%] max-md:w-full max-md:border-s-0 max-md:border-t",
            inspectorHiddenOnDesktop ? "hidden" : !inspectorOpen && "max-2xl:hidden",
          )}
        >
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => setInspectorOpen(false)}
            className="float-end -me-1 -mt-1 flex size-8 max-md:size-11 items-center justify-center rounded-control text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
          <SectionInspector
            draft={draft}
            selectedSection={selectedSection}
            commit={commitDraft}
            createId={generatedEntityId}
            products={products}
          />
        </aside>
      </div>
      <UnsavedChangesGuard dirty={dirty} />
    </div>
  );
}

function dateIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}
