"use client";

import { Check } from "lucide-react";

import { useI18n } from "@/hooks/use-i18n";
import type { StorefrontTemplateId } from "@/lib/storefront/presentation-types";
import { cn } from "@/lib/utils";

/**
 * Curated 6 flagship couture storefront styles shown in Store Studio.
 * Legacy saved template IDs remain safely renderable under the hood, while
 * sellers always pick from 6 focused, high-craft brand worlds.
 */
export const CURATED_STUDIO_TEMPLATE_IDS = [
  "noir",
  "bloom",
  "lumen",
  "atelier",
  "pulse",
  "souk",
] as const;

const TEMPLATES: readonly {
  id: (typeof CURATED_STUDIO_TEMPLATE_IDS)[number];
  nameKey: string;
  roleKey: string;
  badgeAr: string;
  badgeFr: string;
  badgeEn: string;
}[] = [
  {
    id: "noir",
    nameKey: "storefront.studio.template.noir",
    roleKey: "storefront.studio.template.noirRole",
    badgeAr: "فخامة وعطور",
    badgeFr: "Luxe & Parfum",
    badgeEn: "Luxury",
  },
  {
    id: "bloom",
    nameKey: "storefront.studio.template.bloom",
    roleKey: "storefront.studio.template.bloomRole",
    badgeAr: "تجميل وعناية",
    badgeFr: "Beauté & Soin",
    badgeEn: "Beauty",
  },
  {
    id: "lumen",
    nameKey: "storefront.studio.template.lumen",
    roleKey: "storefront.studio.template.lumenRole",
    badgeAr: "إلكترونيات",
    badgeFr: "Tech & Gadgets",
    badgeEn: "Tech",
  },
  {
    id: "atelier",
    nameKey: "storefront.studio.template.atelier",
    roleKey: "storefront.studio.template.atelierRole",
    badgeAr: "موضة وحرفي",
    badgeFr: "Mode & Atelier",
    badgeEn: "Editorial",
  },
  {
    id: "pulse",
    nameKey: "storefront.studio.template.pulse",
    roleKey: "storefront.studio.template.pulseRole",
    badgeAr: "إطلاق COD سريع",
    badgeFr: "Drop COD",
    badgeEn: "High-COD",
  },
  {
    id: "souk",
    nameKey: "storefront.studio.template.souk",
    roleKey: "storefront.studio.template.soukRole",
    badgeAr: "متجر متعدد",
    badgeFr: "Catalogue",
    badgeEn: "Catalog",
  },
] as const;

