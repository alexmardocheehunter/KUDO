import type { PushPayload } from "@/lib/contracts/types";

/**
 * Messages push AUTORISÉS. Le texte est construit ici à partir du `kind` : ni un client, ni une route
 * d'API ne peut envoyer un texte libre. Chaque message est signé « Kudo » (title), correspond à un
 * événement RÉEL et reste GÉNÉRIQUE : aucune question, aucun prénom, aucun indice sur la personne qui
 * a donné le Kudo (anonymat réel). Jamais de faux vote, jamais de faux message présenté comme venant d'un camarade.
 *
 *  new_kudo      : « Nouveau Kudo » (opt-in : seulement si l'utilisateur a activé les notifications ;
 *                  une seule notification par lot livré ; désactivable via le réglage pushFlameEnabled)
 *  welcome       : Kudo de bienvenue de l'équipe (présenté comme tel)
 *  session_ready : « Nouvelle session disponible » (pause écoulée)
 *  promo_new_members : « Ta communauté a N nouveaux inscrits » (vrai nombre, à partir de 3)
 *
 * Plafond : 2 par jour toutes catégories confondues, silence 22 h – 7 h (Africa/Abidjan) : appliqués par
 * `fl_push_plan` / `fl_push_reserve` (docs/DB-CONTRACT.md) et revérifiés par le dispatcher (dispatch.ts).
 */
export const PUSH_KINDS = ["new_kudo", "welcome", "session_ready", "promo_new_members", "promo_opened"] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

export const PUSH_TITLE = "Kudo";

/** Pages ouvertes au clic (chemins relatifs du front : l'écran des Kudos reçus reste `/flammes`). */
export const PUSH_URLS: Record<PushKind, string> = {
  new_kudo: "/flammes",
  welcome: "/flammes",
  session_ready: "/sondage",
  promo_new_members: "/sondage",
  promo_opened: "/sondage",
};

export function isPushKind(v: unknown): v is PushKind {
  return typeof v === "string" && (PUSH_KINDS as readonly string[]).includes(v);
}

/** Anciennes catégories du plan SQL (v1) : acceptées et converties, jamais affichées telles quelles. */
const LEGACY_KINDS: Record<string, PushKind | null> = {
  flame_delivered: "new_kudo",
  weekly_leaderboard: null, // classement supprimé : aucun message
};

/** Catégorie envoyable à partir de celle proposée par le plan SQL ; null = ne rien envoyer. */
export function normalizePushKind(kind: unknown): PushKind | null {
  if (isPushKind(kind)) return kind;
  if (typeof kind === "string" && kind in LEGACY_KINDS) return LEGACY_KINDS[kind];
  return null;
}

/** Tag de lot accepté (`kudo:<epoch>` posé par `fl_push_plan`) : lettres minuscules, chiffres, `:`, `_`, `-`. */
const BATCH_TAG_RE = /^[a-z0-9:_-]{1,64}$/;

/**
 * `batchTag` : étiquette du lot proposée par `fl_push_plan` (une notification par lot : deux lots différents ne se
 * remplacent pas dans le tiroir de notifications). Rejetée si elle contient autre chose que des caractères sûrs.
 */
export function buildPushPayload(kind: PushKind, count = 1, batchTag?: string | null): PushPayload {
  const n = Math.max(1, Math.floor(count));
  let body: string;
  switch (kind) {
    case "new_kudo":
      body = "Nouveau Kudo";
      break;
    case "welcome":
      body = "Un Kudo de bienvenue de l'équipe t'attend";
      break;
    case "session_ready":
      body = "Nouvelle session disponible";
      break;
    case "promo_new_members":
      body = `Ta communauté a ${n} nouveaux inscrits`;
      break;
    case "promo_opened":
      body = "Ta promotion est ouverte. À toi de jouer !";
      break;
  }
  // Une notification par lot : le tag (et le `tag` Web Push) est celui de la catégorie, jamais de contenu privé.
  const tag = batchTag && BATCH_TAG_RE.test(batchTag) ? batchTag : `kudo-${kind}`;
  return { title: PUSH_TITLE, body, url: PUSH_URLS[kind], tag };
}
