import { noContent, rateLimit, readJson, requireUser, route } from "@/lib/server/http";
import { reportSchema } from "@/lib/server/schemas";

/** Signalement d'un camarade. 3 signalements distincts = retrait automatique (en attente de l'ambassadeur). */
export const POST = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  await rateLimit(deps, req, { name: "report", limit: 20, windowSeconds: 3600 }, { userId: user.id });
  const body = await readJson(req, reportSchema);
  await deps.db.rpc("fl_report", { p_user: user.id, p_kind: body.kind, p_target: body.targetUserId });
  return noContent();
});
