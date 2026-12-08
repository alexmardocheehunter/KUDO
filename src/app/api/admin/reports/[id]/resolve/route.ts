import { noContent, parseParam, readJson, route } from "@/lib/server/http";
import { idSchema, reportResolveSchema } from "@/lib/server/schemas";
import { requireModerator } from "@/lib/server/service";

/** Traite un signalement (s'applique à tous les signalements ouverts de la cible). */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  const mod = await requireModerator(req, deps);
  const { id } = await params;
  const body = await readJson(req, reportResolveSchema);
  await deps.db.rpc("fl_admin_resolve_report", {
    p_actor: mod.user.id,
    p_is_admin: mod.isAdmin,
    p_report: parseParam(idSchema, id, "id"),
    p_action: body.action,
  });
  return noContent();
});
