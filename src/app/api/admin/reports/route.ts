import { json, parseParam, requireAdmin, route } from "@/lib/server/http";
import { toAdminReport } from "@/lib/server/mappers";
import { statusQuerySchema } from "@/lib/server/schemas";

/**
 * Dossiers de signalement. RÉSERVÉ À L'ADMIN KUDO : l'ambassadeur reçoit 403 (il n'a pas accès aux signalements).
 * Chaque dossier porte la fin de quarantaine de la cible et le nombre de signaleurs éligibles ; jamais l'identité des signaleurs.
 */
export const GET = route(async (req, _ctx, deps) => {
  const admin = await requireAdmin(req, deps);
  const status = parseParam(statusQuerySchema, new URL(req.url).searchParams.get("status") ?? "open", "status");
  const rows = await deps.db.rpc<Parameters<typeof toAdminReport>[0][]>("fl_admin_reports", {
    p_actor: admin.id,
    p_is_admin: true,
    p_status: status,
  });
  return json(rows.map((r) => toAdminReport(r, deps.config.photosEnabled)));
});
