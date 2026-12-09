import { noContent, parseParam, readJson, requireAdmin, route } from "@/lib/server/http";
import { ambassadorSchema, idSchema } from "@/lib/server/schemas";

/** Nomme l'ambassadeur (« Fondateur de promo ») : un membre actif de la promo. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  const admin = await requireAdmin(req, deps);
  const { id } = await params;
  const body = await readJson(req, ambassadorSchema);
  await deps.db.rpc("fl_admin_set_ambassador", { p_promo: parseParam(idSchema, id, "id"), p_user: body.userId, p_actor: admin.id });
  return noContent();
});

export const DELETE = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  const admin = await requireAdmin(req, deps);
  const { id } = await params;
  const body = await readJson(req, ambassadorSchema.partial(), { optional: true });
  await deps.db.rpc("fl_admin_remove_ambassador", { p_promo: parseParam(idSchema, id, "id"), p_user: body.userId ?? null, p_actor: admin.id });
  return noContent();
});
