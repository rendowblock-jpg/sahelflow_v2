"use client";

import {
  useTheme,
  type ThemePreset,
} from "@/components/theme-provider";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/hooks/use-i18n";
import { useUiDensity } from "@/hooks/use-ui-density";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { Check, Monitor, Moon, Sun } from "lucide-react";

/**
 * Dark-preset previews must represent the shipped doctrine exactly: dark mode
 * keeps ONE neutral charcoal material system for every preset — presets express
 * identity through accents and analytical colors only (theme-preset-system.css).
 * canvas/rail therefore use the neutral surface-1/sidebar tokens verbatim, and
 * only accent (preset primary) and secondary (preset chart-2 family) differ.
 * Keep these literals in sync with the token authority when it changes
 * (app/__tests__/surface-layering-contract.test.ts compares them with the CSS).
 */
const PRESET_PREVIEW: Record<
  ThemePreset,
  { accent: string; secondary: string; canvas: string; rail: string; ground: string }
> = {
  sahel: {
    accent: "oklch(0.75 0.165 155)",
    secondary: "oklch(0.78 0.15 55)",
    canvas: "oklch(0.240 0.010 172)",
    rail: "oklch(0.172 0.009 172)",
    ground: "oklch(0.145 0.008 172)",
  },
  atlas: {
    accent: "oklch(0.77 0.130 280)",
    secondary: "oklch(0.71 0.14 242)",
    canvas: "oklch(0.240 0.016 268)",
    rail: "oklch(0.172 0.015 268)",
    ground: "oklch(0.145 0.014 268)",
  },
  oasis: {
    accent: "oklch(0.76 0.130 192)",
    secondary: "oklch(0.72 0.135 174)",
    canvas: "oklch(0.240 0.015 208)",
    rail: "oklch(0.172 0.014 208)",
    ground: "oklch(0.145 0.013 208)",
  },
  dune: {
    accent: "oklch(0.77 0.130 70)",
    secondary: "oklch(0.71 0.15 350)",
    canvas: "oklch(0.240 0.012 58)",
    rail: "oklch(0.172 0.011 58)",
    ground: "oklch(0.145 0.010 58)",
  },
  sky: {
    accent: "oklch(0.76 0.145 232)",
    secondary: "oklch(0.74 0.13 196)",
    canvas: "oklch(0.240 0.017 242)",
    rail: "oklch(0.172 0.016 242)",
    ground: "oklch(0.145 0.015 242)",
  },
  ruby: {
    accent: "oklch(0.75 0.155 14)",
    secondary: "oklch(0.73 0.14 320)",
    canvas: "oklch(0.240 0.015 12)",
    rail: "oklch(0.172 0.014 12)",
    ground: "oklch(0.145 0.013 12)",
  },
  slate: {
    accent: "oklch(0.84 0.012 255)",
    secondary: "oklch(0.74 0.135 232)",
    canvas: "oklch(0.240 0.004 255)",
    rail: "oklch(0.172 0.003 255)",
    ground: "oklch(0.145 0.003 255)",
  },
};

function PresetPreview({ candidate }: { candidate: ThemePreset }) {
  const swatch = PRESET_PREVIEW[candidate];
  return (
    <span
      aria-hidden="true"
      className="relative block h-16 w-full overflow-hidden rounded-surface border border-white/10 shadow-inner"
      style={{
        background: `radial-gradient(ellipse 90% 60% at 60% 0%, color-mix(in oklch, ${swatch.accent} 22%, transparent), transparent 72%), ${swatch.ground}`,
      }}
    >
      <span
        className="absolute inset-y-0 start-0 w-3.5 border-e border-white/10"
        style={{ background: swatch.rail }}
      >
        <span
          className="mx-auto mt-2.5 block h-1 w-2 rounded-full"
          style={{ background: swatch.accent }}
        />
        <span className="mx-auto mt-1.5 block h-1 w-1.5 rounded-full bg-white/20" />
        <span className="mx-auto mt-1 block h-1 w-1.5 rounded-full bg-white/12" />
      </span>
      <span className="absolute inset-x-5 top-2.5 flex items-center gap-1.5">
        <span
          className="h-1.5 w-9 rounded-full"
          style={{ background: swatch.accent }}
        />
        <span className="h-1.5 w-5 rounded-full bg-white/18" />
      </span>
      <span className="absolute inset-x-5 bottom-2.5 grid grid-cols-3 gap-1.5">
        <span
          className="h-5 rounded-control border border-white/10"
          style={{ background: swatch.canvas }}
        />
        <span
          className="h-5 rounded-control border border-white/10"
          style={{ background: `color-mix(in oklch, ${swatch.secondary} 26%, ${swatch.canvas})` }}
        />
        <span
          className="h-5 rounded-control border border-white/10"
          style={{ background: `color-mix(in oklch, ${swatch.accent} 24%, ${swatch.canvas})` }}
        />
      </span>
    </span>
  );
}

