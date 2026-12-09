import { json, parseParam, route } from "@/lib/server/http";
import { toAdminMember } from "@/lib/server/mappers";
import { idSchema } from "@/lib/server/schemas";
import { requireModerator } from "@/lib/server/service";

/** Membres d'une promo (prénom, photo, rôle, date). Ambassadeur : sa promo seulement (contrôlé en base). */
export const GET = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  const mod = await requireModerator(req, deps);
  const { id } = await params;
  const rows = await deps.db.rpc<Parameters<typeof toAdminMember>[0][]>("fl_admin_members", {
    p_actor: mod.user.id,
    p_is_admin: mod.isAdmin,
    p_promo: parseParam(idSchema, id, "id"),
  });
  return json(rows.map((m) => toAdminMember(m, deps.config.photosEnabled)));
});
