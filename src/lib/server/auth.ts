import type { SupabaseClient } from "@supabase/supabase-js";
import type { ServerConfig } from "./config";
import { ApiError } from "./errors";

export interface AuthUser {
  id: string;
  isAnonymous: boolean;
  email: string | null;
  /** Fournisseurs liés (app_metadata signé). */
  providers: string[];
  /**
   * E-mail de l'identité Google LIÉE, tel que fourni par Google (mode « strict » seulement :
   * vérifié auprès du serveur d'authentification). Sert à l'autorisation admin.
   */
  googleEmail: string | null;
}

export type AuthMode = "claims" | "strict";

export interface AuthProvider {
  /** Identifie l'appelant à partir de la session (cookies). null si absent / invalide. */
  getUser(request: Request, mode?: AuthMode): Promise<AuthUser | null>;
  /** Supprime le compte d'authentification (suppression de compte). */
  deleteUser(userId: string): Promise<void>;
  /** Efface les cookies de session de ce navigateur (sans appel réseau obligatoire). */
  signOut(): Promise<void>;
}

/**
 * Admin = compte Google LIÉ dont l'e-mail figure dans ADMIN_EMAILS.
 * Mode strict : e-mail de l'identité Google (non modifiable par l'utilisateur).
 * Mode claims (simple indicateur d'interface `Me.isAdmin`) : e-mail du jeton + fournisseur google.
 * Les routes /api/admin/* utilisent TOUJOURS le mode strict.
 */
export function isAdminUser(user: AuthUser, config: Pick<ServerConfig, "adminEmails">): boolean {
  if (user.isAnonymous || config.adminEmails.size === 0) return false;
  if (user.googleEmail) return config.adminEmails.has(user.googleEmail.toLowerCase());
  return !!user.email && user.providers.includes("google") && config.adminEmails.has(user.email.toLowerCase());
}

type Identity = { provider?: string; identity_data?: Record<string, unknown> | null };

export function supabaseAuthProvider(
  getServerClient: () => Promise<SupabaseClient>,
  admin: () => SupabaseClient,
): AuthProvider {
  return {
    async getUser(_request, mode = "claims") {
      const supabase = await getServerClient();
      if (mode === "strict") {
        const { data, error } = await supabase.auth.getUser();
        if (error || !data.user) return null;
        const u = data.user;
        const google = (u.identities as Identity[] | undefined)?.find((i) => i.provider === "google");
        const gEmail = google?.identity_data?.email;
        const verified = google?.identity_data?.email_verified;
        return {
          id: u.id,
          isAnonymous: u.is_anonymous === true,
          email: u.email ?? null,
          providers: ((u.app_metadata?.providers as string[] | undefined) ?? []).map(String),
          googleEmail: typeof gEmail === "string" && verified !== false ? gEmail.toLowerCase() : null,
        };
      }
      const { data, error } = await supabase.auth.getClaims();
      if (error || !data?.claims?.sub) return null;
      const c = data.claims;
      return {
        id: c.sub,
        isAnonymous: c.is_anonymous === true,
        email: typeof c.email === "string" ? c.email : null,
        providers: ((c.app_metadata?.providers as string[] | undefined) ?? []).map(String),
        googleEmail: null,
      };
    },
    async signOut() {
      try {
        const supabase = await getServerClient();
        await supabase.auth.signOut({ scope: "local" });
      } catch {
        /* le compte n'existe plus : les cookies expireront d'eux-mêmes */
      }
    },
    async deleteUser(userId) {
      const { error } = await admin().auth.admin.deleteUser(userId);
      if (error && !/not.?found/i.test(error.message)) {
        throw new ApiError("internal", "Suppression du compte impossible pour le moment.");
      }
    },
  };
}
