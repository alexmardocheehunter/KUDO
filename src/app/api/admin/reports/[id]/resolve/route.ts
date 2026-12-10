import { noContent, parseParam, readJson, requireAdmin, route } from "@/lib/server/http";
import { idSchema, reportResolveSchema } from "@/lib/server/schemas";

/**
 * Décision de l'admin KUDO sur un dossier : `dismiss` (classer), `restore_member` (lever la quarantaine),
 * `remove_member` (sanction : retrait). Réservé à l'admin (l'ambassadeur reçoit 403) ; chaque décision est journalisée en base.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  const admin = await requireAdmin(req, deps);
  const { id } = await params;
  const body = await readJson(req, reportResolveSchema);
  await deps.db.rpc("fl_admin_resolve_report", {
    p_actor: admin.id,
    p_is_admin: true,
    p_report: parseParam(idSchema, id, "id"),
    p_action: body.action,
  });
  return noContent();
});
