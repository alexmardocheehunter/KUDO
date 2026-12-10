import { json, rateLimit, route } from "@/lib/server/http";
import { promoSearchQuerySchema } from "@/lib/server/schemas";

interface PublicPromoSearchRow {
  id: string;
  etablissement: string;
  filiere: string;
  niveau: string;
  annee: string;
  memberCount: number;
  openThreshold: number;
  isOpen: boolean;
  inviteCode: string;
}

/** Public : retourne uniquement les promotions et leur progression, jamais de données de membres. */
export const GET = route(async (req, _ctx, deps) => {
  await rateLimit(deps, req, { name: "promo-search", limit: 120, windowSeconds: 60 }, { ip: true });
  const query = promoSearchQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  const rows = await deps.db.rpc<PublicPromoSearchRow[]>("fl_public_promos_search", {
    p_etablissement: query.etablissement ?? null,
    p_filiere: query.filiere ?? null,
    p_niveau: query.niveau ?? null,
    p_annee: query.annee ?? null,
  });
  return json(rows);
});
