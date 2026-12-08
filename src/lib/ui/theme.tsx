"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { lsRemove, lsSet, useStoredString } from "./storage";

export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_KEY = "fl_theme";
const COLORS: Record<ResolvedTheme, string> = { dark: "#0E0D0B", light: "#F4EDE0" };

/**
 * Script inline (layout racine, <head>) : pose `data-theme` AVANT le premier rendu (pas de flash)
 * et capte `beforeinstallprompt` dès son déclenchement (avant l'hydratation de React).
 */
export const BOOT_SCRIPT = `(function(){try{
var d=document.documentElement,m=null;
try{m=localStorage.getItem("${THEME_KEY}")}catch(e){}
var t=(m==="light"||m==="dark")?m:(window.matchMedia&&matchMedia("(prefers-color-scheme: light)").matches?"light":"dark");
d.setAttribute("data-theme",t);
var c=t==="light"?"${COLORS.light}":"${COLORS.dark}";
var ms=document.querySelectorAll('meta[name="theme-color"]');
for(var i=0;i<ms.length;i++){ms[i].setAttribute("content",c);ms[i].removeAttribute("media")}
window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__flBip=e;window.dispatchEvent(new Event("fl-bip"))});
}catch(e){}})();`;

function systemTheme(): ResolvedTheme {
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function resolve(mode: ThemeMode): ResolvedTheme {
  return mode === "system" ? systemTheme() : mode;
}

function apply(theme: ResolvedTheme) {
  document.documentElement.setAttribute("data-theme", theme);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.setAttribute("content", COLORS[theme]);
    m.removeAttribute("media");
  });
}

interface ThemeContextValue {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  setMode: (m: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue>({ mode: "system", resolved: "dark", setMode: () => {} });

export function useTheme() {
  return useContext(ThemeContext);
}

function subscribeSystem(cb: () => void) {
  const mq = window.matchMedia?.("(prefers-color-scheme: light)");
  mq?.addEventListener?.("change", cb);
  return () => mq?.removeEventListener?.("change", cb);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const stored = useStoredString(THEME_KEY);
  const mode: ThemeMode = stored === "light" || stored === "dark" ? stored : "system";
  const system = useSyncExternalStore<ResolvedTheme>(subscribeSystem, systemTheme, () => "dark");
  const resolved: ResolvedTheme = mode === "system" ? system : mode;

  // Garde l'attribut du <html> synchronisé (changement de réglage système, autre onglet).
  useEffect(() => {
    apply(resolved);
  }, [resolved]);

  const setMode = useCallback((m: ThemeMode) => {
    if (m === "system") {
      lsRemove(THEME_KEY);
      apply(resolve("system"));
    } else {
      lsSet(THEME_KEY, m);
      apply(m);
    }
  }, []);

  const value = useMemo(() => ({ mode, resolved, setMode }), [mode, resolved, setMode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
