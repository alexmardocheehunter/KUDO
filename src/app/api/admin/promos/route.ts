import type { AdminPromoRow } from "@/lib/contracts/types";
import { json, readJson, requireAdmin, route } from "@/lib/server/http";
import { toAdminPromoRow } from "@/lib/server/mappers";
import { promoCreateSchema } from "@/lib/server/schemas";
import { requireModerator } from "@/lib/server/service";

/** Admin : toutes les promos. Ambassadeur : sa promo seulement (lecture). */
export const GET = route(async (req, _ctx, deps) => {
  const mod = await requireModerator(req, deps);
  const list = await deps.db.rpc<AdminPromoRow[]>("fl_admin_promos_list", { p_actor: mod.user.id, p_is_admin: mod.isAdmin });
  return json(list.map(toAdminPromoRow));
});

export const POST = route(async (req, _ctx, deps) => {
  const admin = await requireAdmin(req, deps);
  const body = await readJson(req, promoCreateSchema);
  const row = await deps.db.rpc<AdminPromoRow>("fl_admin_promo_create", { p_data: body, p_actor: admin.id });
  return json(toAdminPromoRow(row), 201);
});
