import { API_MOCKS, api } from "./client";

/**
 * Authentification côté navigateur. Le client Supabase n'est chargé qu'à la demande (import dynamique) :
 * l'écran de sondage n'embarque pas ce code. En mode simulé, rien n'est chargé.
 */

async function supabase() {
  const { getSupabaseBrowser } = await import("@/lib/supabase/browser");
  return getSupabaseBrowser();
}

export class AuthFlowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthFlowError";
  }
}

/** Compte anonyme créé en silence au premier « Commencer » (aucune connexion demandée avant le premier vote). */
export async function ensureAnonymousSession(): Promise<void> {
  if (API_MOCKS) return;
  const sb = await supabase();
  const { data } = await sb.auth.getSession();
  if (data.session) return;
  const { error } = await sb.auth.signInAnonymously();
  if (error) throw new AuthFlowError("Impossible de démarrer ta session. Réessaie dans un instant.");
}

function callbackUrl(next: string): string {
  return `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
}

/**
 * « Ne perds pas tes flammes » : lie le compte anonyme à Google (`linkIdentity`).
 * Renvoie "done" (mode simulé) ou "redirecting" (le navigateur part vers Google).
 */
export async function linkGoogle(next = "/reglages"): Promise<"done" | "redirecting"> {
  if (API_MOCKS) {
    await api<void>("POST", "/api/__mock/secure");
    return "done";
  }
  const sb = await supabase();
  const { error } = await sb.auth.linkIdentity({ provider: "google", options: { redirectTo: callbackUrl(next) } });
  if (error) {
    const msg = /already|exist/i.test(error.message)
      ? "Ce compte Google est déjà utilisé par un autre profil Flamme."
      : "La connexion avec Google n'a pas marché. Réessaie.";
    throw new AuthFlowError(msg);
  }
  return "redirecting";
}

/** Connexion Google d'un administrateur (sans session anonyme préalable). */
export async function signInWithGoogle(next = "/admin"): Promise<"done" | "redirecting"> {
  if (API_MOCKS) return "done";
  const sb = await supabase();
  const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: callbackUrl(next) } });
  if (error) throw new AuthFlowError("La connexion avec Google n'a pas marché. Réessaie.");
  return "redirecting";
}

/** Fin du retour OAuth : le client échange le code contre une session (détection auto dans l'URL). */
export async function completeAuthCallback(): Promise<boolean> {
  if (API_MOCKS) return true;
  const sb = await supabase();
  const { data, error } = await sb.auth.getSession();
  return !error && !!data.session;
}

export async function signOut(): Promise<void> {
  if (API_MOCKS) return;
  const sb = await supabase();
  await sb.auth.signOut();
}
