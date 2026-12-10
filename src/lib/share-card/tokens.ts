/**
 * Constantes visuelles des cartes de partage (satori ne lit pas le CSS de l'application :
 * on répète les jetons de docs/BRANDING.md en valeurs brutes). Marque « La Voix » : chocolat, jour / nuit, thème corail par défaut.
 */

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1920;

/** Zones « sûres » d'un statut WhatsApp / TikTok : l'interface de l'application recouvre le haut et le bas. */
export const SAFE_TOP = 230;
export const SAFE_BOTTOM = 320;

/** Georgia n'est pas embarquée dans satori : on charge Gelasio (même métrique), voir fonts.ts. */
export const SERIF = "Gelasio";
/** Une seule famille dans la marque (Georgia partout) : alias conservé pour les anciens appels. */
export const SANS = SERIF;

export type CardAccent = "corail" | "bleu" | "rose";

/** Les trois thèmes de couleur (identiques à globals.css). Le thème n'est pas lié au profil : corail tant qu'on n'en demande pas un autre. */
export const ACCENTS: Record<CardAccent, { dot: string; acc: string; accText: string; tint: string; rgb: string }> = {
  corail: { dot: "#E0704F", acc: "#BD5034", accText: "#A5422B", tint: "#FBE9E2", rgb: "224,112,79" },
  bleu: { dot: "#3D78E0", acc: "#2D63C8", accText: "#2D63C8", tint: "#E6EEFB", rgb: "61,120,224" },
  rose: { dot: "#E0558A", acc: "#C93A70", accText: "#B52F63", tint: "#FBE6EE", rgb: "224,85,138" },
};

/** Texte accent en nuit : plus clair pour rester lisible sur le chocolat 950 (bleu et rose), le point lui-même pour le corail. */
const ACC_TEXT_NIGHT: Record<CardAccent, string> = { corail: "#E0704F", bleu: "#6E9BEA", rose: "#EE7BA6" };

export interface CardPalette {
  mode: "dark" | "light";
  bg: string;
  /** Fond de carte : dégradé (jour : blanc vers teinte du thème ; nuit : lueur du thème sur chocolat 950). */
  bgImage: string;
  surface: string;
  border: string;
  track: string;
  text: string;
  muted: string;
  /** Bouton « avancer » : chocolat en jour, crème en nuit. */
  ink: string;
  onInk: string;
  /** Point du thème (le point du K, les ondes). */
  dot: string;
  /** Fond d'action et texte accent (italique du mot qui compte). */
  acc: string;
  accText: string;
  /** Ancien nom du point, conservé pour les écrans qui lisaient `flame`. */
  flame: string;
  /** Lueur autour du point (rgba, utilisée pour les ondes). */
  glow: string;
}

export function buildPalette(theme: "dark" | "light" = "light", accent: CardAccent = "corail"): CardPalette {
  const a = ACCENTS[accent] ?? ACCENTS.corail;
  if (theme === "dark") {
    return {
      mode: "dark",
      bg: "#1A110D",
      bgImage: `radial-gradient(circle at 100% 0%, rgba(${a.rgb},0.32) 0%, rgba(${a.rgb},0) 62%)`,
      surface: "#261A14",
      border: "#4A372C",
      track: "#3E2D24",
      text: "#F7F1EC",
      muted: "#C9B6A8",
      ink: "#F7F1EC",
      onInk: "#1A110D",
      dot: a.dot,
      acc: a.acc,
      accText: ACC_TEXT_NIGHT[accent] ?? a.dot,
      flame: a.dot,
      glow: `rgba(${a.rgb},0.5)`,
    };
  }
  return {
    mode: "light",
    bg: "#FFFFFF",
    bgImage: `linear-gradient(180deg, #FFFFFF 0%, #FFFFFF 38%, ${a.tint} 100%)`,
    surface: "#F7F1EC",
    border: "#EADFD7",
    track: "#EADFD7",
    text: "#4A2C21",
    muted: "#6E4A3A",
    ink: "#4A2C21",
    onInk: "#FFFFFF",
    dot: a.dot,
    acc: a.acc,
    accText: a.accText,
    flame: a.dot,
    glow: `rgba(${a.rgb},0.4)`,
  };
}

/** Palettes par défaut (corail). */
export const PALETTES: Record<"dark" | "light", CardPalette> = {
  dark: buildPalette("dark"),
  light: buildPalette("light"),
};
