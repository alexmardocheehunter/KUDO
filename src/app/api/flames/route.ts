import { json, requireUser, route } from "@/lib/server/http";
import { toFlamesResponse } from "@/lib/server/mappers";

/** Seulement les flammes dont la livraison est échue (calculé à la lecture, sans cron). */
export const GET = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  const sql = await deps.db.rpc<Parameters<typeof toFlamesResponse>[0]>("fl_get_flames", { p_user: user.id });
  return json(toFlamesResponse(sql));
});
