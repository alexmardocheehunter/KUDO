import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Rafraîchit la session Supabase (cookies) avant le rendu, pour que les Route Handlers et les
 * pages reçoivent un jeton valide. Ne protège aucune page : l'autorisation est faite par les
 * Route Handlers (src/lib/server/http.ts) et par les fonctions SQL.
 *
 * Sans cookie de session (visiteur qui n'a pas encore créé de compte anonyme), on ne fait rien :
 * aucun appel réseau pour la plupart des visites de lien d'invitation.
 */
export async function proxy(request: NextRequest) {
  const hasSession = request.cookies.getAll().some((c) => c.name.startsWith("sb-"));
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!hasSession || !url || !key) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        // La requête transmise au reste de l'application porte déjà le jeton rafraîchi.
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        // Une réponse qui pose des cookies d'authentification ne doit jamais être mise en cache (CDN).
        for (const [k, v] of Object.entries(headers)) response.headers.set(k, v);
      },
    },
  });

  // Vérifie la signature du jeton localement et le renouvelle s'il est proche de l'expiration.
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  matcher: [
    // Tout sauf les fichiers statiques et le service worker (inutile de rafraîchir la session pour eux).
    "/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|css|js|map)$).*)",
  ],
};
