import type { AdminPromoRow } from "@/lib/contracts/types";
import { Errors } from "@/lib/server/errors";
import { json, parseParam, readJson, route } from "@/lib/server/http";
import { toAdminPromoRow } from "@/lib/server/mappers";
import { idSchema, promoPatchSchema } from "@/lib/server/schemas";
import { requireModerator } from "@/lib/server/service";

/**
 * Seuil d'ouverture propre à la promo et périmètre (promo | filiere | etablissement).
 * Admin : les deux. Ambassadeur : le périmètre de SA promo seulement (SPEC : élargir après 7 jours
 * sous le seuil ; règles et garde-fous dans `fl_promo_set_scope`).
 */
export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  const mod = await requireModerator(req, deps);
  const id = parseParam(idSchema, (await params).id, "id");
  const patch = await readJson(req, promoPatchSchema);
  if (!mod.isAdmin) {
    if (patch.scope === undefined || patch.openThreshold !== undefined) {
      throw Errors.forbidden("Un ambassadeur ne peut modifier que le périmètre de sa promo.");
    }
    const row = await deps.db.rpc<AdminPromoRow>("fl_promo_set_scope", {
      p_actor: mod.user.id,
      p_is_admin: false,
      p_promo: id,
      p_scope: patch.scope,
    });
    return json(toAdminPromoRow(row));
  }
  const row = await deps.db.rpc<AdminPromoRow>("fl_admin_promo_update", { p_id: id, p_patch: patch, p_actor: mod.user.id });
  return json(toAdminPromoRow(row));
});
