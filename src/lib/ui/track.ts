"use client";

import { trackEvent, type ClientEvent } from "@/lib/api";
import { lsGet, lsSet } from "./storage";

/**
 * Suivi des étapes (entonnoir) : `POST /api/events`, jamais bloquant pour l'écran.
 * `once` : n'envoie l'événement qu'une fois par navigateur (ex. fenêtre d'installation affichée).
 * Le navigateur n'envoie que des étapes d'interface (`share_intent`, installation, notifications, compte sécurisé) :
 * inscription, premier vote, session terminée, visites et parrainages qualifiés sont déduits côté serveur.
 * `share_intent` = un clic sur « Partager », JAMAIS une preuve de diffusion.
 */
export function track(event: ClientEvent, opts: { once?: boolean } = {}) {
  if (opts.once) {
    const k = `fl_ev_${event}`;
    if (lsGet(k)) return;
    lsSet(k, "1");
  }
  trackEvent(event).catch((e) => {
    // Suivi non bloquant : l'erreur n'interrompt pas l'écran, mais elle reste visible dans la console (rien n'est masqué).
    if (process.env.NODE_ENV !== "production") console.warn(`[kudo] suivi « ${event} » non envoyé`, e);
  });
}
