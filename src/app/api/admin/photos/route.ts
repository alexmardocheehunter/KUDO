import { json, parseParam, photosDisabledResponse, route } from "@/lib/server/http";
import { toAdminPhoto, type SqlAdminPhotoRow } from "@/lib/server/mappers";
import { photoStatusQuerySchema } from "@/lib/server/schemas";
import { requireModerator } from "@/lib/server/service";

/**
 * Photos à vérifier (interim sans modération automatique). Admin : toutes les promos ;
 * ambassadeur : sa promo (filtré en base). `?status=unchecked` (défaut) ou `approved`.
 */
export const GET = route(async (req, _ctx, deps) => {
  if (!deps.config.photosEnabled) return photosDisabledResponse();
  const mod = await requireModerator(req, deps);
  const status = parseParam(photoStatusQuerySchema, new URL(req.url).searchParams.get("status") ?? "unchecked", "status");
  const rows = await deps.db.rpc<SqlAdminPhotoRow[]>("fl_admin_photos", {
    p_actor: mod.user.id,
    p_is_admin: mod.isAdmin,
    p_status: status,
  });
  return json(rows.map(toAdminPhoto));
});
