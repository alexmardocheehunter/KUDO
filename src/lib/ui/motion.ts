/** Vrai si la personne a demandé moins de mouvement : les transitions longues sont alors sautées (le contenu reste identique). */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
