/**
 * Détection du navigateur intégré (TikTok, Instagram, Facebook…) par user agent.
 * Dans ces navigateurs : Google refuse la connexion (`disallowed_useragent`) et l'installation sur
 * l'écran d'accueil est impossible. On masque donc le bouton Google et on propose
 * « Ouvrir dans Chrome / Safari ». Le compte anonyme fonctionne partout.
 */

export type DeviceOs = "ios" | "android" | "other";

export interface InAppBrowserInfo {
  isInApp: boolean;
  /** Nom lisible : « TikTok », « Instagram »… ou null si navigateur normal. */
  name: string | null;
  os: DeviceOs;
}

const SIGNATURES: Array<[RegExp, string]> = [
  [/musical_ly|tiktok|bytedancewebview|trill|aweme/i, "TikTok"],
  [/instagram/i, "Instagram"],
  [/FBAN|FBAV|FB_IAB|FBIOS|facebook/i, "Facebook"],
  [/Snapchat/i, "Snapchat"],
  [/LinkedInApp/i, "LinkedIn"],
  [/Twitter|TwitterAndroid/i, "X"],
  [/Pinterest/i, "Pinterest"],
  [/MicroMessenger/i, "WeChat"],
  [/\bLine\//i, "LINE"],
  [/GSA\//i, "Google (appli)"],
];

export function detectOs(ua: string): DeviceOs {
  if (/iPad|iPhone|iPod/i.test(ua)) return "ios";
  // iPadOS 13+ se présente comme un Mac : on laisse la détection tactile au code appelant.
  if (/Android/i.test(ua)) return "android";
  return "other";
}

export function detectInAppBrowser(ua: string): InAppBrowserInfo {
  const os = detectOs(ua);
  for (const [re, name] of SIGNATURES) {
    if (re.test(ua)) return { isInApp: true, name, os };
  }
  // WebView Android générique : « ; wv) » dans l'UA (sans être Chrome autonome).
  if (os === "android" && /; wv\)/i.test(ua)) {
    return { isInApp: true, name: "ce navigateur", os };
  }
  // WebView iOS : pas de « Safari/ » dans l'UA alors que c'est du WebKit mobile.
  if (os === "ios" && /AppleWebKit/i.test(ua) && !/Safari\//i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua)) {
    return { isInApp: true, name: "ce navigateur", os };
  }
  return { isInApp: false, name: null, os };
}

/**
 * Tente de rouvrir `url` dans le navigateur du téléphone.
 * - Android : intent Chrome (fonctionne depuis la plupart des WebView).
 * - iPhone : aucun moyen fiable ; on renvoie "manual" et l'interface montre le geste (⋯ → Ouvrir dans Safari).
 */
export function openInExternalBrowser(url: string, os: DeviceOs): "launched" | "manual" {
  if (typeof window === "undefined") return "manual";
  try {
    const u = new URL(url);
    if (os === "android") {
      const fallback = encodeURIComponent(url);
      window.location.href = `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(":", "")};package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
      return "launched";
    }
  } catch {
    /* URL invalide : repli manuel */
  }
  return "manual";
}
