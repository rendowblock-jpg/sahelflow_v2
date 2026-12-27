"use client";

import { useState } from "react";
import { Check, Search } from "lucide-react";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/hooks/use-i18n";
import type { StorefrontPalette } from "@/lib/storefront/storefront-tokens";
import type { StorefrontStudioDraft } from "@/lib/storefront/studio-draft";
import { isStorefrontStyleId, type StorefrontPageMode } from "@/lib/storefront/presentation-types";
import { STOREFRONT_TEMPLATE_PRESETS } from "@/lib/storefront/template-presets";
import { switchStorefrontTemplate } from "@/lib/storefront/theme-normalize";
import { cn, formatDZD } from "@/lib/utils";

import { ColorField, PanelHeader, SegmentedField, TextAreaField, TextField } from "./studio-controls";
import { TemplateGallery } from "./template-gallery";
import { PhotoStateChip } from "./photo-state-chip";
import { studioImageUrl, type StorefrontStudioProduct } from "./studio-types";
import { ProductThumb } from "./product-thumb";

type Commit = (draft: StorefrontStudioDraft) => void;

/** Curated palettes: each passes 4.5:1 for body text and button labels. */
export const STOREFRONT_PALETTES: ReadonlyArray<{ id: string; fallbackLabel?: string } & StorefrontPalette> = [
  { id: "noirGold", fallbackLabel: "Noir Gold", primaryColor: "#D8C39E", accentColor: "#B58E52", backgroundColor: "#09090B", surfaceColor: "#131210", textColor: "#F5F0E6" },
  { id: "rose", primaryColor: "#8F1739", accentColor: "#E5A0B8", backgroundColor: "#FCF8FA", surfaceColor: "#FFFFFF", textColor: "#220B14" },
  { id: "cobalt", fallbackLabel: "Titanium", primaryColor: "#0B0F17", accentColor: "#2563EB", backgroundColor: "#F5F7FA", surfaceColor: "#FFFFFF", textColor: "#0B0F17" },
  { id: "sunset", primaryColor: "#7C3218", accentColor: "#596643", backgroundColor: "#F7F3EC", surfaceColor: "#FFFFFF", textColor: "#1F1915" },
  { id: "crimson", fallbackLabel: "Obsidian Ruby", primaryColor: "#C81E45", accentColor: "#F59E0B", backgroundColor: "#090B10", surfaceColor: "#121620", textColor: "#F8FAFC" },
  { id: "emerald", primaryColor: "#0F172A", accentColor: "#059669", backgroundColor: "#FFFFFF", surfaceColor: "#F8FAFC", textColor: "#0F172A" },
  { id: "ocean", primaryColor: "#0369A1", accentColor: "#22D3EE", backgroundColor: "#F4F8FB", surfaceColor: "#FFFFFF", textColor: "#0F172A" },
  { id: "graphite", primaryColor: "#18181B", accentColor: "#10B981", backgroundColor: "#FAFAFA", surfaceColor: "#FFFFFF", textColor: "#18181B" },
  { id: "night", primaryColor: "#F59E0B", accentColor: "#38BDF8", backgroundColor: "#0B1020", surfaceColor: "#141B2D", textColor: "#F1F5F9" },
];

