import { json, requireUser, route } from "@/lib/server/http";
import { toSessionState } from "@/lib/server/mappers";

/** État courant : locked | pause | active | no_candidates (reprend la session en cours). */
export const GET = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  const sql = await deps.db.rpc<Parameters<typeof toSessionState>[0]>("fl_session_state", { p_user: user.id });
  return json(toSessionState(sql, deps.config.siteUrl, deps.config.photosEnabled));
});
