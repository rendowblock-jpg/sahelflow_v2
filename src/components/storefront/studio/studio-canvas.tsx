"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Plus,
  Trash2,
} from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/hooks/use-i18n";
import { isStorefrontStyleId, type StorefrontPageMode } from "@/lib/storefront/presentation-types";
import type { StudioPreviewPageKind } from "@/lib/storefront/preview-renderer";
import { storefrontScheme, storefrontThemeStyle } from "@/lib/storefront/storefront-tokens";
import {
  STOREFRONT_SECTION_TYPES,
  type StorefrontSection,
  type StorefrontSectionType,
} from "@/lib/storefront/studio-sections";
import { cn } from "@/lib/utils";

import { SaharaPreview } from "./sahara-preview";
import { SECTION_ICONS, SECTION_LABEL_KEYS } from "./section-tree";
import type {
  StorefrontStudioDevice,
  StorefrontStudioDraft,
  StorefrontStudioProduct,
} from "./studio-types";

/** Real viewport widths the store is laid out at before scaling to fit. */
const DEVICE_WIDTH: Record<StorefrontStudioDevice, number> = {
  desktop: 1280,
  tablet: 768,
  mobile: 390,
};
const DEVICE_MIN_HEIGHT: Record<StorefrontStudioDevice, number> = {
  desktop: 760,
  tablet: 820,
  mobile: 740,
};
const GUTTER = 36;

export type PreviewLocale = "ar" | "fr" | "en";

/**
 * Unified Store Studio Canvas:
 * Renders the EXACT production Cloudflare Worker storefront engine inside a
 * true isolated <iframe> (via POST /api/storefront/preview) with bidirectional
 * window.postMessage inspection, hover outlines, product navigation, and
 * double-click inline text editing — matching Shopify Online Store 2.0.
 */
