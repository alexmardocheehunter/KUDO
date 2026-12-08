import { json, requireUser, route } from "@/lib/server/http";
import { toInviteInfo, type SqlInvite } from "@/lib/server/mappers";

export const GET = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  const sql = await deps.db.rpc<SqlInvite>("fl_get_invite", { p_user: user.id });
  return json(toInviteInfo(sql, deps.config.siteUrl));
});
