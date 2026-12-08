import { json, parseParam, route } from "@/lib/server/http";
import { toAdminReport } from "@/lib/server/mappers";
import { statusQuerySchema } from "@/lib/server/schemas";
import { requireModerator } from "@/lib/server/service";

/** File de signalements. Ambassadeur : sa promo seulement (filtré en base). */
export const GET = route(async (req, _ctx, deps) => {
  const mod = await requireModerator(req, deps);
  const status = parseParam(statusQuerySchema, new URL(req.url).searchParams.get("status") ?? "open", "status");
  const rows = await deps.db.rpc<Parameters<typeof toAdminReport>[0][]>("fl_admin_reports", {
    p_actor: mod.user.id,
    p_is_admin: mod.isAdmin,
    p_status: status,
  });
  return json(rows.map(toAdminReport));
});
