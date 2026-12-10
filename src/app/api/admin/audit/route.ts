import { json, parseParam, requireAdmin, route } from "@/lib/server/http";
import { toAuditEntry } from "@/lib/server/mappers";
import { auditQuerySchema } from "@/lib/server/schemas";

/**
 * Journal admin (table `admin_audit_log`, append-only). ADMIN SEULEMENT : l'ambassadeur reçoit 403.
 * `?limit=` (50 par défaut, 200 au plus) et `?before=` (curseur : `id` de la dernière entrée reçue), plus récentes d'abord.
 */
export const GET = route(async (req, _ctx, deps) => {
  await requireAdmin(req, deps);
  const params = new URL(req.url).searchParams;
  const q = parseParam(
    auditQuerySchema,
    { limit: params.get("limit") ?? undefined, before: params.get("before") ?? undefined },
    "paramètres",
  );
  const rows = await deps.db.rpc<Parameters<typeof toAuditEntry>[0][]>("fl_admin_audit_list", {
    p_limit: q.limit,
    p_before: q.before ?? null,
  });
  return json((rows ?? []).map(toAuditEntry));
});
