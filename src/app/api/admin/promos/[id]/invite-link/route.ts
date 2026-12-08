import { json, parseParam, readJson, route } from "@/lib/server/http";
import { inviteUrl } from "@/lib/server/mappers";
import { idSchema, inviteLinkSchema } from "@/lib/server/schemas";
import { requireModerator } from "@/lib/server/service";

/** Lien de la promo (à donner à l'ambassadeur). `{ rotate: true }` (admin) révoque l'ancien et en crée un nouveau. */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  const mod = await requireModerator(req, deps);
  const { id } = await params;
  const body = await readJson(req, inviteLinkSchema, { optional: true });
  const { code } = await deps.db.rpc<{ code: string }>("fl_admin_invite_link", {
    p_actor: mod.user.id,
    p_is_admin: mod.isAdmin,
    p_promo: parseParam(idSchema, id, "id"),
    p_rotate: body.rotate === true,
  });
  return json({ code, url: inviteUrl(deps.config.siteUrl, code) });
});
