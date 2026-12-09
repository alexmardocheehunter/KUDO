import { parseParam, rateLimit, requireUser, route } from "@/lib/server/http";
import { idSchema } from "@/lib/server/schemas";
import { parseTheme, renderFlameCard, type FlameCardData } from "@/lib/server/share-card";

/**
 * Durée maximale de la fonction Vercel : le rendu PNG 1080×1920 (polices comprises) prend quelques secondes,
 * démarrage à froid inclus. 30 s tiennent dans le plafond du plan Hobby, quelle que soit sa configuration.
 */
export const maxDuration = 30;

/** Carte de partage 1080×1920 d'une flamme. Propriétaire uniquement ; jamais le nom du votant. */
export const GET = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  const user = await requireUser(req, deps);
  await rateLimit(deps, req, { name: "share-card", limit: 40, windowSeconds: 60 }, { userId: user.id });
  const { id } = await params;
  const data = await deps.db.rpc<FlameCardData>("fl_flame_card_data", {
    p_user: user.id,
    p_flame: parseParam(idSchema, id, "id"),
  });
  return renderFlameCard(data, deps.config.siteUrl, parseTheme(new URL(req.url).searchParams.get("theme")));
});
