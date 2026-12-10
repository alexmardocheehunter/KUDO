"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { lsSet, useStoredString } from "./storage";
import {
  ACCENT_KEY,
  DEFAULT_ACCENT,
  DEFAULT_THEME,
  MODE_ATTR,
  THEME_COLORS,
  THEME_KEY,
  type AccentTheme,
  type ResolvedTheme,
  type ThemeMode,
} from "./theme-boot";

export type { AccentTheme, ResolvedTheme, ThemeMode } from "./theme-boot";

function systemTheme(): ResolvedTheme {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function resolve(mode: ThemeMode): ResolvedTheme {
  return mode === "system" ? systemTheme() : mode;
}

function apply(theme: ResolvedTheme) {
  document.documentElement.setAttribute("data-mode", MODE_ATTR[theme]);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.setAttribute("content", THEME_COLORS[theme]);
    m.removeAttribute("media");
  });
}

interface ThemeContextValue {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  setMode: (m: ThemeMode) => void;
  /** Couleur du point et de l'action (corail par défaut), mémorisée sur l'appareil. */
  accent: AccentTheme;
  setAccent: (a: AccentTheme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: DEFAULT_THEME,
  resolved: "light",
  setMode: () => {},
  accent: DEFAULT_ACCENT,
  setAccent: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

function subscribeSystem(cb: () => void) {
  const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
  mq?.addEventListener?.("change", cb);
  return () => mq?.removeEventListener?.("change", cb);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const stored = useStoredString(THEME_KEY);
  const mode: ThemeMode = stored === "dark" || stored === "system" ? stored : DEFAULT_THEME;
  const storedAccent = useStoredString(ACCENT_KEY);
  const accent: AccentTheme = storedAccent === "bleu" || storedAccent === "rose" ? storedAccent : DEFAULT_ACCENT;
  const system = useSyncExternalStore<ResolvedTheme>(subscribeSystem, systemTheme, () => "light");
  const resolved: ResolvedTheme = mode === "system" ? system : mode;

  // Garde l'attribut du <html> synchronisé (changement de réglage système, autre onglet).
  useEffect(() => {
    apply(resolved);
  }, [resolved]);

  const setMode = useCallback((m: ThemeMode) => {
    lsSet(THEME_KEY, m);
    apply(resolve(m));
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", accent);
  }, [accent]);

  const setAccent = useCallback((a: AccentTheme) => {
    lsSet(ACCENT_KEY, a);
    document.documentElement.setAttribute("data-theme", a);
  }, []);

  const value = useMemo(() => ({ mode, resolved, setMode, accent, setAccent }), [mode, resolved, setMode, accent, setAccent]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
