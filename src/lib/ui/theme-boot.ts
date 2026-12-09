/**
 * Constantes du thème et script inline du layout racine. Fichier SANS "use client" : le layout (serveur) en lit la chaîne
 * telle quelle, et le navigateur n'embarque pas ce script dans son JS (il est déjà dans le HTML).
 */

/** « light » = thème par défaut (rien de mémorisé = clair). « system » = Auto : suit le réglage du téléphone. */
export type ThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_KEY = "fl_theme";
export const DEFAULT_THEME: ThemeMode = "light";
export const THEME_COLORS: Record<ResolvedTheme, string> = { dark: "#0E0D0B", light: "#F4EDE0" };

/**
 * Script inline (layout racine, <head>) : pose `data-theme` AVANT le premier rendu (pas de flash)
 * et capte `beforeinstallprompt` dès son déclenchement (avant l'hydratation de React).
 */
export const BOOT_SCRIPT = `(function(){try{
var d=document.documentElement,m=null;
try{m=localStorage.getItem("${THEME_KEY}")}catch(e){}
var t=m==="dark"?"dark":(m==="system"&&window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");
d.setAttribute("data-theme",t);
var c=t==="dark"?"${THEME_COLORS.dark}":"${THEME_COLORS.light}";
var ms=document.querySelectorAll('meta[name="theme-color"]');
for(var i=0;i<ms.length;i++){ms[i].setAttribute("content",c);ms[i].removeAttribute("media")}
window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__flBip=e;window.dispatchEvent(new Event("fl-bip"))});
}catch(e){}})();`;
