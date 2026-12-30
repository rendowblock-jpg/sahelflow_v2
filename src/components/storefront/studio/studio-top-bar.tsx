"use client";

import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  FileStack,
  History,
  Home,
  Loader2,
  Monitor,
  MoreHorizontal,
  Package,
  Redo2,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Tablet,
  Undo2,
  UploadCloud,
} from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { saveStatusText } from "@/components/storefront/studio/studio-feedback";
import { useI18n } from "@/hooks/use-i18n";
import type { StudioPreviewPageKind } from "@/lib/storefront/preview-renderer";
import type { StorefrontStudioDraft } from "@/lib/storefront/studio-draft";
import { cn, DZ_CLOCK, intlLocale } from "@/lib/utils";

import type { StorefrontStudioDevice, StorefrontStudioProduct } from "./studio-types";

export interface StudioReadinessItem {
  id: string;
  label: string;
  ok: boolean;
  onFix: () => void;
}

const TOGGLE_HINT_ID = "studio-toggle-hint";

export type StudioSaveState = "saved" | "pending" | "saving" | "error" | "conflict";

const DEVICES: ReadonlyArray<{ id: StorefrontStudioDevice; icon: typeof Monitor }> = [
  { id: "desktop", icon: Monitor },
  { id: "tablet", icon: Tablet },
  { id: "mobile", icon: Smartphone },
];

/**
 * The Studio's single command bar: where you are, what the buyer can see,
 * how the draft is doing, and the one primary action (Publish).
 */
