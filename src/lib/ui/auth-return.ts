"use client";

import { useEffect, useSyncExternalStore } from "react";
import { lsGet, lsRemove, lsSet } from "./storage";

/**
 * Retour de Google (`/auth/callback` est un Route Handler serveur, il redirige vers `?next=`).
 *  - Échec : l'adresse de retour porte `?auth_error=<code>`. On lit ce paramètre UNE fois, on affiche un message clair
 *    (jamais le code ni du texte venu de l'adresse : seuls les codes connus sont traduits, le reste = message générique),
 *    puis on nettoie l'adresse.
 *  - Réussite : aucun marqueur dans l'adresse. Avant de partir chez Google on note « rattachement en cours » ; au retour,
 *    la réussite n'est annoncée (toast + événement `account_secured`) que si le serveur dit que le compte n'est plus
 *    anonyme. On n'annonce donc jamais un succès à tort.
 */

export const AUTH_ERROR_PARAM = "auth_error";
const PENDING_KEY = "fl_secure_pending";
/** Au-delà de ce délai, un « rattachement en cours » oublié est ignoré. */
const PENDING_TTL_MS = 15 * 60 * 1000;

export type AuthErrorContext = "player" | "admin";

const GENERIC_PLAYER = "La connexion avec Google n'a pas marché. Réessaie dans un instant : rien n'a changé sur ton compte.";
const GENERIC_ADMIN = "La connexion avec Google n'a pas marché. Réessaie avec le compte Google déclaré par l'équipe.";

/** Message lisible pour un code `auth_error` (aucun jargon technique ; un code inconnu donne le message générique). */
export function authErrorMessage(code: string, context: AuthErrorContext = "player"): string {
  if (context === "admin") {
    return code === "access_denied" ? "Connexion Google annulée." : GENERIC_ADMIN;
  }
  switch (code) {
    case "identity_already_exists":
      return "Ce compte Google est déjà rattaché à un autre profil Kudo. Rien n'a été fusionné : tes Kudos et tes votes restent sur ton profil actuel.";
    case "access_denied":
      return "Connexion Google annulée. Rien n'a changé sur ton profil.";
    case "session_mismatch":
      return "Ce compte Google ne correspond pas à ton profil actuel, donc on ne l'a pas relié. Ton profil, tes Kudos et tes votes n'ont pas changé.";
    default:
      return GENERIC_PLAYER;
  }
}

/* ---- Capture de ?auth_error (une fois, partagée entre les écrans : elle survit à une redirection interne) ---- */

let captured: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Lit `?auth_error=` dans l'adresse courante, la retient et nettoie l'adresse (les autres paramètres restent). Idempotent. */
export function captureAuthError(): string | null {
  if (typeof window === "undefined") return captured;
  const url = new URL(window.location.href);
  const code = url.searchParams.get(AUTH_ERROR_PARAM);
  if (code === null) return captured;
  captured = code || "oauth_error";
  clearSecurePending();
  url.searchParams.delete(AUTH_ERROR_PARAM);
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  emit();
  return captured;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Code d'échec du retour Google (ou null) + `dismiss`. À appeler dans un composant client monté au retour. */
export function useAuthError(): { code: string | null; dismiss: () => void } {
  const code = useSyncExternalStore(
    subscribe,
    () => captured,
    () => null,
  );
  useEffect(() => {
    captureAuthError();
  }, []);
  return {
    code,
    dismiss: () => {
      captured = null;
      emit();
    },
  };
}

/* ---- Rattachement en cours (pour ne confirmer le succès qu'au retour, et seulement s'il est réel) ---- */

export function markSecurePending() {
  lsSet(PENDING_KEY, String(Date.now()));
}

export function clearSecurePending() {
  lsRemove(PENDING_KEY);
}

export function hasSecurePending(): boolean {
  const raw = lsGet(PENDING_KEY);
  if (!raw) return false;
  const at = Number(raw);
  if (!Number.isFinite(at) || Date.now() - at > PENDING_TTL_MS) {
    clearSecurePending();
    return false;
  }
  return true;
}
