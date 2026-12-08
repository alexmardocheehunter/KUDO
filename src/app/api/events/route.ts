import { noContent, rateLimit, readJson, requireUser, route } from "@/lib/server/http";
import { eventSchema } from "@/lib/server/schemas";
import { readVisitorId } from "@/lib/server/visitor";

/** Suivi des étapes. Les événements `invite_click` et `return_d7` sont réservés au serveur (refusés ici). */
export const POST = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  await rateLimit(deps, req, { name: "event", limit: 120, windowSeconds: 60 }, { userId: user.id });
  const body = await readJson(req, eventSchema);
  await deps.db.rpc("fl_record_event", { p_user: user.id, p_visitor: readVisitorId(req), p_event: body.event });
  return noContent();
});
