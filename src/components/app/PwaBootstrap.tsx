"use client";

import { useEffect } from "react";
import { API_MOCKS } from "@/lib/api";
import { readPlatform } from "@/lib/ui/platform";
import { registerServiceWorker } from "@/lib/ui/pwa";

/**
 * Enregistre le service worker (cache minimal + notifications push).
 * Désactivé en développement (il masquerait les rechargements) et en mode simulé (aucune notification réelle).
 */
export function PwaBootstrap() {
  useEffect(() => {
    // Mode simulé : retient `?fl_platform=` dès la première page, même si l'écran d'arrivée ne lit pas la plateforme.
    if (API_MOCKS) readPlatform();
    if (process.env.NODE_ENV !== "production" || API_MOCKS) return;
    const run = () => void registerServiceWorker();
    if (document.readyState === "complete") run();
    else window.addEventListener("load", run, { once: true });
  }, []);
  return null;
}
