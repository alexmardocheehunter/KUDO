import { isApiError } from "./client";

/** Messages d'erreur courts, sans jargon, en français (le texte du serveur n'est utilisé qu'en dernier recours). */
const MESSAGES: Record<string, string> = {
  network: "Pas de connexion. Vérifie ton réseau et réessaie.",
  unauthenticated: "Ta session a expiré. Reviens par le lien de ta communauté.",
  forbidden: "Tu n'as pas accès à cette page ou à cette action pour le moment.",
  not_found: "On ne trouve pas ça. Le lien n'est peut-être plus valable.",
  validation: "Il y a un souci avec ce que tu as saisi. Vérifie et réessaie.",
  adult_required: "Kudo est réservé aux 18 ans et plus. Coche la case pour continuer.",
  name_not_allowed: "Ce prénom n'est pas accepté. Mets ton vrai prénom, sans surnom ni emoji.",
  already_member: "Tu es déjà dans une communauté.",
  promo_not_open: "Ta communauté n'est pas encore ouverte. Invite des membres pour l'ouvrir !",
  pause_active: "La prochaine session n'est pas encore disponible. Reviens à la fin du compte à rebours.",
  shuffle_used: "Tu as déjà mélangé cette question.",
  rate_limited: "Doucement, trop de demandes d'un coup. Réessaie dans un instant.",
  conflict: "Ça a changé entre-temps. Recharge et réessaie.",
  internal: "Oups, un souci de notre côté. Réessaie dans un instant.",
};

export function friendlyError(e: unknown, fallback = MESSAGES.internal): string {
  if (isApiError(e)) return MESSAGES[e.code] ?? (e.message || fallback);
  return fallback;
}
