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
    badgeAr: "إطلاق بيع سريع",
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
        <div className="absolute inset-x-0 bottom-0 top-4 grid grid-cols-[1.1fr_0.9fr] items-center gap-2 bg-[#09090b] p-2.5">
          <div className="space-y-1.5">
            <span className="block h-1 w-8 rounded-full bg-[#d8c39e]/75" />
            <span className="block h-2 w-full rounded-full bg-[#f5f0e6]/90" />
            <span className="block h-1.5 w-3/4 rounded-full bg-[#f5f0e6]/35" />
            <span className="mt-2 block h-3 w-12 rounded-[3px] bg-[#d8c39e]" />
          </div>
          <div className="relative flex h-full items-center justify-center rounded-md border border-[#d8c39e]/35 bg-[#131210] p-1">
            <span className="absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(216,195,158,0.28),transparent_70%)]" />
            <span className="h-10 w-8 rounded-[3px] bg-gradient-to-b from-[#2b261f] to-[#171410] ring-1 ring-[#d8c39e]/30" />
          </div>
        </div>
      ) : id === "bloom" ? (
        <div className="absolute inset-x-0 bottom-0 top-4 bg-[#fcf8fa]">
          <div className="relative grid h-[62%] grid-cols-[0.85fr_1.15fr] items-center gap-2 bg-gradient-to-br from-[#1d050e] via-[#120308] to-[#290815] px-2.5 py-1.5">
            <span className="h-10 w-8 justify-self-center rounded-t-xl rounded-b-md border border-[#e5a0b8]/45 bg-gradient-to-b from-[#f3b8ca] to-[#8f1739] shadow-md" />
            <div className="space-y-1">
              <span className="block h-1 w-8 rounded-full bg-[#f5b8cd]/80" />
              <span className="block h-1.5 w-full rounded-full bg-white/90" />
              <span className="mt-1 block h-2.5 w-11 rounded-full bg-gradient-to-r from-[#db4b78] to-[#9f1239]" />
            </div>
          </div>
          <div className="flex items-center justify-between px-2.5 pt-2">
            <span className="h-2.5 w-14 rounded-full bg-[#8f1739]/15 ring-1 ring-[#8f1739]/25" />
            <span className="h-2.5 w-12 rounded-full bg-[#8f1739]" />
          </div>
        </div>
      ) : id === "lumen" ? (
        <div className="absolute inset-x-0 bottom-0 top-4 bg-[#f5f7fa] p-2">
          <div className="grid h-full grid-cols-[1fr_1fr] gap-2">
            <div className="flex items-center justify-center rounded-md border border-[#0b0f17]/10 bg-white p-1.5 shadow-xs">
              <span className="h-10 w-10 rounded-lg bg-gradient-to-br from-[#1e293b] to-[#0b0f17] shadow-sm" />
            </div>
            <div className="flex flex-col justify-center gap-1.5">
              <span className="h-1.5 w-8 rounded-full bg-[#2563eb]" />
              <span className="h-2 w-full rounded-full bg-[#0b0f17]/85" />
              <span className="h-3.5 w-full rounded-[4px] border border-[#0b0f17]/10 bg-white" />
              <span className="h-2.5 w-12 rounded-full bg-[#0b0f17]" />
            </div>
          </div>
        </div>
      ) : id === "atelier" ? (
        <div className="absolute inset-x-0 bottom-0 top-4 flex flex-col bg-[#f7f3ec]">
          <div className="grid flex-1 grid-cols-[0.9fr_1.1fr] items-center gap-2 px-2.5 py-1.5">
            <span className="h-10 w-9 justify-self-center rounded-[4px] border border-[#1f1915]/15 bg-white p-0.5 shadow-xs">
              <span className="block h-full w-full rounded-[2px] bg-gradient-to-b from-[#d8b288] to-[#7c3218]" />
            </span>
            <div className="space-y-1">
              <span className="block h-2 w-full rounded-full bg-[#1f1915]/85" />
              <span className="block h-1 w-10 rounded-full bg-[#7c3218]" />
              <span className="block h-2.5 w-11 rounded-[4px] bg-[#7c3218]" />
            </div>
          </div>
          <div className="flex h-4 items-center justify-around bg-[#1a1410] px-3">
            <span className="h-1 w-6 rounded-full bg-[#dfb98f]/85" />
            <span className="h-1 w-6 rounded-full bg-[#dfb98f]/85" />
            <span className="h-1 w-6 rounded-full bg-[#dfb98f]/85" />
          </div>
        </div>
      ) : id === "pulse" ? (
        <div className="absolute inset-x-0 bottom-0 top-4 flex flex-col bg-[#090b10]">
          <span className="h-2 w-full bg-gradient-to-r from-[#c81e45] via-[#9f1239] to-[#c81e45]" />
          <div className="grid flex-1 grid-cols-[1.05fr_0.95fr] items-center gap-2 px-2.5 py-1.5">
            <div className="space-y-1.5">
              <span className="block h-2 w-full rounded-full bg-white" />
              <span className="block h-1.5 w-3/4 rounded-full bg-[#f59e0b]/85" />
              <span className="block h-3 w-12 rounded-[4px] bg-gradient-to-r from-[#e11d48] to-[#be123c]" />
            </div>
            <div className="relative h-11 rounded-md border border-white/15 bg-[#121620]">
              <span className="absolute bottom-1 end-1 h-2.5 w-7 rounded-[3px] border border-[#e11d48]/70 bg-[#090b10]/90" />
            </div>
          </div>
        </div>
      ) : (
        <div className="absolute inset-x-0 bottom-0 top-4 bg-white p-1.5">
          <div className="mb-1.5 flex h-6 items-center justify-between rounded-md bg-gradient-to-r from-[#0f172a] to-[#132238] px-2">
            <span className="h-1.5 w-12 rounded-full bg-white/90" />
            <span className="h-2.5 w-7 rounded-full bg-[#10b981]" />
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <span className="h-8 rounded-md border border-[#0f172a]/10 bg-[#f3f4f6]" />
            <span className="h-8 rounded-md border border-[#0f172a]/10 bg-[#f3f4f6]" />
            <span className="h-8 rounded-md border border-[#0f172a]/10 bg-[#f3f4f6]" />
          </div>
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
