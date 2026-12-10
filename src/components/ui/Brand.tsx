import type { CSSProperties } from "react";

/**
 * Marque KUDO · « La Voix » (docs/brand/KUDO-Systeme-de-marque.html).
 *
 * Symbole « K en trois gestes » : un fût, un point qui prend la couleur du thème, deux branches détachées qui rayonnent du centre
 * du point. Grille de 200 unités, trait 34 à 36, point r = 16, branches à ±42,5°. La géométrie ci-dessous est reprise telle quelle
 * du fichier de marque : ne pas la retoucher.
 *
 * Couleurs : le fût et les branches suivent `--sym-ink` (par défaut `currentColor`), le point suit `--sym-dot` (par défaut `--dot`,
 * donc le thème corail / bleu / rose choisi dans Réglages). Les classes `.k-*` sont dans globals.css (animation d'ouverture
 * ≤ 700 ms, uniquement si `prefers-reduced-motion` n'est pas activé).
 */

const BOX_FULL = "10 0 200 200";
const BOX_TIGHT = "10 11.5 200 177";

function Shapes({ rings }: { rings?: boolean }) {
  return (
    <>
      {rings && (
        <>
          <circle className="k-ring" cx="96" cy="100" r="16" />
          <circle className="k-ring k-r2" cx="96" cy="100" r="16" />
          <circle className="k-ring k-r3" cx="96" cy="100" r="16" />
        </>
      )}
      <rect className="k-fut" x="30" y="20" width="36" height="160" rx="18" />
      <circle className="k-pt" cx="96" cy="100" r="16" />
      <path className="k-br k-br1" d="M132 67L174 28.5" />
      <path className="k-br k-br2" d="M132 133L174 171.5" />
    </>
  );
}

/** Symbole seul (carré). `animate` joue l'ouverture une fois ; `rings` ajoute les ondes (une fois, jamais en boucle). */
export function KudoMark({
  size = 32,
  className = "",
  animate = false,
  rings = false,
  ink,
  dot,
  title,
}: {
  size?: number;
  className?: string;
  animate?: boolean;
  rings?: boolean;
  /** Couleur du fût et des branches (défaut : couleur du texte courant). */
  ink?: string;
  /** Couleur du point (défaut : point du thème). */
  dot?: string;
  title?: string;
}) {
  const style = { ...(ink ? { "--sym-ink": ink } : {}), ...(dot ? { "--sym-dot": dot } : {}) } as CSSProperties;
  return (
    <svg
      className={`k-sym${animate ? " k-anim" : ""}${rings ? " k-rings" : ""} ${className}`}
      width={size}
      height={size}
      viewBox={BOX_FULL}
      style={style}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <Shapes rings={rings} />
    </svg>
  );
}

/**
 * Logotype KUDO : le K est le symbole, puis U, D, O. La taille est celle de la police (`size`, en px). `animate` joue l'ouverture
 * (point qui rebondit, fût, branches, puis U D O en cascade) ; sans mouvement réduit seulement.
 */
export function KudoLogo({
  size = 28,
  className = "",
  animate = false,
  rings = false,
  ink,
  dot,
}: {
  size?: number;
  className?: string;
  animate?: boolean;
  rings?: boolean;
  ink?: string;
  dot?: string;
}) {
  const style = {
    fontSize: size,
    ...(ink ? { "--sym-ink": ink } : {}),
    ...(dot ? { "--sym-dot": dot } : {}),
  } as CSSProperties;
  return (
    <span className={`k-logo${animate ? " k-anim" : ""}${rings ? " k-rings" : ""} ${className}`} style={style}>
      <svg className="k-sym" viewBox={BOX_TIGHT} aria-hidden="true" focusable="false">
        <Shapes rings={rings} />
      </svg>
      <span className="k-udo" aria-hidden="true">
        <span>U</span>
        <span>D</span>
        <span>O</span>
      </span>
      <span className="sr-only">Kudo</span>
    </span>
  );
}
