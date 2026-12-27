export type ThemeMode = "light" | "dark" | "system";
export type AccentTheme = "emerald" | "sky" | "ruby" | "slate";

export interface ThemePalette {
  mode: "light" | "dark";
  accent: AccentTheme;
  bg: string;
  bgElevated: string;
  surface: string;
  surfaceSoft: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  primary: string;
  primarySoft: string;
  primaryForeground: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;
  tabBar: string;
  tabBarBorder: string;
  heroGradStart: string;
  heroGradEnd: string;
}

const ACCENTS: Record<
  AccentTheme,
  {
    light: { primary: string; soft: string; fg: string; heroStart: string; heroEnd: string };
    dark: { primary: string; soft: string; fg: string; heroStart: string; heroEnd: string };
  }
> = {
  emerald: {
    light: {
      primary: "#059669",
      soft: "rgba(5, 150, 105, 0.12)",
      fg: "#FFFFFF",
      heroStart: "#064E3B",
      heroEnd: "#0F172A",
    },
    dark: {
      primary: "#10B981",
      soft: "rgba(16, 185, 129, 0.16)",
      fg: "#042016",
      heroStart: "#06362B",
      heroEnd: "#0B1120",
    },
  },
  sky: {
    light: {
      primary: "#0284C7",
      soft: "rgba(2, 132, 199, 0.12)",
      fg: "#FFFFFF",
      heroStart: "#0C4A6E",
      heroEnd: "#0F172A",
    },
    dark: {
      primary: "#38BDF8",
      soft: "rgba(56, 189, 248, 0.16)",
      fg: "#041C2C",
      heroStart: "#0B2E48",
      heroEnd: "#0B1120",
    },
  },
  ruby: {
    light: {
      primary: "#BE123C",
      soft: "rgba(190, 18, 60, 0.12)",
      fg: "#FFFFFF",
      heroStart: "#4C0519",
      heroEnd: "#180A14",
    },
    dark: {
      primary: "#FB7185",
      soft: "rgba(251, 113, 133, 0.16)",
      fg: "#28040E",
      heroStart: "#3F0819",
      heroEnd: "#0E0A12",
    },
  },
  slate: {
    light: {
      primary: "#0F172A",
      soft: "rgba(15, 23, 42, 0.10)",
      fg: "#FFFFFF",
      heroStart: "#0F172A",
      heroEnd: "#1E293B",
    },
    dark: {
      primary: "#E2E8F0",
      soft: "rgba(226, 232, 240, 0.14)",
      fg: "#0B1120",
      heroStart: "#1E293B",
      heroEnd: "#090D16",
    },
  },
};

export function resolvePalette(
  resolvedMode: "light" | "dark",
  accent: AccentTheme,
): ThemePalette {
  const a = ACCENTS[accent][resolvedMode];
  if (resolvedMode === "dark") {
    return {
      mode: "dark",
      accent,
      bg: "#070B14",
      bgElevated: "#0D1322",
      surface: "#111827",
      surfaceSoft: "#172033",
      border: "rgba(148, 163, 184, 0.14)",
      borderStrong: "rgba(148, 163, 184, 0.28)",
      text: "#F8FAFC",
      textMuted: "#94A3B8",
      textSubtle: "#64748B",
      primary: a.primary,
      primarySoft: a.soft,
      primaryForeground: a.fg,
      success: "#34D399",
      successSoft: "rgba(52, 211, 153, 0.15)",
      warning: "#FBBF24",
      warningSoft: "rgba(251, 191, 36, 0.16)",
      danger: "#F87171",
      dangerSoft: "rgba(248, 113, 113, 0.16)",
      info: "#60A5FA",
      infoSoft: "rgba(96, 165, 250, 0.16)",
      tabBar: "rgba(10, 15, 28, 0.96)",
      tabBarBorder: "rgba(148, 163, 184, 0.14)",
      heroGradStart: a.heroStart,
      heroGradEnd: a.heroEnd,
    };
  }
  return {
    mode: "light",
    accent,
    bg: "#F4F6FA",
    bgElevated: "#FFFFFF",
    surface: "#FFFFFF",
    surfaceSoft: "#EEF2F7",
    border: "rgba(15, 23, 42, 0.08)",
    borderStrong: "rgba(15, 23, 42, 0.18)",
    text: "#0F172A",
    textMuted: "#475569",
    textSubtle: "#64748B",
    primary: a.primary,
    primarySoft: a.soft,
    primaryForeground: a.fg,
    success: "#059669",
    successSoft: "rgba(5, 150, 105, 0.11)",
    warning: "#D97706",
    warningSoft: "rgba(217, 119, 6, 0.12)",
    danger: "#DC2626",
    dangerSoft: "rgba(220, 38, 38, 0.11)",
    info: "#2563EB",
    infoSoft: "rgba(37, 99, 235, 0.11)",
    tabBar: "rgba(255, 255, 255, 0.97)",
    tabBarBorder: "rgba(15, 23, 42, 0.09)",
    heroGradStart: a.heroStart,
    heroGradEnd: a.heroEnd,
  };
}

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 999,
} as const;