export function StudioTopBar({
  storefrontId,
  draft,
  liveSlug,
  device,
  onDevice,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  saveState,
  saveReason = null,
  dirty,
  savedAt,
  onActiveChange,
  onValidate,
  onSave,
  onPublish,
  publishDisabled,
  publishing,
  publishLine,
  activeWaitsForPublish = false,
  inspectorOpen,
  onToggleInspector,
  previewPage = "home",
  previewProductId = null,
  previewLegalKind = "returns",
  previewProducts = [],
  onSelectPreviewPage,
  readinessItems = [],
}: {
  storefrontId: string;
  draft: StorefrontStudioDraft;
  liveSlug: string;
  device: StorefrontStudioDevice;
  onDevice: (device: StorefrontStudioDevice) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  saveState: StudioSaveState;
  saveReason?: string | null;
  dirty: boolean;
  savedAt: Date | null;
  onActiveChange: (active: boolean) => void;
  onValidate: () => void;
  onSave: () => void;
  onPublish: () => void;
  publishDisabled: boolean;
  publishing: boolean;
  publishLine: { text: string; role: "status" | "alert"; retry?: boolean } | null;
  /** The active/paused switch differs from what is online (or that is unknown). */
  activeWaitsForPublish?: boolean;
  inspectorOpen?: boolean;
  onToggleInspector?: () => void;
  previewPage?: StudioPreviewPageKind;
  previewProductId?: string | null;
  previewLegalKind?: "returns" | "terms" | "privacy";
  previewProducts?: readonly StorefrontStudioProduct[];
  onSelectPreviewPage?: (
    page: "home" | "product" | "legal",
    options?: { productId?: string; legalKind?: "returns" | "terms" | "privacy" },
  ) => void;
  readinessItems?: readonly StudioReadinessItem[];
}) {
  const { t, locale } = useI18n();
  const lang = locale.startsWith("ar") ? "ar" : locale.startsWith("fr") ? "fr" : "en";
  const ui = (ar: string, fr: string, en: string) =>
    lang === "ar" ? ar : lang === "fr" ? fr : en;
  const storeHref = `/storefront/${encodeURIComponent(liveSlug)}`;
  const activeProduct = previewProducts.find((p) => p.id === previewProductId) ?? previewProducts[0];
  const currentPageLabel =
    previewPage === "product"
      ? activeProduct
        ? `${ui("منتج", "Produit", "Product")}: ${activeProduct.name}`
        : ui("صفحة المنتج والطلب", "Page produit COD", "Product & COD Page")
      : previewPage === "legal"
        ? previewLegalKind === "terms"
          ? ui("الشروط والأحكام", "Conditions générales", "Terms")
          : previewLegalKind === "privacy"
            ? ui("الخصوصية", "Confidentialité", "Privacy")
            : ui("سياسة الاستبدال", "Retours & échanges", "Returns Policy")
        : ui("الرئيسية", "Accueil", "Store Home");
  const readyPassed = readinessItems.filter((item) => item.ok).length;
  const allReady = readinessItems.length > 0 && readyPassed === readinessItems.length;

  return (
    <header
      data-studio-top-bar="true"
      className="flex h-14 shrink-0 items-center gap-2 border-b bg-background px-2 sm:px-3"
    >
      <Link
        href="/storefronts"
        aria-label={t("storefront.builder.back")}
        title={t("storefront.builder.back")}
        className="flex size-9 max-sm:size-11 shrink-0 items-center justify-center rounded-control text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="size-4 icon-rtl-flip" aria-hidden="true" />
      </Link>
      <div className="h-6 w-px shrink-0 bg-border" aria-hidden="true" />

      <div className="min-w-0 flex-1 ps-1">
        <p dir="auto" className="truncate text-body-sm font-semibold leading-5">
          {draft.name || t("storefront.studio.storeFallback")}
        </p>
        <p className="flex min-w-0 items-center gap-1.5 text-caption leading-4 text-muted-foreground">
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              draft.isActive ? "bg-success" : "bg-muted-foreground/50",
            )}
            aria-hidden="true"
          />
          <span className="shrink-0">
            {draft.isActive ? t("storefront.studioStates.toggle.on") : t("storefront.studioStates.toggle.off")}
          </span>
          {activeWaitsForPublish ? (
            <span id={TOGGLE_HINT_ID} data-testid="studio-toggle-hint" className="min-w-0 truncate">
              {t("storefront.studioStates.toggle.appliesOnPublish")}
            </span>
          ) : null}
          <span className="truncate max-sm:hidden" dir="ltr">
            {`shop.sahelflow.com/${draft.slug}`}
          </span>
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 max-md:hidden">
        {onSelectPreviewPage ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                data-studio-page-switcher="true"
                aria-label={ui("تبديل الصفحة المعروضة", "Changer de page", "Switch preview page")}
                className="flex h-8 max-w-40 items-center gap-1.5 rounded-control border bg-muted/40 px-2.5 text-caption font-medium text-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              >
                {previewPage === "product" ? (
                  <Package className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                ) : previewPage === "legal" ? (
                  <Scale className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                ) : (
                  <Home className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                )}
                <span dir="auto" className="truncate">
                  {currentPageLabel}
                </span>
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="w-60">
              <DropdownMenuLabel className="text-[11px] font-semibold text-muted-foreground">
                {ui("صفحات المتجر", "Pages de la boutique", "Store pages")}
              </DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => onSelectPreviewPage("home")}>
                <Home className="size-4 text-muted-foreground" aria-hidden="true" />
                <span className="flex-1">{ui("الرئيسية", "Page d'accueil", "Store Home")}</span>
                {previewPage === "home" ? <CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" /> : null}
              </DropdownMenuItem>
              {previewProducts.length > 0 ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-[11px] font-semibold text-muted-foreground">
                    {ui("صفحات المنتجات والطلب COD", "Pages produit & COD", "Product & COD pages")}
                  </DropdownMenuLabel>
                  {previewProducts.slice(0, 6).map((product) => {
                    const isCurrent =
                      previewPage === "product" &&
                      (previewProductId === product.id || (!previewProductId && product.id === activeProduct?.id));
                    return (
                      <DropdownMenuItem
                        key={product.id}
                        onSelect={() => onSelectPreviewPage("product", { productId: product.id })}
                      >
                        <Package className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span dir="auto" className="flex-1 truncate">
                          {product.name}
                        </span>
                        {isCurrent ? <CheckCircle2 className="size-3.5 shrink-0 text-primary" aria-hidden="true" /> : null}
                      </DropdownMenuItem>
                    );
                  })}
                </>
              ) : (
                <DropdownMenuItem onSelect={() => onSelectPreviewPage("product")}>
                  <Package className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span className="flex-1">{ui("صفحة المنتج والطلب", "Page produit COD", "Product & COD Page")}</span>
                  {previewPage === "product" ? <CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" /> : null}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-[11px] font-semibold text-muted-foreground">
                {ui("الصفحات القانونية", "Pages légales", "Legal pages")}
              </DropdownMenuLabel>
              {(
                [
                  ["returns", ui("سياسة الاستبدال والاسترجاع", "Retours & échanges", "Returns Policy")],
                  ["terms", ui("الشروط والأحكام", "Conditions de vente", "Terms of Sale")],
                  ["privacy", ui("سياسة الخصوصية", "Confidentialité", "Privacy Policy")],
                ] as const
              ).map(([kind, label]) => (
                <DropdownMenuItem
                  key={kind}
                  onSelect={() => onSelectPreviewPage("legal", { legalKind: kind })}
                >
                  <Scale className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span className="flex-1">{label}</span>
                  {previewPage === "legal" && previewLegalKind === kind ? (
                    <CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" />
                  ) : null}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href="/storefronts?tab=landing">
                  <FileStack className="size-4 text-primary" aria-hidden="true" />
                  <span>{t("storefronts.tabs.landing")}</span>
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}

        <div
          role="radiogroup"
          aria-label={t("storefront.studio.previewDevice")}
          className="flex shrink-0 rounded-control border bg-muted/40 p-0.5"
        >
          {DEVICES.map(({ id, icon: Icon }) => (
            <Tooltip key={id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  role="radio"
                  aria-checked={device === id}
                  aria-label={t(`storefront.studio.device.${id}`)}
                  onClick={() => onDevice(id)}
                  className={cn(
                    "flex h-7 w-8 items-center justify-center rounded-[calc(var(--radius-control)-2px)] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    device === id
                      ? "bg-background text-foreground shadow-(--elevation-1)"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent>{t(`storefront.studio.device.${id}`)}</TooltipContent>
            </Tooltip>
          ))}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-1.5">
        <div className="flex items-center max-sm:hidden">
          <IconAction label={t("storefront.studio.undo")} shortcut="Ctrl+Z" disabled={!canUndo} onClick={onUndo}>
            <Undo2 />
          </IconAction>
          <IconAction label={t("storefront.studio.redo")} shortcut="Ctrl+Shift+Z" disabled={!canRedo} onClick={onRedo}>
            <Redo2 />
          </IconAction>
        </div>

        <SaveStatus state={saveState} dirty={dirty} savedAt={savedAt} reason={saveReason} onRetry={onSave} />

        <Tooltip>
          <TooltipTrigger asChild>
            <label className="flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-control border px-2 text-caption font-medium max-lg:hidden">
              <Switch
                checked={draft.isActive}
                onCheckedChange={onActiveChange}
                aria-label={t("storefront.studio.visibleToBuyers")}
                aria-describedby={activeWaitsForPublish ? TOGGLE_HINT_ID : undefined}
              />
              <span className="max-2xl:sr-only">{t("storefront.studio.visibleToBuyers")}</span>
            </label>
          </TooltipTrigger>
          <TooltipContent className="2xl:hidden">
            {t("storefront.studio.visibleToBuyers")}
          </TooltipContent>
        </Tooltip>

        {onToggleInspector ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-studio-inspector-toggle="true"
                aria-pressed={Boolean(inspectorOpen)}
                aria-label={t("storefront.studio.inspector")}
                onClick={onToggleInspector}
                className={cn(
                  "flex size-9 max-sm:size-11 shrink-0 items-center justify-center rounded-control border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  inspectorOpen
                    ? "border-primary/40 bg-primary-subtle text-primary-ink"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <SlidersHorizontal className="size-4" aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent>{t("storefront.studio.inspector")}</TooltipContent>
          </Tooltip>
        ) : null}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={t("storefront.list.more")}
              title={t("storefront.list.more")}
              className="flex size-9 max-sm:size-11 shrink-0 items-center justify-center rounded-control border text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            <DropdownMenuItem asChild>
              <a href={storeHref} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-4" aria-hidden="true" />
                {t("storefront.studio.viewStore")}
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/storefronts?tab=landing">
                <FileStack className="size-4" aria-hidden="true" />
                {t("storefronts.tabs.landing")}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href={`/storefronts/${encodeURIComponent(storefrontId)}/history`}>
                <History className="size-4" aria-hidden="true" />
                {t("storefront.list.releases")}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onValidate}>
              <ShieldCheck className="size-4" aria-hidden="true" />
              {t("storefront.studio.validate")}
            </DropdownMenuItem>
            <DropdownMenuItem
              className="lg:hidden"
              onSelect={() => onActiveChange(!draft.isActive)}
            >
              <span
                className={cn(
                  "size-2 rounded-full",
                  draft.isActive ? "bg-success" : "bg-muted-foreground/50",
                )}
                aria-hidden="true"
              />
              {t("storefront.studio.visibleToBuyers")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {readinessItems.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                data-studio-readiness="true"
                aria-label={ui("جاهزية النشر", "Prêt à publier", "Publish readiness")}
                className={cn(
                  "hidden h-9 shrink-0 items-center gap-1.5 rounded-control border px-2.5 text-caption font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring xl:inline-flex",
                  allReady
                    ? "border-success/30 bg-success-soft text-success-ink hover:bg-success-soft/80"
                    : "border-warning/35 bg-warning-soft text-warning-ink hover:bg-warning-soft/80",
                )}
              >
                {allReady ? (
                  <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="tabular-nums">{`${readyPassed}/${readinessItems.length}`}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72 p-1.5">
              <DropdownMenuLabel className="text-xs font-semibold">
                {allReady
                  ? ui("المتجر جاهز للنشر", "Boutique prête à publier", "Store is ready to publish")
                  : ui("خطوات مطلوبة قبل النشر", "Vérifications avant publication", "Pre-flight publish checklist")}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {readinessItems.map((item) => (
                <DropdownMenuItem
                  key={item.id}
                  onSelect={item.onFix}
                  className="flex items-center gap-2 py-2"
                >
                  {item.ok ? (
                    <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="size-4 shrink-0 text-warning" aria-hidden="true" />
                  )}
                  <span className={cn("min-w-0 flex-1 text-xs", item.ok ? "text-muted-foreground" : "font-medium text-foreground")}>
                    {item.label}
                  </span>
                  {!item.ok ? (
                    <span className="shrink-0 text-[11px] font-semibold text-primary">
                      {ui("إصلاح", "Régler", "Fix")}
                    </span>
                  ) : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}

        <button
          type="button"
          disabled={publishDisabled}
          onClick={onPublish}
          data-studio-publish="true"
          aria-busy={publishing}
          className="inline-flex h-9 max-sm:h-11 shrink-0 items-center gap-2 rounded-control bg-primary px-3.5 text-body-sm font-semibold text-primary-foreground outline-none transition-colors hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45"
        >
          <UploadCloud className="size-4" aria-hidden="true" />
          {publishing ? t("storefront.studioStates.publish.publishing") : t("storefront.studio.publish")}
        </button>
        <p
          role={publishLine?.role ?? "status"}
          aria-live={publishLine?.role === "alert" ? undefined : "polite"}
          data-testid="publish-status-line"
          className={cn(
            "max-w-72 text-xs leading-tight",
            publishLine?.role === "alert" ? "text-destructive" : "text-muted-foreground",
            publishLine ? "" : "hidden",
          )}
        >
          {publishLine?.text ?? ""}
        </p>
        {publishLine?.retry ? (
          <button
            type="button"
            data-testid="publish-retry"
            disabled={publishDisabled}
            onClick={onPublish}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-control px-2 text-xs font-medium text-primary underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45"
          >
            {t("storefront.photos.retry")}
          </button>
        ) : null}
      </div>
    </header>
  );
}

function IconAction({
  label,
  shortcut,
  disabled,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-keyshortcuts={shortcut?.replace("Ctrl", "Control")}
          disabled={disabled}
          onClick={onClick}
          className="flex size-9 max-sm:size-11 items-center justify-center rounded-control text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35 [&_svg]:size-4"
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {shortcut ? <span dir="ltr" className="ms-2 opacity-70">{shortcut}</span> : null}
      </TooltipContent>
    </Tooltip>
  );
}

/** Draft durability, in words: autosave state, last save time, or the fault. */
function SaveStatus({
  state,
  dirty,
  savedAt,
  reason,
  onRetry,
}: {
  state: StudioSaveState;
  dirty: boolean;
  savedAt: Date | null;
  reason: string | null;
  onRetry: () => void;
}) {
  const { t, locale } = useI18n();
  const time = savedAt?.toLocaleTimeString(intlLocale(locale), {
    hour: "2-digit",
    minute: "2-digit",
    ...DZ_CLOCK,
  });
  const failed = state === "error" || state === "conflict";
  const label = saveStatusText({ state, dirty, time, reason }, t);
  const Icon = state === "saving" || (dirty && !failed) ? Loader2 : failed ? AlertCircle : CheckCircle2;

  const content = (
    <>
      <Icon
        className={cn("size-3.5 shrink-0", (state === "saving" || (dirty && !failed)) && "animate-spin")}
        aria-hidden="true"
      />
      <span className="truncate max-sm:max-w-24">{label}</span>
    </>
  );

  return state === "error" ? (
    <button
      type="button"
      onClick={onRetry}
      data-studio-save-status={state}
      className="inline-flex h-9 max-sm:h-11 min-w-0 items-center gap-1.5 rounded-control px-2 text-caption font-medium text-destructive outline-none hover:bg-destructive-soft focus-visible:ring-2 focus-visible:ring-ring"
    >
      {content}
    </button>
  ) : (
    <span
      role="status"
      data-studio-save-status={state}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-1 text-caption",
        failed ? "font-medium text-destructive" : "text-muted-foreground",
      )}
    >
      {content}
    </span>
  );
}
