"use client";

import type { FunnelEvent } from "@/lib/contracts/types";
import { trackEvent } from "@/lib/api";
import { lsGet, lsSet } from "./storage";

/**
 * Suivi des étapes (entonnoir) : `POST /api/events`, jamais bloquant, erreurs avalées.
 * `once` : n'envoie l'événement qu'une fois par navigateur (ex. fenêtre d'installation affichée).
 * `join`, `first_vote` et `return_d7` sont déduits côté serveur : le front ne les envoie pas.
 */
export function track(event: FunnelEvent, opts: { once?: boolean } = {}) {
  if (opts.once) {
    const k = `fl_ev_${event}`;
    if (lsGet(k)) return;
    lsSet(k, "1");
  }
  trackEvent(event).catch(() => {});
}
