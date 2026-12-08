/**
 * Constantes visuelles des cartes de partage (satori ne lit pas le CSS de l'application :
 * on répète les jetons de docs/BRANDING.md en valeurs brutes).
 */

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1920;

/** Zones « sûres » d'un statut WhatsApp / TikTok : l'interface de l'application recouvre le haut et le bas. */
export const SAFE_TOP = 230;
export const SAFE_BOTTOM = 320;

export interface CardPalette {
  bg: string;
  surface: string;
  border: string;
  track: string;
  text: string;
  muted: string;
  accent: string;
  onAccent: string;
  flame: string;
  glow: string;
  glow2: string;
}

export const PALETTES: Record<"dark" | "light", CardPalette> = {
  dark: {
    bg: "#0E0D0B",
    surface: "#151410",
    border: "#2D2A25",
    track: "#25221B",
    text: "#FAFAF2",
    muted: "#A9A697",
    accent: "#F6CB4E",
    onAccent: "#0E0D0B",
    flame: "#ED6636",
    glow: "rgba(237,102,54,0.34)",
    glow2: "rgba(246,203,78,0.14)",
  },
  light: {
    bg: "#F4EDE0",
    surface: "#FBF7EE",
    border: "#E2D9C6",
    track: "#E8DFCB",
    text: "#1A1814",
    muted: "#6B665A",
    accent: "#F6CB4E",
    onAccent: "#1A1814",
    flame: "#ED6636",
    glow: "rgba(237,102,54,0.22)",
    glow2: "rgba(246,203,78,0.34)",
  },
};

export const SERIF = "Source Serif 4";
export const SANS = "Inter";
