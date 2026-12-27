import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useColorScheme } from "react-native";

import { readSecure, writeSecure } from "@/crypto/keystore";

import { resolvePalette, type AccentTheme, type ThemeMode, type ThemePalette } from "./tokens";

interface ThemeContextValue {
  mode: ThemeMode;
  accent: AccentTheme;
  palette: ThemePalette;
  setMode: (mode: ThemeMode) => void;
  setAccent: (accent: AccentTheme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const MODE_KEY = "sf.mobile.theme.mode";
const ACCENT_KEY = "sf.mobile.theme.accent";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>("dark");
  const [accent, setAccentState] = useState<AccentTheme>("emerald");

  useEffect(() => {
    void (async () => {
      const savedMode = await readSecure(MODE_KEY);
      if (savedMode === "light" || savedMode === "dark" || savedMode === "system") {
        setModeState(savedMode);
      }
      const savedAccent = await readSecure(ACCENT_KEY);
      if (
        savedAccent === "emerald" ||
        savedAccent === "sky" ||
        savedAccent === "ruby" ||
        savedAccent === "slate"
      ) {
        setAccentState(savedAccent);
      }
    })();
  }, []);

  const setMode = (next: ThemeMode) => {
    setModeState(next);
    void writeSecure(MODE_KEY, next);
  };

  const setAccent = (next: AccentTheme) => {
    setAccentState(next);
    void writeSecure(ACCENT_KEY, next);
  };

  const resolvedMode: "light" | "dark" =
    mode === "system" ? (systemScheme === "light" ? "light" : "dark") : mode;

  const palette = useMemo(
    () => resolvePalette(resolvedMode, accent),
    [resolvedMode, accent],
  );

  const value = useMemo(
    () => ({ mode, accent, palette, setMode, setAccent }),
    [mode, accent, palette],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
