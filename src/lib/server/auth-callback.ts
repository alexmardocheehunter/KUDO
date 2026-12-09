/**
 * Retour de Google (OAuth, PKCE) : échange du code contre une session, côté SERVEUR, avec une garantie :
 * le rattachement (`linkIdentity`) conserve le MÊME compte (même identifiant, mêmes votes, mêmes Kudos), jamais un second.
 *
 *  - Rattachement normal : Supabase ajoute l'identité Google au compte anonyme courant ; l'identifiant ne change pas.
 *  - Google déjà lié à un autre profil KUDO : Supabase refuse (`identity_already_exists`) ; la session anonyme reste
 *    intacte et on renvoie une erreur explicite (l'ancienne version du front annonçait un succès à tort).
 *  - Garde-fou : si, malgré tout, l'échange remplaçait un compte joueur par un autre utilisateur (hors connexion admin),
 *    la session précédente est restaurée et l'erreur `session_mismatch` est renvoyée. Aucun second profil n'est créé :
 *    `POST /api/join` répond de toute façon 409 `already_member` à un compte déjà inscrit.
 *
 * Le client Supabase est injecté (testable sans réseau). Les erreurs renvoyées au navigateur sont des codes courts
 * (`?auth_error=`) : jamais de message brut du fournisseur.
 */

export type AuthCallbackError =
  | "identity_already_exists"
  | "access_denied"
  | "oauth_error"
  | "missing_code"
  | "exchange_failed"
  | "session_mismatch";

export interface CallbackUser {
  id: string;
  is_anonymous?: boolean;
}

export interface CallbackClient {
  auth: {
    getUser(): Promise<{ data: { user: CallbackUser | null }; error: unknown }>;
    getSession(): Promise<{ data: { session: { access_token: string; refresh_token: string } | null } }>;
    exchangeCodeForSession(
      code: string,
    ): Promise<{ data: { user: CallbackUser | null } | { user: null }; error: { message?: string; code?: string } | null }>;
    setSession(tokens: { access_token: string; refresh_token: string }): Promise<unknown>;
  };
}

export interface CallbackOutcome {
  ok: boolean;
  /** Chemin relatif interne (jamais une URL absolue). */
  redirectTo: string;
  error?: AuthCallbackError;
}

export const DEFAULT_NEXT = "/sondage";

/** N'accepte que des chemins internes (jamais `//hote`, une URL absolue ou un antislash). */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || /[\u0000-\u001f]/.test(raw)) return DEFAULT_NEXT;
  return raw;
}

const withError = (next: string, error: AuthCallbackError): string => {
  const hasQuery = next.includes("?");
  return `${next}${hasQuery ? "&" : "?"}auth_error=${error}`;
};

function mapProviderError(code: string | null, message: string | null): AuthCallbackError {
  const text = `${code ?? ""} ${message ?? ""}`.toLowerCase();
  if (/identity_already_exists|already.*(linked|exist)|identity.*exist/.test(text)) return "identity_already_exists";
  if (/access_denied/.test(text)) return "access_denied";
  return "oauth_error";
}

/** `url` : adresse reçue par `/auth/callback` (`?code=…&next=…`, ou `?error=…&error_code=…` si Google/Supabase a refusé). */
export async function completeOAuthCallback(client: CallbackClient, url: URL): Promise<CallbackOutcome> {
  const next = safeNext(url.searchParams.get("next"));
  const isAdminTarget = next === "/admin" || next.startsWith("/admin/") || next.startsWith("/admin?");
  const fail = (error: AuthCallbackError): CallbackOutcome => ({ ok: false, redirectTo: withError(next, error), error });

  const providerError = url.searchParams.get("error") ?? url.searchParams.get("error_code");
  if (providerError) {
    return fail(mapProviderError(url.searchParams.get("error_code") ?? providerError, url.searchParams.get("error_description")));
  }
  const code = url.searchParams.get("code");
  if (!code) return fail("missing_code");

  // Compte et jetons courants AVANT l'échange (pour détecter, et au besoin défaire, un changement de compte).
  let before: CallbackUser | null = null;
  let previousTokens: { access_token: string; refresh_token: string } | null = null;
  try {
    before = (await client.auth.getUser()).data.user;
    previousTokens = (await client.auth.getSession()).data.session;
  } catch {
    /* pas de session précédente : connexion directe (administrateur) */
  }

  const { data, error } = await client.auth.exchangeCodeForSession(code);
  if (error) return fail(mapProviderError(error.code ?? null, error.message ?? null) === "identity_already_exists" ? "identity_already_exists" : "exchange_failed");
  const after = data.user;
  if (!after) return fail("exchange_failed");

  // Rattachement d'un compte joueur existant : l'identifiant doit rester le même (sauf connexion d'un administrateur).
  if (before && !isAdminTarget && before.id !== after.id) {
    if (previousTokens) {
      try {
        await client.auth.setSession(previousTokens);
      } catch {
        /* la session précédente n'a pas pu être restaurée : le navigateur repassera par l'inscription */
      }
    }
    return fail("session_mismatch");
  }
  return { ok: true, redirectTo: next };
}