export function ThemePanel({ draft, commit }: { draft: StorefrontStudioDraft; commit: Commit }) {
  const { t, locale } = useI18n();
  const lang = locale.startsWith("ar") ? "ar" : locale.startsWith("fr") ? "fr" : "en";
  const ui = (ar: string, fr: string, en: string) => (lang === "ar" ? ar : lang === "fr" ? fr : en);
  const theme = draft.theme;
  const patchTheme = (patch: Partial<StorefrontStudioDraft["theme"]>) =>
    commit({ ...draft, theme: { ...theme, ...patch } });
  const option = <T extends string>(value: T) => ({ value, label: t(`storefront.studio.option.${value}`) });
  const activePalette = STOREFRONT_PALETTES.find(
    (palette) =>
      palette.primaryColor === theme.primaryColor.toUpperCase() &&
      palette.backgroundColor === theme.backgroundColor.toUpperCase(),
  )?.id;

  return (
    <div className="space-y-6">
      <section>
        <PanelHeader title={t("storefront.studio.templateTitle")} />
        <TemplateGallery
          value={theme.template}
          onChange={(template) => {
            const currentPreset = STOREFRONT_TEMPLATE_PRESETS[theme.template];
            const nextPreset = STOREFRONT_TEMPLATE_PRESETS[template];
            const keptCustomPrimary =
              currentPreset &&
              theme.primaryColor.toUpperCase() !== currentPreset.primaryColor.toUpperCase();
            const keptCustomAccent =
              currentPreset &&
              theme.accentColor.toUpperCase() !== currentPreset.accentColor.toUpperCase();
            commit({
              ...draft,
              theme: {
                ...switchStorefrontTemplate(theme, template),
                ...nextPreset,
                ...(keptCustomPrimary ? { primaryColor: theme.primaryColor } : {}),
                ...(keptCustomAccent ? { accentColor: theme.accentColor } : {}),
              },
            });
          }}
        />
        {isStorefrontStyleId(theme.template) ? (
          <div className="mt-4 space-y-1.5" data-storefront-mode={theme.mode ?? "landing"}>
            <SegmentedField<StorefrontPageMode>
              label={t("storefront.studio.mode.title")}
              value={theme.mode ?? "landing"}
              options={[
                { value: "landing", label: t("storefront.studio.mode.landing") },
                { value: "store", label: t("storefront.studio.mode.store") },
              ]}
              onChange={(mode) => patchTheme({ mode })}
            />
            <p className="text-caption leading-4 text-muted-foreground">
              {t(theme.mode === "store" ? "storefront.studio.mode.storeHint" : "storefront.studio.mode.landingHint")}
            </p>
            <p className="text-caption leading-4 text-muted-foreground">{t("storefront.studio.mode.previewNote")}</p>
          </div>
        ) : null}
      </section>

      <section className="space-y-4 border-t pt-5">
        <PanelHeader title={t("storefront.studio.brandTitle")} />
        <TextField label={t("storefront.builder.shopName")} value={draft.name} maxLength={100} onChange={(name) => commit({ ...draft, name })} />
        <TextAreaField label={t("storefront.builder.description")} value={draft.description} maxLength={500} onChange={(description) => commit({ ...draft, description })} />
      </section>

      <section className="space-y-4 border-t pt-5">
        <PanelHeader title={t("storefront.studio.paletteTitle")} />
        <div>
          <p className="mb-2 text-body-sm font-medium">{t("storefront.studio.palettes")}</p>
          <div className="grid grid-cols-3 gap-2">
            {STOREFRONT_PALETTES.map((palette) => (
              <button
                key={palette.id}
                type="button"
                aria-pressed={activePalette === palette.id}
                data-studio-palette={palette.id}
                onClick={() =>
                  patchTheme({
                    primaryColor: palette.primaryColor,
                    accentColor: palette.accentColor,
                    backgroundColor: palette.backgroundColor,
                    surfaceColor: palette.surfaceColor,
                    textColor: palette.textColor,
                  })
                }
                className={cn(
                  "relative rounded-control border p-1.5 text-start outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  activePalette === palette.id ? "border-primary ring-1 ring-primary" : "hover:border-primary/40",
                )}
              >
                <span className="flex h-7 overflow-hidden rounded-[6px]" style={{ background: palette.backgroundColor }} aria-hidden="true">
                  <span className="w-1/2" style={{ background: palette.primaryColor }} />
                  <span className="w-1/4" style={{ background: palette.accentColor }} />
                  <span className="w-1/4" style={{ background: palette.surfaceColor }} />
                </span>
                <span className="mt-1 block truncate text-caption font-medium">
                  {t(`storefront.studio.palette.${palette.id}`)}
                </span>
                {activePalette === palette.id ? (
                  <Check className="absolute end-1 top-1 size-3.5 rounded-full bg-primary p-0.5 text-primary-foreground" aria-hidden="true" />
                ) : null}
              </button>
            ))}
          </div>
        </div>
        <details className="rounded-control border border-border/80 bg-muted/20 p-2.5">
          <summary className="cursor-pointer select-none text-caption font-semibold text-foreground">
            {ui("تخصيص متقدم للألوان", "Couleurs personnalisées", "Custom brand colors")}
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <ColorField label={t("storefront.studio.color.primary")} value={theme.primaryColor} onChange={(primaryColor) => patchTheme({ primaryColor })} contrastWith={theme.backgroundColor} />
            <ColorField label={t("storefront.studio.color.accent")} value={theme.accentColor} onChange={(accentColor) => patchTheme({ accentColor })} />
            <ColorField label={t("storefront.studio.color.background")} value={theme.backgroundColor} onChange={(backgroundColor) => patchTheme({ backgroundColor })} />
            <ColorField label={t("storefront.studio.color.surface")} value={theme.surfaceColor} onChange={(surfaceColor) => patchTheme({ surfaceColor })} />
            <div className="col-span-2">
              <ColorField label={t("storefront.studio.color.text")} value={theme.textColor} onChange={(textColor) => patchTheme({ textColor })} contrastWith={theme.backgroundColor} />
            </div>
          </div>
        </details>
      </section>

      <details className="rounded-control border border-border/80 bg-muted/20 p-2.5">
        <summary className="cursor-pointer select-none text-caption font-semibold text-foreground">
          {ui("الشكل والأبعاد المتقدمة", "Formes et espacements avancés", "Advanced shapes & spacing")}
        </summary>
        <div className="mt-3 space-y-4">
          <SegmentedField label={t("storefront.studio.radius")} value={theme.radius} options={[option("soft"), option("rounded"), option("sharp")]} onChange={(radius) => patchTheme({ radius })} />
          <SegmentedField label={t("storefront.studio.density")} value={theme.density} options={[option("airy"), option("balanced"), option("compact")]} onChange={(density) => patchTheme({ density })} />
          <SegmentedField label={t("storefront.studio.cardStyle")} value={theme.catalog.cardStyle} options={[option("minimal"), option("elevated"), option("outlined")]} onChange={(cardStyle) => patchTheme({ catalog: { ...theme.catalog, cardStyle } })} />
          <SegmentedField label={t("storefront.studio.imageRatio")} value={theme.catalog.imageRatio} options={[option("square"), option("portrait"), option("landscape")]} onChange={(imageRatio) => patchTheme({ catalog: { ...theme.catalog, imageRatio } })} />
        </div>
      </details>
    </div>
  );
}

