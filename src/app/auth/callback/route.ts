import { NextResponse, type NextRequest } from "next/server";
import { completeOAuthCallback, type CallbackClient } from "@/lib/server/auth-callback";
import { createSupabaseServer } from "@/lib/supabase/server";

/**
 * Retour OAuth Google (rattachement du compte anonyme, ou connexion d'un admin). L'échange du code se fait ici, côté
 * serveur, avec vérification que le compte reste le MÊME (voir src/lib/server/auth-callback.ts). Réponse : redirection 303
 * vers `?next=` (chemin interne), avec `?auth_error=<code>` en cas d'échec ; jamais de page intermédiaire.
 */
export async function GET(request: NextRequest) {
  let target: string;
  try {
    const supabase = (await createSupabaseServer()) as unknown as CallbackClient;
    target = (await completeOAuthCallback(supabase, new URL(request.url))).redirectTo;
  } catch (e) {
    console.error("[auth/callback] échec inattendu", (e as Error).message);
    target = "/?auth_error=oauth_error";
  }
  return NextResponse.redirect(new URL(target, request.url), { status: 303, headers: { "Cache-Control": "private, no-store" } });
}
