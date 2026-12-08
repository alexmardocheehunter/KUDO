import { json, requireUser, route } from "@/lib/server/http";
import { toLeaderboard } from "@/lib/server/mappers";

export const GET = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  const sql = await deps.db.rpc<Parameters<typeof toLeaderboard>[0]>("fl_leaderboard", { p_user: user.id });
  return json(toLeaderboard(sql));
});
