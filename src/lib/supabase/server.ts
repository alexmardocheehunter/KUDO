import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * Client Supabase côté serveur lié à la session de l'utilisateur (cookies).
 * Sert UNIQUEMENT à identifier le joueur (`auth.getClaims()` / `auth.getUser()`) :
 * toutes les données passent par les fonctions SQL appelées avec la clé service
 * (voir admin.ts). Un client par requête, jamais partagé entre requêtes.
 */
export async function createSupabaseServer() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Appelé depuis un contexte en lecture seule : le rafraîchissement
            // de session est fait par src/proxy.ts.
          }
        },
      },
    },
  );
}
