import { isApiError } from "./client";

/** Messages d'erreur courts, sans jargon, en français (le texte du serveur n'est utilisé qu'en dernier recours). */
const MESSAGES: Record<string, string> = {
  network: "Pas de connexion. Vérifie ton réseau et réessaie.",
  unauthenticated: "Ta session a expiré. Reviens par le lien de ta promo.",
  forbidden: "Tu n'as pas accès à cette page.",
  not_found: "On ne trouve pas ça. Le lien n'est peut-être plus valable.",
  validation: "Il y a un souci avec ce que tu as saisi. Vérifie et réessaie.",
  adult_required: "Flamme est réservé aux 18 ans et plus. Coche la case pour continuer.",
  name_not_allowed: "Ce prénom n'est pas accepté. Mets ton vrai prénom, sans surnom ni emoji.",
  already_member: "Tu es déjà dans une promo.",
  promo_not_open: "Ta promo n'est pas encore ouverte. Invite tes camarades pour l'ouvrir !",
  pause_active: "La prochaine session n'est pas encore débloquée.",
  shuffle_used: "Tu as déjà mélangé cette question.",
  photo_rejected: "Cette photo n'a pas passé la vérification. Essaie-en une autre, bien nette et appropriée.",
  rate_limited: "Doucement, trop de demandes d'un coup. Réessaie dans un instant.",
  conflict: "Ça a changé entre-temps. Recharge et réessaie.",
  internal: "Oups, un souci de notre côté. Réessaie dans un instant.",
};

export function friendlyError(e: unknown, fallback = MESSAGES.internal): string {
  if (isApiError(e)) return MESSAGES[e.code] ?? (e.message || fallback);
  return fallback;
}
