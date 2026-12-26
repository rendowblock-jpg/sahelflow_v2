"use client";

import type { ReactNode } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";

import { useI18n } from "@/hooks/use-i18n";

interface SettingsAdvancedDisclosureProps {
  titleAr: string;
  titleFr: string;
  titleEn: string;
  subtitleAr?: string;
  subtitleFr?: string;
  subtitleEn?: string;
  children: ReactNode;
}

/**
 * Progressive-disclosure wrapper for power-user Settings panels. Keeps Day-1
 * setup screens calm and uncluttered while leaving every advanced control one
 * click away.
 */
export function SettingsAdvancedDisclosure({
  titleAr,
  titleFr,
  titleEn,
  subtitleAr,
  subtitleFr,
  subtitleEn,
  children,
}: SettingsAdvancedDisclosureProps) {
  const { locale } = useI18n();
  const title = locale === "ar" ? titleAr : locale === "fr" ? titleFr : titleEn;
  const subtitle =
    locale === "ar" ? subtitleAr : locale === "fr" ? subtitleFr : subtitleEn;

  return (
    <details className="group rounded-surface border border-border/80 bg-card/60">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-sm font-medium text-foreground select-none hover:bg-muted/40">
        <span className="flex items-center gap-2.5 min-w-0">
          <SlidersHorizontal className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block font-semibold">{title}</span>
            {subtitle ? (
              <span className="block text-xs font-normal text-muted-foreground">
                {subtitle}
              </span>
            ) : null}
          </span>
        </span>
        <ChevronDown
          className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="space-y-4 border-t border-border/60 p-4">{children}</div>
    </details>
  );
}
