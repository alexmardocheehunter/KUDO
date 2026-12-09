import type { NextConfig } from "next";

/**
 * Polices des cartes de partage (lues avec fs par src/lib/share-card/fonts.ts, chemins littéraux).
 * Le traçage de Vercel les repère déjà ; cette liste explicite garantit qu'elles sont embarquées dans chaque fonction
 * qui rend une carte ou l'aperçu de lien (/api/share/*, /j/[code]/opengraph-image, aperçus simulés).
 */
const CARD_FONTS = ["./src/lib/share-card/fonts/*.woff"];

/**
 * En-têtes de sécurité (appliqués à toutes les routes). Voir docs/BACKEND.md § « En-têtes de sécurité » et
 * tests/backend/unit-security-headers.test.ts (qui appelle `headers()` ci-dessous).
 *
 * CSP statique (pas de nonce) : les pages sont pré-rendues (cacheComponents) et un nonce imposerait le rendu dynamique
 * partout (voir node_modules/next/dist/docs/app/guides/content-security-policy.md, « Without Nonces »). Next injecte donc
 * de petits scripts en ligne : `script-src 'unsafe-inline'` est nécessaire ; tout le reste est fermé :
 *  - scripts / iframes : seulement ce site et Cloudflare Turnstile (https://challenges.cloudflare.com) ;
 *  - connexions : ce site, Supabase (URL du projet lue dans NEXT_PUBLIC_SUPABASE_URL, sinon *.supabase.co) et Turnstile ;
 *  - Google OAuth : redirections de navigation (fenêtre entière), aucun domaine Google n'est chargé dans la page ;
 *    `form-action` l'autorise par précaution ;
 *  - polices : locales (`font-src 'self'`), aucune police tierce ;
 *  - `frame-ancestors 'none'` (+ X-Frame-Options: DENY pour les anciens navigateurs) : le site ne s'affiche dans aucun cadre.
 */
export function buildCsp(env: NodeJS.ProcessEnv = process.env): string {
  const dev = env.NODE_ENV === "development";
  const turnstile = "https://challenges.cloudflare.com";

  const connect = new Set<string>(["'self'", turnstile]);
  let supabaseOrigin: URL | null = null;
  try {
    if (env.NEXT_PUBLIC_SUPABASE_URL) supabaseOrigin = new URL(env.NEXT_PUBLIC_SUPABASE_URL);
  } catch {
    /* URL invalide : on retombe sur *.supabase.co */
  }
  if (supabaseOrigin) {
    connect.add(supabaseOrigin.origin);
    connect.add(`${supabaseOrigin.protocol === "https:" ? "wss:" : "ws:"}//${supabaseOrigin.host}`);
  } else {
    connect.add("https://*.supabase.co");
    connect.add("wss://*.supabase.co");
  }
  if (dev) {
    connect.add("ws://localhost:*");
    connect.add("http://localhost:*");
    connect.add("http://127.0.0.1:*");
  }

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", turnstile, ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "blob:", "data:"],
    "font-src": ["'self'", "data:"],
    "connect-src": [...connect],
    "frame-src": [turnstile],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "media-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'", "https://accounts.google.com"],
    "frame-ancestors": ["'none'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`);
  if (!dev) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}

export function buildSecurityHeaders(env: NodeJS.ProcessEnv = process.env): Array<{ key: string; value: string }> {
  const dev = env.NODE_ENV === "development";
  return [
    { key: "Content-Security-Policy", value: buildCsp(env) },
    // HSTS : sans effet en HTTP local ; 2 ans, sous-domaines compris (pas de `preload` : engagement irréversible à décider à part).
    ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), interest-cohort=()",
    },
  ];
}

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [{ source: "/:path*", headers: buildSecurityHeaders() }];
  },
  outputFileTracingIncludes: {
    "/api/share/**": CARD_FONTS,
    "/j/**": CARD_FONTS,
    "/mock/share/**": CARD_FONTS,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