function TemplatePreview({ id }: { id: StorefrontTemplateId }) {
  return (
    <div
      className="relative aspect-[16/10] overflow-hidden rounded-surface border border-border/70 bg-background shadow-inner"
      aria-hidden="true"
    >
      <div className="flex h-4 items-center justify-between border-b border-border/50 bg-card px-2">
        <span className="h-1.5 w-7 rounded-full bg-foreground/55" />
        <span className="flex gap-1">
          <span className="size-1 rounded-full bg-muted-foreground/35" />
          <span className="size-1 rounded-full bg-muted-foreground/35" />
          <span className="size-1 rounded-full bg-primary/70" />
        </span>
      </div>

      {id === "noir" ? (
        <div className="absolute inset-x-0 bottom-0 top-4 bg-[#0d0c0b]">
          <span className="absolute left-1/2 top-2 h-16 w-16 -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(217,199,163,0.45)_0%,rgba(138,118,80,0.2)_42%,transparent_72%)]" />
          <span className="absolute left-1/2 top-3 h-11 w-9 -translate-x-1/2 rounded-sm border border-[#d9c7a3]/45 bg-[#1b1814] shadow-lg" />
          <span className="absolute inset-x-10 bottom-5 h-1.5 rounded-full bg-[#f1ebdf]/85" />
          <span className="absolute left-1/2 bottom-2 h-2.5 w-14 -translate-x-1/2 border border-[#d9c7a3]/80" />
        </div>
      ) : id === "bloom" ? (
        <div className="absolute inset-x-0 bottom-0 top-4 bg-[#fcf6f8]">
          <span className="absolute inset-x-0 top-0 h-[56%] bg-gradient-to-b from-[#1a050d] to-[#260914]" />
          <span className="absolute start-1/2 top-2 h-11 w-9 -translate-x-1/2 rounded-t-full border border-white/25 bg-gradient-to-b from-[#f3b8ca] to-[#9a173e] rtl:translate-x-1/2" />
          <span className="absolute inset-x-9 bottom-4 h-1.5 rounded-full bg-[#220b14]/75" />
          <span className="absolute inset-x-12 bottom-1.5 h-2 rounded-full bg-[#9a173e]" />
        </div>
      ) : id === "lumen" ? (
        <div className="absolute inset-x-0 bottom-0 top-4 bg-[#f4f6f8] p-2">
          <div className="grid h-full grid-cols-2 gap-2">
            <div className="rounded-sm border border-[#0e1114]/15 bg-white p-1.5 shadow-xs">
              <span className="block h-full w-full rounded-[2px] bg-gradient-to-br from-[#0e1114] to-[#29323c]" />
            </div>
            <div className="flex flex-col justify-center gap-1.5">
              <span className="h-1.5 w-8 bg-[#d93a0b]" />
              <span className="h-1.5 w-full bg-[#0e1114]/70" />
              <span className="h-1 w-4/5 bg-[#0e1114]/25" />
              <span className="mt-1 h-2.5 w-12 bg-[#0e1114]" />
            </div>
          </div>
        </div>
      ) : id === "atelier" ? (
        <div className="absolute inset-x-0 bottom-0 top-4 bg-[#f3eadc]">
          <span className="absolute start-3 top-2.5 h-12 w-10 rotate-[-4deg] rounded-sm border-2 border-white bg-[#a9461f]/85 shadow-sm" />
          <span className="absolute start-12 top-4 h-12 w-12 rotate-[4deg] rounded-sm border-2 border-white bg-[#5e6b3a]/75 shadow-sm" />
          <span className="absolute end-3 top-3 size-6 rounded-full border-2 border-[#a9461f] bg-[#f3eadc]" />
          <span className="absolute inset-x-3 bottom-2.5 h-1.5 rounded-full bg-[#2a1f18]/75" />
        </div>
      ) : id === "pulse" ? (
        <div className="absolute inset-x-0 bottom-0 top-4 bg-[#ddf93a]">
          <span className="absolute inset-x-0 top-0 h-2.5 bg-[#0b0b0b]" />
          <span className="absolute inset-x-2 top-4 h-3.5 bg-[#0b0b0b]" />
          <span className="absolute inset-x-2 top-9 h-3.5 w-2/3 bg-[#0b0b0b]" />
          <span className="absolute bottom-2 end-3 size-7 rotate-12 rounded-full border-2 border-[#0b0b0b] bg-[#e5271b]" />
        </div>
      ) : (
        <div className="absolute inset-x-0 bottom-0 top-4 bg-white p-2">
          <div className="grid grid-cols-3 gap-1.5">
            <span className="h-9 rounded-control bg-[#d3e0be]" />
            <span className="h-9 rounded-control bg-[#f6d5c4]" />
            <span className="h-9 rounded-control bg-[#d9d0f0]" />
            <span className="h-4 rounded-control bg-[#15172a]/10" />
            <span className="h-4 rounded-control bg-[#15172a]/10" />
            <span className="h-4 rounded-control bg-[#15172a]/10" />
          </div>
          <span className="absolute inset-x-2 bottom-1.5 h-2 rounded-full bg-[#15172a]" />
        </div>
      )}
    </div>
  );
}

export function TemplateGallery({
  value,
  onChange,
}: {
  value: StorefrontTemplateId;
  onChange: (value: StorefrontTemplateId) => void;
}) {
  const { t, locale } = useI18n();
  const lang = locale.startsWith("ar") ? "ar" : locale.startsWith("fr") ? "fr" : "en";

  return (
    <div className="space-y-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {lang === "ar"
          ? "6 تصاميم احترافية مختارة"
          : lang === "fr"
            ? "6 Styles Signature Haute Couture"
            : "6 Flagship Couture Styles"}
      </p>
      <div className="space-y-2">
        {TEMPLATES.map(({ id, nameKey, roleKey, badgeAr, badgeFr, badgeEn }) => {
          const selected = value === id;
          const badge = lang === "ar" ? badgeAr : lang === "fr" ? badgeFr : badgeEn;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={selected}
              data-storefront-template-card={id}
              onClick={() => onChange(id)}
              className={cn(
                "group w-full rounded-surface border p-2.5 text-start outline-none transition-[border-color,background-color,box-shadow,transform]",
                "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                selected
                  ? "border-primary/45 bg-primary-subtle shadow-sm"
                  : "border-border/80 bg-card hover:-translate-y-px hover:border-primary/25 hover:bg-muted/30",
              )}
            >
              <TemplatePreview id={id} />
              <span className="mt-2.5 flex items-start gap-2">
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold">{t(nameKey)}</span>
                    <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {badge}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-caption leading-4 text-muted-foreground">
                    {t(roleKey)}
                  </span>
                </span>
                <span
                  className={cn(
                    "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors",
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border text-transparent group-hover:border-primary/35",
                  )}
                >
                  <Check className="size-3" />
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
