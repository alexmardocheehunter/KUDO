import { buildPalette, SERIF, type CardAccent, type CardPalette } from "./tokens";

/**
 * Briques communes aux cartes. Compatibles satori : `display:flex` partout où il y a plusieurs enfants,
 * styles en ligne, aucune variable CSS. Marque « La Voix » (docs/BRANDING.md).
 */

/** Thème clair (jour) par défaut ; le sombre (nuit) seulement si demandé. Couleur du point : corail sauf demande contraire. */
export function palette(theme?: "dark" | "light", accent?: CardAccent): CardPalette {
  return buildPalette(theme === "dark" ? "dark" : "light", accent ?? "corail");
}

/**
 * Symbole « K en trois gestes ». Géométrie reprise telle quelle de docs/brand/KUDO-Systeme-de-marque.html (grille de 200,
 * viewBox « 10 0 200 200 », trait 34/36, point r = 16, branches à ±42,5°) : ne pas la retoucher.
 * `rings` ajoute trois ondes derrière le point (fixes : une image ne s'anime pas).
 */
export function KudoSymbol({ size, p, rings = false, tight = false }: { size: number; p: CardPalette; rings?: boolean; tight?: boolean }) {
  const box = tight ? "10 11.5 200 177" : "10 0 200 200";
  const w = tight ? size * (200 / 177) : size;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={w} height={size} viewBox={box}>
      {rings && (
        <>
          <circle cx="96" cy="100" r="34" fill="none" stroke={p.dot} strokeWidth="3" strokeOpacity="0.55" />
          <circle cx="96" cy="100" r="54" fill="none" stroke={p.dot} strokeWidth="3" strokeOpacity="0.32" />
          <circle cx="96" cy="100" r="74" fill="none" stroke={p.dot} strokeWidth="3" strokeOpacity="0.16" />
        </>
      )}
      <rect x="30" y="20" width="36" height="160" rx="18" fill={p.ink} />
      <circle cx="96" cy="100" r="16" fill={p.dot} />
      <path d="M132 67L174 28.5" stroke={p.ink} strokeWidth="34" strokeLinecap="round" fill="none" />
      <path d="M132 133L174 171.5" stroke={p.ink} strokeWidth="34" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/**
 * Logotype KUDO : le K est le symbole, puis U, D, O (même construction que `<KudoLogo/>` : symbole de 0,69 em de haut sur 0,78 em
 * de large, lettres espacées de 0,04 em). `size` = corps de police en px.
 */
export function Wordmark({ p, size = 84 }: { p: CardPalette; size?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", color: p.text }}>
      <div style={{ display: "flex", width: size * 0.78, height: size * 0.69, marginBottom: size * 0.17, marginRight: size * 0.05 }}>
        <KudoSymbol size={size * 0.69} p={p} tight />
      </div>
      <div style={{ display: "flex", fontFamily: SERIF, fontWeight: 400, fontSize: size, lineHeight: 1, letterSpacing: size * 0.04, color: p.text }}>UDO</div>
    </div>
  );
}

/** Lueur douce derrière le contenu : le fond de la marque (teinte du thème en jour, lueur en haut à droite en nuit). */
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
        backgroundColor: p.bg,
        backgroundImage: p.bgImage,
      }}
    />
  );
}

/** Pastille de communauté (contour fin, point du thème). */
export function PromoPill({ p, label, size = 36 }: { p: CardPalette; label: string; size?: number }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: "16px 34px",
        borderRadius: 999,
        border: `2px solid ${p.border}`,
        backgroundColor: p.mode === "light" ? "#FFFFFF" : p.surface,
        fontFamily: SERIF,
        fontWeight: 400,
        fontSize: size,
        color: p.text,
        maxWidth: 900,
      }}
    >
      <div style={{ display: "flex", width: 16, height: 16, borderRadius: 999, backgroundColor: p.dot }} />
      <div style={{ display: "flex" }}>{label}</div>
    </div>
  );
}

/** Lien d'invitation : bouton chocolat plein (jour) ou crème (nuit). La couleur d'action reste réservée au vote. */
export function LinkButton({ p, link, caption }: { p: CardPalette; link: string; caption: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 24 }}>
      <div style={{ display: "flex", fontFamily: SERIF, fontWeight: 400, fontStyle: "italic", fontSize: 38, color: p.muted, textAlign: "center" }}>{caption}</div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          padding: "28px 64px",
          borderRadius: 28,
          backgroundColor: p.ink,
          color: p.onInk,
          fontFamily: SERIF,
          fontWeight: 700,
          fontSize: 54,
        }}
      >
        {link}
      </div>
    </div>
  );
}

/**
 * Texte multi-lignes avec UN mot en italique couleur d'accent (« le mot qui compte »). Satori n'accepte pas de texte mêlé à des
 * éléments dans un conteneur flex : chaque mot est un enfant d'une rangée qui passe à la ligne.
 * Le mot accentué est le dernier mot d'au moins 4 lettres ; rien n'est accentué si la phrase est trop courte.
 */
export function AccentText({
  text,
  p,
  size,
  lineHeight = 1.12,
  weight = 400,
  maxWidth = 912,
}: {
  text: string;
  p: CardPalette;
  size: number;
  lineHeight?: number;
  weight?: 400 | 500 | 700;
  maxWidth?: number;
}) {
  // Un signe de ponctuation isolé (« ? », « ! », « : ») reste collé au mot qui le précède : jamais seul en bout de ligne.
  const words: { w: string; punct?: string }[] = [];
  for (const t of text.trim().split(/\s+/).filter(Boolean)) {
    if (words.length > 0 && /^[?!:;»]+$/u.test(t)) words[words.length - 1].punct = t;
    else words.push({ w: t });
  }
  let accent = -1;
  for (let i = words.length - 1; i >= 0; i--) {
    if (words[i].w.replace(/[^\p{L}]/gu, "").length >= 4) {
      accent = i;
      break;
    }
  }
  const base = { fontFamily: SERIF, fontWeight: weight, fontSize: size, lineHeight, letterSpacing: -size * 0.01 } as const;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", maxWidth, columnGap: size * 0.26, rowGap: 0, textAlign: "center" }}>
      {words.map((it, i) => (
        <div key={i} style={{ display: "flex" }}>
          <div style={{ display: "flex", ...base, fontStyle: i === accent ? "italic" : "normal", color: i === accent ? p.accText : p.text }}>{it.w}</div>
          {it.punct && <div style={{ display: "flex", ...base, marginLeft: size * 0.2, color: p.text }}>{it.punct}</div>}
        </div>
      ))}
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