export function AppearancePanel() {
  const { t } = useI18n();
  const { theme, setTheme, preset, setPreset, presets } = useTheme();
  const { density, setDensity } = useUiDensity();

  const themeModes = [
    { id: "light" as const, label: t("theme.light"), icon: Sun },
    { id: "dark" as const, label: t("theme.dark"), icon: Moon },
    { id: "system" as const, label: t("theme.system"), icon: Monitor },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.appearance.title")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-7">
        <section className="space-y-3">
          <Label>{t("settings.appearance.theme")}</Label>
          <div className="grid gap-2 sm:grid-cols-3">
            {themeModes.map(({ id, label, icon: Icon }) => {
              const selected = theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTheme(id)}
                  aria-pressed={selected}
                  data-theme-mode={id}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-surface border px-2.5 py-2 text-start text-sm font-medium",
                    "transition-[background-color,border-color,color,box-shadow,transform] duration-150",
                    selected
                      ? "border-primary/50 bg-primary-soft text-foreground shadow-sm"
                      : "bg-background text-muted-foreground hover:-translate-y-px hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-control border bg-card",
                      selected && "border-primary/30 text-primary",
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {selected ? (
                    <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-3">
          <div className="space-y-1">
            <Label>{t("settings.appearance.colorStyle")}</Label>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {t("settings.appearance.colorStyleHint")}
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {presets.map((candidate) => {
              const selected = preset === candidate;
              return (
                <button
                  key={candidate}
                  type="button"
                  onClick={() => setPreset(candidate)}
                  aria-pressed={selected}
                  data-theme-preset-option={candidate}
                  className={cn(
                    "group relative overflow-hidden rounded-surface border p-2 text-start text-sm font-medium",
                    "transition-[background-color,border-color,color,box-shadow,transform] duration-150",
                    selected
                      ? "border-primary/55 bg-primary-soft text-foreground shadow-sm"
                      : "bg-background text-muted-foreground hover:-translate-y-px hover:border-border hover:bg-muted/35 hover:text-foreground",
                  )}
                >
                  <span className="relative block">
                    <PresetPreview candidate={candidate} />
                    {selected ? (
                      <span
                        className="absolute end-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs"
                        aria-hidden="true"
                      >
                        <Check className="size-2.5 stroke-[3]" />
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-2 flex min-w-0 items-center gap-1.5 px-0.5 pb-0.5">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: PRESET_PREVIEW[candidate].accent }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate text-[13px]">
                      {t(`settings.appearance.preset.${candidate}`)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-3">
          <div className="space-y-1">
            <Label>{t("settings.appearance.density")}</Label>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {t("settings.appearance.densityHintGlobal")}
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {(["comfortable", "compact"] as const).map((candidate) => {
              const densityLabel =
                candidate === "comfortable"
                  ? t("settings.appearance.comfortable")
                  : t("settings.appearance.compact");
              const selected = density === candidate;
              return (
                <button
                  key={candidate}
                  type="button"
                  onClick={() => {
                    setDensity(candidate);
                    toast.success(densityLabel);
                  }}
                  aria-pressed={selected}
                  data-density-option={candidate}
                  className={cn(
                    "flex min-h-12 items-center justify-between gap-3 rounded-surface border px-3.5 py-2.5 text-start text-sm font-medium",
                    "transition-[background-color,border-color,color,box-shadow] duration-150",
                    selected
                      ? "border-primary/50 bg-primary-soft text-foreground shadow-sm"
                      : "bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <span>{densityLabel}</span>
                  {selected ? (
                    <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>
      </CardContent>
    </Card>
  );
}
