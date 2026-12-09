import { noContent, parseParam, photosDisabledResponse, readJson, route } from "@/lib/server/http";
import { idSchema, photoReviewSchema } from "@/lib/server/schemas";
import { requireModerator } from "@/lib/server/service";

/**
 * Vérification manuelle d'une photo. `approve` : statut `approved`. `reject` : la photo est retirée
 * (supprimée du stockage) et la personne peut en envoyer une autre. Ambassadeur : sa promo seulement.
 */
export const POST = route<{ params: Promise<{ userId: string }> }>(async (req, { params }, deps) => {
  if (!deps.config.photosEnabled) return photosDisabledResponse();
  const mod = await requireModerator(req, deps);
  const { userId } = await params;
  const body = await readJson(req, photoReviewSchema);
  const result = await deps.db.rpc<{ oldPath: string | null }>("fl_admin_photo_review", {
    p_actor: mod.user.id,
    p_is_admin: mod.isAdmin,
    p_user: parseParam(idSchema, userId, "userId"),
    p_action: body.action,
  });
  if (result.oldPath) await deps.storage.remove([result.oldPath]).catch(() => undefined);
  return noContent();
});
