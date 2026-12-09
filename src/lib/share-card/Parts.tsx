import { PALETTES, SANS, SERIF, type CardPalette } from "./tokens";

/**
 * Briques communes aux cartes. Compatibles satori : `display:flex` partout où il y a plusieurs enfants,
 * styles en ligne, aucune variable CSS.
 */

/** Thème clair (beige) par défaut ; le sombre seulement si demandé. */
export function palette(theme?: "dark" | "light"): CardPalette {
  return PALETTES[theme ?? "light"] ?? PALETTES.light;
}

/** Flamme de la marque (dégradé jaune → orange → rouge). `id` unique par carte. */
export function FlameGlyph({ size, id = "g" }: { size: number; id?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 32 32">
      <defs>
        <linearGradient id={id} x1="0.3" y1="0" x2="0.7" y2="1">
          <stop offset="0" stopColor="#F6CB4E" />
          <stop offset="0.55" stopColor="#ED6636" />
          <stop offset="1" stopColor="#D9482A" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#${id})`}
        d="M16.6 2.2c.5 4.1 2.7 6.9 5.2 9.5 2.4 2.5 4.4 5 4.4 8.6 0 5.6-4.3 9.7-10.2 9.7S5.8 25.9 5.8 20.4c0-2.7 1.1-4.9 2.6-6.6.4 1.7 1.5 3 3.1 3.4-.9-3.5-.1-7.3 2.2-10.6 1.1-1.6 2.1-3 2.9-4.4z"
      />
      <path fill="#FFE9A8" opacity="0.85" d="M16.2 17.5c.2 2 1.9 2.9 2.9 4.5.8 1.3.5 3.5-1.2 4.5-2 1.1-4.9.1-5.5-2.2-.5-1.9.6-3.1 1.5-4.1.9-1 2.1-1.5 2.3-2.7z" />
    </svg>
  );
}

/** Marque « Kudo » : flamme (marque graphique conservée) + nom en serif. */
export function Wordmark({ p, scale = 1 }: { p: CardPalette; scale?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16 * scale }}>
      <FlameGlyph size={64 * scale} id="wm" />
      <div style={{ display: "flex", fontFamily: SERIF, fontWeight: 500, fontSize: 56 * scale, color: p.text, letterSpacing: -0.5 }}>Kudo</div>
    </div>
  );
}

/** Même couleur, opacité nulle : une fin de dégradé en « transparent » (noir) salirait la lueur sur fond clair. */
const clear = (rgba: string) => rgba.replace(/,\s*[\d.]+\)$/, ",0)");

/** Lueur douce derrière le contenu (dégradés radiaux, sans filtre : rapide à rendre). */
export function Backdrop({ p }: { p: CardPalette }) {
  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
        display: "flex",
        backgroundImage: `radial-gradient(circle at 50% 42%, ${p.glow} 0%, ${clear(p.glow)} 46%), radial-gradient(circle at 85% 8%, ${p.glow2} 0%, ${clear(p.glow2)} 34%)`,
      }}
    />
  );
}

/** Pastille de communauté (contour fin). */
export function PromoPill({ p, label, size = 38 }: { p: CardPalette; label: string; size?: number }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "14px 30px",
        borderRadius: 999,
        border: `2px solid ${p.border}`,
        backgroundColor: p.surface,
        fontFamily: SANS,
        fontWeight: 500,
        fontSize: size,
        color: p.text,
        maxWidth: 900,
      }}
    >
      <div style={{ display: "flex", width: 14, height: 14, borderRadius: 999, backgroundColor: p.flame }} />
      <div style={{ display: "flex" }}>{label}</div>
    </div>
  );
}

/** Lien d'invitation : bouton jaune plein (le seul accent fort de la carte). */
export function LinkButton({ p, link, caption }: { p: CardPalette; link: string; caption: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 22 }}>
      <div style={{ display: "flex", fontFamily: SANS, fontWeight: 500, fontSize: 38, color: p.muted }}>{caption}</div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          padding: "28px 64px",
          borderRadius: 999,
          backgroundColor: p.accent,
          color: p.onAccent,
          fontFamily: SANS,
          fontWeight: 700,
          fontSize: 56,
        }}
      >
        {link}
      </div>
    </div>
  );
}

/** Taille de police du titre selon la longueur (évite de déborder sur 4+ lignes). */
export function questionSize(text: string): number {
  const n = text.length;
  if (n <= 36) return 104;
  if (n <= 60) return 90;
  if (n <= 90) return 76;
  return 64;
}