export function StudioCanvas({
  draft,
  products,
  device,
  selectedSectionId = null,
  revealSectionId = null,
  previewPage = "home",
  previewProductId = null,
  previewLegalKind = null,
  previewLocale,
  landingImages,
  landingImageGap,
  onInspectSection,
  onMoveSection,
  onDuplicateSection,
  onToggleSection,
  onDeleteSection,
  onAddSection,
  onModeChange,
  onPreviewLocaleChange,
  onNavigateHome,
  onNavigateProduct,
  onNavigateLegal,
  onInlineEdit,
}: {
  draft: StorefrontStudioDraft;
  products: readonly StorefrontStudioProduct[];
  device: StorefrontStudioDevice;
  selectedSectionId?: string | null;
  /** Changes when the selection came from outside the canvas (scroll to it). */
  revealSectionId?: { id: string; nonce: number } | null;
  previewPage?: StudioPreviewPageKind;
  previewProductId?: string | null;
  previewLegalKind?: "terms" | "returns" | "privacy" | null;
  previewLocale?: PreviewLocale;
  landingImages?: readonly { url: string; altText?: string | null }[];
  landingImageGap?: number;
  /** Omit for a read-only preview (sections are not selectable). */
  onInspectSection?: (id: string) => void;
  onMoveSection?: (id: string, direction: -1 | 1) => void;
  onDuplicateSection?: (id: string) => void;
  onToggleSection?: (id: string) => void;
  onDeleteSection?: (id: string) => void;
  onAddSection?: (type: StorefrontSectionType) => void;
  onModeChange?: (mode: StorefrontPageMode) => void;
  onPreviewLocaleChange?: (locale: PreviewLocale) => void;
  onNavigateHome?: () => void;
  onNavigateProduct?: (productId: string) => void;
  onNavigateLegal?: (kind: "terms" | "returns" | "privacy") => void;
  onInlineEdit?: (field: string, value: string) => void;
}) {
  const { t, dir, locale } = useI18n();
  const lang: PreviewLocale = locale.startsWith("ar")
    ? "ar"
    : locale.startsWith("fr")
      ? "fr"
      : "en";
  const activePreviewLocale: PreviewLocale = previewLocale ?? lang;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastScrollYRef = useRef<number>(0);
  const lastRenderedTemplateRef = useRef<string | null>(null);

  const width = DEVICE_WIDTH[device];
  const minHeight = DEVICE_MIN_HEIGHT[device];
  const [availableWidth, setAvailableWidth] = useState(width);
  const [availableHeight, setAvailableHeight] = useState(minHeight);
  const [actualSize, setActualSize] = useState(false);
  const [html, setHtml] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [fallbackMode, setFallbackMode] = useState(false);

  const fitScale = Math.min(1, Math.max(0.28, availableWidth / width));
  const scale = actualSize ? 1 : fitScale;
  const mobile = device === "mobile";

  const sections = draft.theme.builder.composition.sections;
  const selectedIndex = selectedSectionId
    ? sections.findIndex((section) => section.id === selectedSectionId)
    : -1;
  const selectedSection: StorefrontSection | null =
    selectedIndex >= 0 ? (sections[selectedIndex] ?? null) : null;
  const isStyle = isStorefrontStyleId(draft.theme.template);
  const activeMode: StorefrontPageMode = draft.theme.mode ?? "landing";

  const sectionLabels = useMemo(() => {
    const map: Record<string, string> = {};
    for (const type of STOREFRONT_SECTION_TYPES) {
      map[type] = t(SECTION_LABEL_KEYS[type]);
    }
    return map;
  }, [t]);

  // Measure outer canvas pane so desktop/tablet frames scale smoothly and mobile sits 1:1
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const measure = () => {
      setAvailableWidth(Math.max(240, viewport.clientWidth - GUTTER));
      setAvailableHeight(Math.max(540, viewport.clientHeight - (mobile ? 110 : 124)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [mobile]);

  // Fetch true production edge HTML from POST /api/storefront/preview.
  // Pure CSS-token visual tweaks (colors, radius, density, image ratio) are patched
  // at 60fps via postMessage below without tearing down the iframe.
  const structuralDraftKey = useMemo(() => {
    const {
      primaryColor: _p,
      accentColor: _a,
      backgroundColor: _b,
      surfaceColor: _s,
      textColor: _t,
      radius: _r,
      density: _d,
      catalog,
      ...restTheme
    } = draft.theme;
    const { imageRatio: _ir, ...restCatalog } = catalog;
    return JSON.stringify({
      draft: {
        ...draft,
        theme: { ...restTheme, catalog: restCatalog },
      },
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        price: p.price,
        sku: p.sku,
        stock: p.stock,
        images: p.images,
      })),
      locale: activePreviewLocale,
      page: previewPage,
      productId: previewProductId,
      legalKind: previewLegalKind,
      landingImages,
      landingImageGap,
    });
  }, [
    activePreviewLocale,
    draft,
    landingImageGap,
    landingImages,
    previewLegalKind,
    previewPage,
    previewProductId,
    products,
  ]);

  // 60fps instant live-patch for colors, radius, density, ratio & hero copy (zero iframe flash)
  // Guarded so a template switch never patches the incoming palette onto the outgoing template DOM.
  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    const targetOrigin = typeof window !== "undefined" ? window.location.origin : "";
    if (!win || !html || !/^https?:\/\//i.test(targetOrigin)) return;
    if (lastRenderedTemplateRef.current !== draft.theme.template) return;
    const cssVars = storefrontThemeStyle(draft.theme) as Record<string, string>;
    win.postMessage(
      {
        type: "sf-studio:live-patch",
        cssVars,
        radius: draft.theme.radius,
        density: draft.theme.density,
        ratio: draft.theme.catalog.imageRatio,
        scheme: storefrontScheme(draft.theme),
        text: {
          headline: draft.theme.hero.headline,
          body: draft.theme.hero.body,
          ctaLabel: draft.theme.hero.ctaLabel,
          announcement: draft.theme.announcement.text,
        },
      },
      targetOrigin,
    );
  }, [
    draft.theme,
    html,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setRendering(true);
      try {
        const response = await fetch("/api/storefront/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            draft,
            products,
            locale: activePreviewLocale,
            page: previewPage,
            productId: previewProductId,
            legalKind: previewLegalKind,
            selectedSectionId: selectedSection?.id ?? null,
            selectedSectionType: selectedSection?.type ?? null,
            sectionLabels,
            restoreScrollY: lastScrollYRef.current,
            landingImages,
            landingImageGap,
          }),
        });
        if (!response.ok) throw new Error(`Preview HTTP ${response.status}`);
        const data = (await response.json()) as { html?: string };
        if (typeof data.html === "string" && data.html.length > 0) {
          lastRenderedTemplateRef.current = draft.theme.template;
          setHtml(data.html);
          setFallbackMode(false);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        // Graceful fallback in non-server test environments
        setFallbackMode(true);
      } finally {
        if (!controller.signal.aborted) setRendering(false);
      }
    }, html === null ? 0 : 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- structuralDraftKey intentionally excludes pure 60fps CSS-token changes
  }, [structuralDraftKey]);

  // Inject <base href="..."> and host origin so about:srcdoc resolves /_sf/* assets,
  // local /uploads/* photos, and postMessage origin cleanly in Browser & Tauri WebView2.
  const srcDocHtml = useMemo(() => {
    if (!html) return null;
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    if (!origin || !/^https?:\/\//i.test(origin)) return html;
    const safeOrigin = origin.replaceAll('"', "&quot;");
    return html
      .replace("<head>", `<head>\n<base href="${safeOrigin}/">`)
      .replace("<body ", `<body data-sf-host-origin="${safeOrigin}" `);
  }, [html]);

  // Forward section selection / reveal from Host → Iframe without re-rendering HTML
  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    const targetOrigin = typeof window !== "undefined" ? window.location.origin : "";
    if (!win || !/^https?:\/\//i.test(targetOrigin)) return;
    win.postMessage(
      {
        type: "sf-studio:highlight",
        sectionId: selectedSection?.id ?? null,
        sectionType: selectedSection?.type ?? null,
        scroll: Boolean(revealSectionId),
      },
      targetOrigin,
    );
  }, [revealSectionId, selectedSection?.id, selectedSection?.type]);

  // Listen for bidirectional messages from Iframe → Host
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (iframeRef.current && event.source !== iframeRef.current.contentWindow) return;
      if (event.origin !== window.location.origin && event.origin !== "null") return;
      const msg = event.data as Record<string, unknown> | null;
      if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return;

      if (msg.type === "sf-studio:scroll" && typeof msg.scrollY === "number") {
        lastScrollYRef.current = msg.scrollY;
      } else if (msg.type === "sf-studio:select-section") {
        if (!onInspectSection) return;
        const byId =
          typeof msg.sectionId === "string"
            ? sections.find((section) => section.id === msg.sectionId)
            : undefined;
        const byType =
          !byId && typeof msg.sectionType === "string"
            ? sections.find((section) => section.type === msg.sectionType)
            : undefined;
        const match = byId ?? byType;
        if (match) onInspectSection(match.id);
      } else if (msg.type === "sf-studio:navigate-home") {
        lastScrollYRef.current = 0;
        onNavigateHome?.();
      } else if (msg.type === "sf-studio:navigate-product" && typeof msg.productId === "string") {
        lastScrollYRef.current = 0;
        onNavigateProduct?.(msg.productId);
      } else if (
        msg.type === "sf-studio:navigate-legal" &&
        (msg.legalKind === "returns" || msg.legalKind === "terms" || msg.legalKind === "privacy")
      ) {
        lastScrollYRef.current = 0;
        onNavigateLegal?.(msg.legalKind);
      } else if (
        msg.type === "sf-studio:set-locale" &&
        (msg.locale === "ar" || msg.locale === "fr" || msg.locale === "en")
      ) {
        onPreviewLocaleChange?.(msg.locale);
      } else if (
        msg.type === "sf-studio:inline-edit" &&
        typeof msg.field === "string" &&
        typeof msg.value === "string"
      ) {
        onInlineEdit?.(msg.field, msg.value);
      }
    }

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [
    onInlineEdit,
    onInspectSection,
    onNavigateHome,
    onNavigateLegal,
    onNavigateProduct,
    onPreviewLocaleChange,
    sections,
  ]);

  const frameDisplayWidth = Math.round(width * scale);
  const frameInnerHeight = Math.max(minHeight, Math.round(availableHeight / scale));
  const frameOuterHeight = Math.round(frameInnerHeight * scale);

  const addressSuffix =
    previewPage === "product" && previewProductId
      ? `/p/${previewProductId}`
      : previewPage === "legal"
        ? `/legal/${previewLegalKind ?? "returns"}`
        : previewPage === "landing-page"
          ? "/lp/offer"
          : "";

  return (
    <div
      ref={viewportRef}
      data-studio-canvas={device}
      className={cn(
        "absolute inset-0 flex flex-col overflow-y-auto bg-muted/50 bg-[radial-gradient(var(--border)_1px,transparent_1px)] [background-size:16px_16px]",
        actualSize ? "overflow-x-auto" : "overflow-x-hidden",
      )}
      style={{ ["--sf-studio-outline" as string]: "var(--ring)" }}
    >
      {/* Floating direct-manipulation bar for the selected section */}
      {onInspectSection && selectedSection ? (
        <div
          data-studio-canvas-toolbar="true"
          className="sticky top-2.5 z-20 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] items-center gap-1 rounded-full border border-border/80 bg-background/95 px-2 py-1 shadow-(--elevation-3) backdrop-blur-md"
        >
          {(() => {
            const Icon = SECTION_ICONS[selectedSection.type];
            return (
              <span className="inline-flex items-center gap-1.5 px-2 text-xs font-semibold text-foreground">
                <Icon className="size-3.5 text-primary" aria-hidden="true" />
                <span className="max-w-36 truncate">
                  {t(SECTION_LABEL_KEYS[selectedSection.type])}
                </span>
              </span>
            );
          })()}

          <span className="h-4 w-px bg-border" aria-hidden="true" />

          {onMoveSection ? (
            <>
              <CanvasToolButton
                label={t("storefront.studio.moveUp")}
                disabled={selectedIndex <= 0}
                onClick={() => onMoveSection(selectedSection.id, -1)}
              >
                <ChevronUp />
              </CanvasToolButton>
              <CanvasToolButton
                label={t("storefront.studio.moveDown")}
                disabled={selectedIndex >= sections.length - 1}
                onClick={() => onMoveSection(selectedSection.id, 1)}
              >
                <ChevronDown />
              </CanvasToolButton>
            </>
          ) : null}

          {onDuplicateSection ? (
            <CanvasToolButton
              label={t("storefront.studio.duplicateSection")}
              onClick={() => onDuplicateSection(selectedSection.id)}
            >
              <Copy />
            </CanvasToolButton>
          ) : null}

          {onToggleSection ? (
            <CanvasToolButton
              label={t(
                selectedSection.enabled
                  ? "storefront.studio.hideSection"
                  : "storefront.studio.showSection",
              )}
              onClick={() => onToggleSection(selectedSection.id)}
            >
              {selectedSection.enabled ? <Eye /> : <EyeOff />}
            </CanvasToolButton>
          ) : null}

          {onDeleteSection ? (
            <CanvasToolButton
              label={t("storefront.studio.deleteSection")}
              disabled={sections.length <= 1}
              destructive
              onClick={() => onDeleteSection(selectedSection.id)}
            >
              <Trash2 />
            </CanvasToolButton>
          ) : null}

          {onAddSection ? (
            <>
              <span className="h-4 w-px bg-border" aria-hidden="true" />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={
                      lang === "ar"
                        ? "إدراج قسم جديد"
                        : lang === "fr"
                          ? "Insérer une section"
                          : "Insert section"
                    }
                    title={
                      lang === "ar"
                        ? "إدراج قسم جديد"
                        : lang === "fr"
                          ? "Insérer une section"
                          : "Insert section"
                    }
                    className="inline-flex size-7 items-center justify-center rounded-full bg-primary-subtle text-primary-ink outline-none transition-colors hover:bg-primary-soft focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="center" sideOffset={8} className="max-h-72 min-w-52 overflow-y-auto">
                  {STOREFRONT_SECTION_TYPES.map((type) => {
                    const Icon = SECTION_ICONS[type];
                    return (
                      <DropdownMenuItem
                        key={type}
                        onSelect={() => onAddSection(type)}
                        className="gap-2.5"
                      >
                        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                        {t(SECTION_LABEL_KEYS[type])}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : null}
        </div>
      ) : null}

      {/* Viewport shell */}
      <div className="flex-1 pb-14 pt-3" style={{ paddingInline: GUTTER / 2 }}>
        <div
          className="mx-auto transition-[width] duration-200 ease-out"
          style={{ width: frameDisplayWidth }}
        >
          <div
            className={cn(
              "overflow-hidden bg-background shadow-(--elevation-3) ring-1 ring-border",
              mobile ? "rounded-[34px] ring-[7px] ring-foreground/85" : "rounded-surface",
            )}
          >
            {mobile ? (
              <div className="flex h-7 items-center justify-center bg-background" aria-hidden="true">
                <span className="h-1.5 w-16 rounded-full bg-foreground/20" />
              </div>
            ) : (
              <div
                className="flex h-9 items-center gap-3 border-b bg-muted/60 px-3"
                aria-hidden="true"
              >
                <span className="flex gap-1.5">
                  <span className="size-2.5 rounded-full bg-foreground/15" />
                  <span className="size-2.5 rounded-full bg-foreground/15" />
                  <span className="size-2.5 rounded-full bg-foreground/15" />
                </span>
                <span
                  dir="ltr"
                  className="mx-auto flex h-6 min-w-0 max-w-md flex-1 items-center justify-center gap-1.5 truncate rounded-full bg-background px-3 text-caption text-muted-foreground"
                >
                  <Lock className="size-3 shrink-0" />
                  <span className="truncate">
                    {`shop.sahelflow.com/${draft.slug}${addressSuffix}`}
                  </span>
                </span>
                <span className="flex w-12 items-center justify-end">
                  {rendering ? (
                    <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
                  ) : null}
                </span>
              </div>
            )}

            <div
              data-studio-page="true"
              aria-label={t("storefront.studio.preview")}
              className="relative overflow-hidden max-sm:[&_a]:pointer-events-none max-sm:[&_button]:pointer-events-none max-sm:[&_input]:pointer-events-none max-sm:[&_select]:pointer-events-none max-sm:[&_textarea]:pointer-events-none"
              style={{ height: fallbackMode ? undefined : frameOuterHeight }}
            >
              {fallbackMode ? (
                <div
                  style={{
                    width,
                    transform: scale === 1 ? undefined : `scale(${scale})`,
                    transformOrigin: dir === "rtl" ? "top right" : "top left",
                  }}
                >
                  <SaharaPreview
                    draft={draft}
                    products={products}
                    selectedSectionId={selectedSectionId}
                    onInspectSection={onInspectSection}
                  />
                </div>
              ) : srcDocHtml ? (
                <iframe
                  ref={iframeRef}
                  data-studio-frame="true"
                  sandbox="allow-scripts allow-same-origin"
                  title={t("storefront.studio.preview")}
                  srcDoc={srcDocHtml}
                  className="absolute top-0 start-0 border-0 bg-background"
                  style={{
                    width,
                    height: frameInnerHeight,
                    transform: scale === 1 ? undefined : `scale(${scale})`,
                    transformOrigin: dir === "rtl" ? "top right" : "top left",
                  }}
                />
              ) : (
                <div className="flex h-full min-h-[520px] items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>{t("common.loading")}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Floating bottom viewport status, buyer locale & landing/store mode pill */}
      {onInspectSection ? (
        <div className="pointer-events-none sticky bottom-3 z-20 flex justify-center px-3">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-full border border-border/80 bg-background/95 px-2.5 py-1 text-xs shadow-(--elevation-2) backdrop-blur-md">
            {isStyle && onModeChange ? (
              <>
                <div className="inline-flex rounded-full bg-muted/60 p-0.5">
                  {(["landing", "store"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        lastScrollYRef.current = 0;
                        onModeChange(mode);
                      }}
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                        activeMode === mode
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t(
                        mode === "landing"
                          ? "storefront.studio.mode.landing"
                          : "storefront.studio.mode.store",
                      )}
                    </button>
                  ))}
                </div>
                <span className="h-3.5 w-px bg-border" aria-hidden="true" />
              </>
            ) : null}

            {onPreviewLocaleChange ? (
              <>
                <div className="inline-flex rounded-full bg-muted/60 p-0.5" role="group" aria-label={t("storefront.language.label")}>
                  {(["ar", "fr", "en"] as const).map((code) => (
                    <button
                      key={code}
                      type="button"
                      aria-pressed={activePreviewLocale === code}
                      onClick={() => onPreviewLocaleChange(code)}
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase transition-colors",
                        activePreviewLocale === code
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {code}
                    </button>
                  ))}
                </div>
                <span className="h-3.5 w-px bg-border" aria-hidden="true" />
              </>
            ) : null}

            <span dir="ltr" className="px-1 font-mono text-[11px] tabular-nums text-muted-foreground">
              {`${width}px · ${Math.round(scale * 100)}%`}
            </span>
            {fitScale < 0.99 ? (
              <button
                type="button"
                onClick={() => setActualSize((value) => !value)}
                title={
                  actualSize
                    ? lang === "ar"
                      ? "ملاءمة الشاشة"
                      : lang === "fr"
                        ? "Ajuster à l'écran"
                        : "Fit to screen"
                    : "100%"
                }
                className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {actualSize ? (
                  <Minimize2 className="size-3" aria-hidden="true" />
                ) : (
                  <Maximize2 className="size-3" aria-hidden="true" />
                )}
                <span>
                  {actualSize
                    ? lang === "ar"
                      ? "ملاءمة"
                      : lang === "fr"
                        ? "Ajuster"
                        : "Fit"
                    : "100%"}
                </span>
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CanvasToolButton({
  label,
  disabled,
  destructive = false,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  destructive?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex size-7 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30 [&_svg]:size-3.5",
        destructive
          ? "text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
