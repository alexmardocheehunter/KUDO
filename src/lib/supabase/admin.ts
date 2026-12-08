import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

/**
 * Client Supabase « service » : contourne la RLS. À utiliser UNIQUEMENT côté
 * serveur (Route Handlers). La clé SUPABASE_SERVICE_ROLE_KEY ne doit jamais
 * être préfixée NEXT_PUBLIC_ ni envoyée au navigateur.
 */
export function createSupabaseAdmin(): SupabaseClient {
  if (typeof window !== "undefined") {
    throw new Error("createSupabaseAdmin() ne doit jamais être appelé dans le navigateur.");
  }
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis côté serveur.");
  }
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}
