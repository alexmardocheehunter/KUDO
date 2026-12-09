/**
 * Constantes du thème et script inline du layout racine. Fichier SANS "use client" : le layout (serveur) en lit la chaîne
 * telle quelle, et le navigateur n'embarque pas ce script dans son JS (il est déjà dans le HTML).
 */

/**
 * Deux réglages, mémorisés sur l'appareil seulement (jamais envoyés au serveur) :
 *  - le MODE : « light » (jour, PAR DÉFAUT même si le téléphone est en sombre) | « dark » (nuit) | « system » (suit le téléphone) ;
 *    clé `fl_theme` (clé d'avant la marque, conservée), posée sur <html data-mode="jour|nuit"> ;
 *  - la COULEUR : corail (par défaut) | bleu | rose, clé `fl_accent`, posée sur <html data-theme="…">. Pas de présélection
 *    selon un genre : il n'est plus collecté.
 */
export type ThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";
export type AccentTheme = "corail" | "bleu" | "rose";

export const THEME_KEY = "fl_theme";
export const ACCENT_KEY = "fl_accent";
export const DEFAULT_THEME: ThemeMode = "light";
export const DEFAULT_ACCENT: AccentTheme = "corail";
export const ACCENTS: AccentTheme[] = ["corail", "bleu", "rose"];
/** Barre d'état du navigateur : blanc le jour, chocolat 950 la nuit. */
export const THEME_COLORS: Record<ResolvedTheme, string> = { dark: "#1A110D", light: "#FFFFFF" };
export const MODE_ATTR: Record<ResolvedTheme, string> = { light: "jour", dark: "nuit" };

/**
 * Script inline (layout racine, <head>) : pose `data-mode` et `data-theme` AVANT le premier rendu (pas de flash)
 * et capte `beforeinstallprompt` dès son déclenchement (avant l'hydratation de React).
 */
export const BOOT_SCRIPT = `(function(){try{
var d=document.documentElement,m=null,a=null;
try{m=localStorage.getItem("${THEME_KEY}");a=localStorage.getItem("${ACCENT_KEY}")}catch(e){}
var t=m==="dark"?"dark":(m==="system"&&window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");
d.setAttribute("data-mode",t==="dark"?"nuit":"jour");
d.setAttribute("data-theme",a==="bleu"||a==="rose"?a:"corail");
var c=t==="dark"?"${THEME_COLORS.dark}":"${THEME_COLORS.light}";
var ms=document.querySelectorAll('meta[name="theme-color"]');
for(var i=0;i<ms.length;i++){ms[i].setAttribute("content",c);ms[i].removeAttribute("media")}
window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__flBip=e;window.dispatchEvent(new Event("fl-bip"))});
}catch(e){}})();`;
