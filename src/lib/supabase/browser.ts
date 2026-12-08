import { createBrowserClient } from "@supabase/ssr";

/**
 * Client Supabase côté navigateur. Sert UNIQUEMENT à l'authentification :
 * `signInAnonymously()`, `linkIdentity({ provider: "google" })`, `getSession()`, `signOut()`.
 * Toutes les données passent par l'API HTTP décrite dans docs/CONTRACT.md.
 */
export function getSupabaseBrowser() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
