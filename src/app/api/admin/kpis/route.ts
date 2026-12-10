import { json, parseParam, requireAdmin, route } from "@/lib/server/http";
import { toKpis } from "@/lib/server/mappers";
import { kpisQuerySchema } from "@/lib/server/schemas";

/** Les 6 indicateurs du pilote + entonnoir, sur `?days=` jours (28 par défaut). Admin uniquement. */
export const GET = route(async (req, _ctx, deps) => {
  await requireAdmin(req, deps);
  const days = parseParam(kpisQuerySchema, new URL(req.url).searchParams.get("days") ?? "28", "days");
  const sql = await deps.db.rpc<Parameters<typeof toKpis>[0]>("fl_admin_acquisition_kpis", { p_days: days });
  return json(toKpis(sql));
});