/** The catalog of this store: which active products it sells. */
export function ProductsPanel({
  products,
  selected,
  onChange,
  onSetAll,
}: {
  products: readonly StorefrontStudioProduct[];
  selected: readonly string[];
  onChange: (id: string, selected: boolean) => void;
  onSetAll: (ids: string[]) => void;
}) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLocaleLowerCase();
  const visible = products.filter(
    (product) =>
      !needle ||
      product.name.toLocaleLowerCase().includes(needle) ||
      (product.sku ?? "").toLocaleLowerCase().includes(needle),
  );

  if (products.length === 0) {
    return (
      <div className="space-y-2">
        <PanelHeader title={t("storefront.studio.panels.products")} />
        <p className="text-body-sm text-muted-foreground">{t("storefront.builder.noActiveProducts")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <PanelHeader title={t("storefront.studio.panels.products")} />
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("storefront.studio.searchProducts")} aria-label={t("storefront.studio.searchProducts")} className="ps-9" />
      </div>
      <div className="flex items-center justify-between text-caption">
        <span className="font-medium text-muted-foreground">
          {t("storefront.studio.selectedCount", { count: selected.length })}
        </span>
        <span className="flex gap-3">
          <button type="button" className="font-medium text-primary hover:underline" onClick={() => onSetAll(products.map((product) => product.id))}>
            {t("storefront.studio.selectAll")}
          </button>
          <button type="button" className="font-medium text-muted-foreground hover:text-foreground hover:underline" onClick={() => onSetAll([])}>
            {t("storefront.studio.clearSelection")}
          </button>
        </span>
      </div>
      <p data-testid="products-photo-note" className="text-caption leading-5 text-muted-foreground">
        {t("storefront.studioStates.photos.notHosted")}
      </p>
      {visible.length === 0 ? (
        <p className="py-6 text-center text-body-sm text-muted-foreground">{t("storefront.studio.noProductMatch")}</p>
      ) : (
        <ul className="-mx-1 space-y-0.5">
          {visible.map((product) => {
            const image = studioImageUrl(product.images);
            const checked = selected.includes(product.id);
            return (
              <li key={product.id}>
                <label className={cn("flex cursor-pointer items-center gap-3 rounded-control p-1.5 transition-colors hover:bg-muted", checked && "bg-primary-subtle")}>
                  <Checkbox checked={checked} onCheckedChange={(value) => onChange(product.id, value === true)} aria-label={product.name} />
                  <ProductThumb image={image} />
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate text-body-sm font-medium">{product.name}</span>
                    <span className="block text-caption text-muted-foreground">
                      {formatDZD(product.price, locale)} · {t("storefront.studio.stockCount", { count: product.stock })}
                    </span>
                    <PhotoStateChip productId={product.id} hasImage={image !== null} />
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
