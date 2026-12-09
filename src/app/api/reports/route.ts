import { noContent, rateLimit, readJson, requireUser, route } from "@/lib/server/http";
import { reportSchema } from "@/lib/server/schemas";

/**
 * Signalement d'un camarade (motifs prédéfinis). Réponse TOUJOURS `204`, identique quel que soit l'effet : aucun indice
 * sur l'éligibilité du signaleur (compte de moins de 48 h : enregistré mais non compté) ni sur le seuil (3 signaleurs
 * distincts éligibles = quarantaine de 24 h). Le résultat de `fl_report` n'est volontairement pas relayé.
 * Plafond : 3 signalements par signaleur sur 24 h glissantes (429 `rate_limited`, appliqué en base) ; la limite
 * de débit de la route (20 / h) n'est qu'un garde-fou contre le bruit.
 */
export const POST = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  await rateLimit(deps, req, { name: "report", limit: 20, windowSeconds: 3600 }, { userId: user.id });
  const body = await readJson(req, reportSchema);
  await deps.db.rpc("fl_report", { p_user: user.id, p_kind: body.kind, p_target: body.targetUserId });
  return noContent();
});
