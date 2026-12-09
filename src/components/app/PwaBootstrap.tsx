"use client";

import { useEffect } from "react";

// Condition littérale (pas d'import du client API) : le layout racine reste léger.
const API_MOCKS = process.env.NEXT_PUBLIC_API_MOCKS === "1";

/**
 * Enregistre le service worker (cache minimal + notifications push).
 * Désactivé en développement (il masquerait les rechargements) et en mode simulé (aucune notification réelle).
 * La logique PWA est chargée à la demande : elle ne pèse pas dans le JS initial des pages publiques.
 */
export function PwaBootstrap() {
  useEffect(() => {
    // Mode simulé : retient `?fl_platform=` dès la première page, même si l'écran d'arrivée ne lit pas la plateforme.
    if (API_MOCKS) void import("@/lib/ui/platform").then((m) => m.readPlatform());
    if (process.env.NODE_ENV !== "production" || API_MOCKS) return;
    const run = () => void import("@/lib/ui/pwa").then((m) => m.registerServiceWorker());
    if (document.readyState === "complete") run();
    else window.addEventListener("load", run, { once: true });
  }, []);
  return null;
}
