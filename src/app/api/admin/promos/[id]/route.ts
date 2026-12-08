import type { AdminPromoRow } from "@/lib/contracts/types";
import { json, parseParam, readJson, requireAdmin, route } from "@/lib/server/http";
import { toAdminPromoRow } from "@/lib/server/mappers";
import { idSchema, promoPatchSchema } from "@/lib/server/schemas";

/** Seuil d'ouverture propre à la promo et périmètre (promo | filiere | etablissement). */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  await requireAdmin(req, deps);
  const { id } = await params;
  const patch = await readJson(req, promoPatchSchema);
  const row = await deps.db.rpc<AdminPromoRow>("fl_admin_promo_update", { p_id: parseParam(idSchema, id, "id"), p_patch: patch });
  return json(toAdminPromoRow(row));
});
