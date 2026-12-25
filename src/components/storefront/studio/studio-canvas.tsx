"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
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
const GUTTER = 40;

/**
 * The live page, at the device's true width and scaled to fit, so a desktop
 * layout is judged as a desktop layout (not a squeezed one). Clicking any
 * section selects it and exposes direct canvas manipulation controls.
 */
export function StudioCanvas({
  draft,
  products,
  device,
  selectedSectionId = null,
  revealSectionId = null,
  onInspectSection,
  onMoveSection,
  onDuplicateSection,
  onToggleSection,
  onDeleteSection,
  onAddSection,
  onModeChange,
}: {
  draft: StorefrontStudioDraft;
  products: readonly StorefrontStudioProduct[];
  device: StorefrontStudioDevice;
  selectedSectionId?: string | null;
  /** Changes when the selection came from outside the canvas (scroll to it). */
  revealSectionId?: { id: string; nonce: number } | null;
  /** Omit for a read-only preview (sections are not selectable). */
  onInspectSection?: (id: string) => void;
  onMoveSection?: (id: string, direction: -1 | 1) => void;
  onDuplicateSection?: (id: string) => void;
  onToggleSection?: (id: string) => void;
  onDeleteSection?: (id: string) => void;
  onAddSection?: (type: StorefrontSectionType) => void;
  onModeChange?: (mode: StorefrontPageMode) => void;
}) {
  const { t, dir, locale } = useI18n();
  const lang = locale.startsWith("ar") ? "ar" : locale.startsWith("fr") ? "fr" : "en";
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const width = DEVICE_WIDTH[device];
  const [available, setAvailable] = useState(width);
  const [height, setHeight] = useState(0);
  const [actualSize, setActualSize] = useState(false);
  const fitScale = Math.min(1, Math.max(0.25, available / width));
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

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const page = pageRef.current;
    if (!viewport || !page) return;
    const measure = () => {
      setAvailable(Math.max(0, viewport.clientWidth - GUTTER));
      setHeight(page.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(page);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!revealSectionId) return;
    const target = viewportRef.current?.querySelector<HTMLElement>(
      `[data-studio-section="${CSS.escape(revealSectionId.id)}"]`,
    );
    target?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [revealSectionId]);

  return (
    <div
      ref={viewportRef}
      data-studio-canvas={device}
      className={cn(
        "absolute inset-0 overflow-y-auto bg-muted/50 bg-[radial-gradient(var(--border)_1px,transparent_1px)] [background-size:16px_16px]",
        actualSize ? "overflow-x-auto" : "overflow-x-hidden",
      )}
      style={{ ["--sf-studio-outline" as string]: "var(--ring)" }}
      onClickCapture={(event) => {
        // The page is a preview: links never navigate the Studio away.
        if ((event.target as HTMLElement).closest("a[href]")) event.preventDefault();
      }}
      onSubmitCapture={(event) => event.preventDefault()}
    >
      {/* Floating direct-manipulation bar for the active section */}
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

      <div className="pb-16 pt-4" style={{ paddingInline: GUTTER / 2 }}>
        <div
          className="mx-auto transition-[width] duration-200 ease-out"
          style={{ width: Math.round(width * scale) }}
        >
          <div
            className={cn(
              "overflow-hidden bg-background shadow-(--elevation-3) ring-1 ring-border",
              mobile ? "rounded-[30px] ring-[6px] ring-foreground/85" : "rounded-surface",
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
                  className="mx-auto flex h-6 min-w-0 max-w-sm flex-1 items-center justify-center gap-1.5 truncate rounded-full bg-background px-3 text-caption text-muted-foreground"
                >
                  <Lock className="size-3 shrink-0" />
                  <span className="truncate">sahelflow.app/storefront/{draft.slug}</span>
                </span>
                <span className="w-12" />
              </div>
            )}
            <div
              className="relative overflow-hidden"
              style={{ height: height ? Math.ceil(height * scale) : undefined }}
            >
              <div
                ref={pageRef}
                data-studio-page="true"
                aria-label={t("storefront.studio.preview")}
                className="absolute top-0 start-0 max-sm:[&_a]:pointer-events-none max-sm:[&_button]:pointer-events-none max-sm:[&_input]:pointer-events-none max-sm:[&_select]:pointer-events-none max-sm:[&_textarea]:pointer-events-none"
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
            </div>
          </div>
        </div>
      </div>

      {/* Floating bottom viewport status & quick mode/zoom pill */}
      {onInspectSection ? (
        <div className="pointer-events-none sticky bottom-3 z-20 flex justify-center px-3">
          <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-border/80 bg-background/95 px-2.5 py-1 text-xs shadow-(--elevation-2) backdrop-blur-md">
            {isStyle && onModeChange ? (
              <>
                <div className="inline-flex rounded-full bg-muted/60 p-0.5">
                  {(["landing", "store"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onModeChange(mode)}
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
