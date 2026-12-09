import { rateLimit, requireUser, route } from "@/lib/server/http";
import { parseTheme, renderPromoCounterCard, type PromoCardData } from "@/lib/server/share-card";

/** Durée maximale de la fonction Vercel (rendu PNG, démarrage à froid compris) : voir `share/flame/[id]/route.tsx`. */
export const maxDuration = 30;

/** Carte « 17/20 pour ouvrir ta promo » (1080×1920) de la promo du joueur. */
export const GET = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  await rateLimit(deps, req, { name: "share-card", limit: 40, windowSeconds: 60 }, { userId: user.id });
  const data = await deps.db.rpc<PromoCardData>("fl_promo_card_data", { p_user: user.id });
  return renderPromoCounterCard(data, deps.config.siteUrl, parseTheme(new URL(req.url).searchParams.get("theme")));
});
