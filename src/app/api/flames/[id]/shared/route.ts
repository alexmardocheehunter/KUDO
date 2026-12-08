import { noContent, parseParam, requireUser, route } from "@/lib/server/http";
import { idSchema } from "@/lib/server/schemas";

/** Marque la flamme comme partagée (et enregistre l'événement `share_completed`). */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  const user = await requireUser(req, deps);
  const { id } = await params;
  await deps.db.rpc("fl_flame_shared", { p_user: user.id, p_flame: parseParam(idSchema, id, "id") });
  return noContent();
});
