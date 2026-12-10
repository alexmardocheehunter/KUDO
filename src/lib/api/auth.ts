import { API_MOCKS, api } from "./client";

/**
 * Authentification côté navigateur. Le client Supabase n'est chargé qu'à la demande (import dynamique) :
 * l'écran de sondage n'embarque pas ce code. En mode simulé, rien n'est chargé.
 */

async function supabase() {
  const { getSupabaseBrowser } = await import("@/lib/supabase/browser");
  return getSupabaseBrowser();
}

/** Clé publique Cloudflare Turnstile. Absente (développement, mode simulé) : aucun widget, aucun jeton. */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "";

export class AuthFlowError extends Error {
  /** `captcha` : la vérification Turnstile est à refaire (jeton absent, expiré ou refusé). */
  readonly kind: "captcha" | "other";
  constructor(message: string, kind: "captcha" | "other" = "other") {
    super(message);
    this.name = "AuthFlowError";
    this.kind = kind;
  }
}

/**
 * Compte anonyme créé en silence au premier « Commencer » (aucune connexion demandée avant le premier vote, aucun mot de passe).
 * Si `NEXT_PUBLIC_TURNSTILE_SITE_KEY` est défini, le jeton Turnstile est transmis à Supabase Auth (`captchaToken`) ;
 * sinon aucun jeton n'est envoyé (dev). Une session existante est réutilisée : aucun second compte.
 */
export async function ensureAnonymousSession(captchaToken?: string): Promise<void> {
  if (API_MOCKS) return;
  const sb = await supabase();
  const { data } = await sb.auth.getSession();
  if (data.session) return;
  if (TURNSTILE_SITE_KEY && !captchaToken) {
    throw new AuthFlowError("La vérification de sécurité n'est pas terminée. Patiente un instant ou relance-la.", "captcha");
  }
  const { error } = await sb.auth.signInAnonymously({ options: captchaToken ? { captchaToken } : undefined });
  if (error) {
    if (/captcha/i.test(error.message)) {
      throw new AuthFlowError("La vérification de sécurité a échoué ou expiré. Relance-la puis réessaie.", "captcha");
    }
    throw new AuthFlowError("Impossible de démarrer ta session. Réessaie dans un instant.");
  }
}

function callbackUrl(next: string): string {
  return `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
}

/**
 * « Sécuriser mon compte » : rattache Google au MÊME compte anonyme (`linkIdentity`), jamais un second compte :
 * les Kudos et les votes sont conservés. Renvoie "done" (mode simulé) ou "redirecting" (le navigateur part vers Google).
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
      ? "Ce compte Google est déjà rattaché à un autre profil Kudo. Rien n'a été fusionné : tes Kudos et tes votes restent sur ce compte."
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

/** Vérifie l'e-mail du compte et revient au formulaire de demande de promotion. */
export async function verifyPromoRequestEmail(email: string, captchaToken?: string): Promise<void> {
  if (API_MOCKS) throw new AuthFlowError("La vérification d’e-mail n’est pas disponible en mode démo.");
  const sb = await supabase();
  const { data } = await sb.auth.getUser();
  const redirectTo = callbackUrl("/creer-promotion");
  if (data.user?.is_anonymous) {
    const { error } = await sb.auth.updateUser({ email: email.trim().toLowerCase() }, { emailRedirectTo: redirectTo });
    if (error) throw new AuthFlowError(/already|exist/i.test(error.message)
      ? "Cet e-mail est déjà associé à un autre compte Kudo. Connecte-toi à ce compte pour continuer."
      : "Impossible d’envoyer le lien de vérification. Vérifie l’adresse puis réessaie.");
  } else {
    const { error } = await sb.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { emailRedirectTo: redirectTo, shouldCreateUser: true, captchaToken },
    });
    if (error) throw new AuthFlowError(/captcha/i.test(error.message)
      ? "La vérification anti-robots a expiré. Relance-la puis réessaie."
      : "Impossible d’envoyer le lien de vérification. Vérifie l’adresse puis réessaie.", /captcha/i.test(error.message) ? "captcha" : "other");
  }
}

export async function getVerifiedEmail(): Promise<string | null> {
  if (API_MOCKS) return null;
  const sb = await supabase();
  const { data, error } = await sb.auth.getUser();
  if (error || !data.user || data.user.is_anonymous || !data.user.email_confirmed_at) return null;
  return data.user.email ?? null;
}

export async function signOut(): Promise<void> {
  if (API_MOCKS) return;
  const sb = await supabase();
  await sb.auth.signOut();
}
