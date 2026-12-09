import type { NextConfig } from "next";

/**
 * Polices des cartes de partage (lues avec fs par src/lib/share-card/fonts.ts, chemins littéraux).
 * Le traçage de Vercel les repère déjà ; cette liste explicite garantit qu'elles sont embarquées dans chaque fonction
 * qui rend une carte ou l'aperçu de lien (/api/share/*, /j/[code]/opengraph-image, aperçus simulés).
 */
const CARD_FONTS = ["./src/lib/share-card/fonts/*.woff"];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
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
