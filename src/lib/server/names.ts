import { z } from "zod";
import type { Db } from "./db";
import { ApiError } from "./errors";

/**
 * Filtre de prénoms : mots interdits, avec normalisation accents / casse /
 * ponctuation / lettres répétées / leetspeak simple.
 *
 * Règle de correspondance (sur la forme normalisée) :
 *  - mots de 6 lettres ou plus : interdits aussi À L'INTÉRIEUR d'un mot ;
 *  - mots plus courts : interdits seulement s'ils forment un mot à eux seuls
 *    (évite de refuser « Monique » à cause de « nique », « Cassandra »...).
 * La liste vit en base (table forbidden_names) : l'admin la complète.
 */

const LEET: Record<string, string> = {
  "0": "o",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "8": "b",
  "@": "a",
  $: "s",
  "!": "i",
  "€": "e",
};

/** Variantes de lecture d'un texte (le « 1 » peut être un i ou un l). */
function variants(text: string): string[] {
  const base = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const out = new Set<string>();
  for (const one of ["i", "l"]) {
    let s = base.replace(/[034578@$!€]/gu, (c) => LEET[c] ?? c).replace(/1/g, one);
    s = s.replace(/[^a-z]/g, "");
    out.add(s.replace(/(.)\1+/g, "$1"));
  }
  return [...out];
}

/** Forme normalisée stockée en base pour un mot interdit (a-z uniquement). */
export function normalizeForbiddenWord(word: string): string {
  return variants(word)[0];
}

export function isNameAllowed(name: string, forbidden: Iterable<string>): boolean {
  const tokens = name
    .split(/[\s.\-_'’]+/u)
    .filter(Boolean)
    .map((t) => variants(t));
  const whole = variants(name);
  for (const w of forbidden) {
    if (w.length >= 6) {
      if (whole.some((s) => s.includes(w))) return false;
    } else {
      if (whole.includes(w)) return false; // « p.u.t.e », « p u t e »
      if (tokens.some((vs) => vs.includes(w))) return false;
    }
  }
  return true;
}

// ─── Cache de la liste (60 s) ───────────────────────────────────────────

const cache = new WeakMap<Db, { at: number; words: string[] }>();
const TTL_MS = 60_000;

export async function getForbiddenWords(db: Db, now = Date.now()): Promise<string[]> {
  const hit = cache.get(db);
  if (hit && now - hit.at < TTL_MS) return hit.words;
  const words = (await db.rpc<string[] | null>("fl_forbidden_words")) ?? [];
  cache.set(db, { at: now, words });
  return words;
}

export function invalidateForbiddenWords(db: Db): void {
  cache.delete(db);
}

export async function assertNamesAllowed(db: Db, ...names: Array<string | null | undefined>): Promise<void> {
  const present = names.filter((n): n is string => !!n && n.length > 0);
  if (present.length === 0) return;
  const words = await getForbiddenWords(db);
  for (const n of present) {
    if (!isNameAllowed(n, words)) {
      throw new ApiError("name_not_allowed", "Ce prénom n'est pas autorisé. Choisis-en un autre.");
    }
  }
}

// ─── Schémas de validation ──────────────────────────────────────────────

const collapse = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();

/** Prénom affiché (« Awa », « Awa K. ») : lettres, espace, tiret, apostrophe, point. 2 à 30 caractères. */
export const displayNameSchema = z
  .string()
  .transform(collapse)
  .pipe(
    z
      .string()
      .min(2, "Ton prénom doit faire au moins 2 caractères.")
      .max(30, "Ton prénom doit faire 30 caractères au maximum.")
      .regex(/^\p{L}[\p{L}\p{M}'’.\- ]*$/u, "Utilise seulement des lettres, espaces, tirets et apostrophes.")
      .refine((s) => (s.match(/\p{L}/gu) ?? []).length >= 2, "Ton prénom doit contenir au moins 2 lettres."),
  );

/** Surnom de classe facultatif (« Le Pro », « Mamie »). Chaîne vide = pas de surnom. */
export const classNicknameSchema = z
  .string()
  .transform(collapse)
  .pipe(
    z
      .string()
      .max(30, "Ton surnom doit faire 30 caractères au maximum.")
      .refine(
        (s) => s === "" || (s.length >= 2 && /^[\p{L}\p{N}][\p{L}\p{M}\p{N}'’.\- ]*$/u.test(s)),
        "Utilise seulement des lettres, chiffres, espaces, tirets et apostrophes (2 caractères minimum).",
      ),
  );
