import type { PushPayload } from "@/lib/contracts/types";

/**
 * Messages push AUTORISÉS (SPEC § « Notifications et relances honnêtes »).
 * Le texte est construit ici à partir du `kind` : ni un client, ni une
 * route d'API ne peut envoyer un texte libre. Chaque message est signé
 * « Flamme » (title) et correspond à un événement RÉEL : jamais de faux
 * vote, jamais de faux message présenté comme venant d'un camarade.
 *
 *  spec : « Ta promo a 3 nouveaux inscrits »        → promo_new_members
 *  spec : « Nouvelle session disponible »           → session_ready
 *  spec : « Le classement de la semaine est sorti » → weekly_leaderboard
 *  spec : « Flamme de bienvenue de l'équipe Flamme » → welcome
 *  ajout : « Tu as reçu une nouvelle flamme »       → flame_delivered
 *          (réelle, livrée par lots ; découle de « Active les notifs pour savoir
 *           quand quelqu'un te choisit » — à confirmer par Alex, désactivable
 *           via le réglage pushFlameEnabled)
 */
export const PUSH_KINDS = [
  "flame_delivered",
  "welcome",
  "session_ready",
  "promo_new_members",
  "weekly_leaderboard",
] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

export const PUSH_TITLE = "Flamme";

/** Pages ouvertes au clic (chemins relatifs du front). */
export const PUSH_URLS: Record<PushKind, string> = {
  flame_delivered: "/flammes",
  welcome: "/flammes",
  session_ready: "/sondage",
  promo_new_members: "/sondage",
  weekly_leaderboard: "/classement",
};

export function isPushKind(v: unknown): v is PushKind {
  return typeof v === "string" && (PUSH_KINDS as readonly string[]).includes(v);
}

export function buildPushPayload(kind: PushKind, count = 1): PushPayload {
  const n = Math.max(1, Math.floor(count));
  let body: string;
  switch (kind) {
    case "flame_delivered":
      body = n > 1 ? `Tu as reçu ${n} nouvelles flammes` : "Tu as reçu une nouvelle flamme";
      break;
    case "welcome":
      body = "Flamme de bienvenue de l'équipe Flamme : un compliment t'attend";
      break;
    case "session_ready":
      body = "Nouvelle session disponible";
      break;
    case "promo_new_members":
      body = `Ta promo a ${n} nouveaux inscrits`;
      break;
    case "weekly_leaderboard":
      body = "Le classement de la semaine est sorti";
      break;
  }
  return { title: PUSH_TITLE, body, url: PUSH_URLS[kind], tag: `flamme-${kind}` };
}
