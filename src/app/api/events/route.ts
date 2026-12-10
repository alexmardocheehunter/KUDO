import { noContent, rateLimit, readJson, requireUser, route } from "@/lib/server/http";
import { eventSchema } from "@/lib/server/schemas";
import { readVisitorId } from "@/lib/server/visitor";

/**
 * Suivi des étapes déclarées par le client. Les événements réservés au serveur (`invite_click`, `referral_visit`,
 * `signup_attributed`, `session_completed`, `referral_qualified`, `return_d7`, `join`, `first_vote`) sont refusés (422).
 * `share_intent` = clic de partage dans l'app : une intention, JAMAIS une preuve de diffusion. L'ancien nom
 * `share_clicked` est enregistré comme `share_intent`.
 */
export const POST = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  await rateLimit(deps, req, { name: "event", limit: 120, windowSeconds: 60 }, { userId: user.id });
  const body = await readJson(req, eventSchema);
  const event = body.event === "share_clicked" ? "share_intent" : body.event;
  await deps.db.rpc("fl_record_event", { p_user: user.id, p_visitor: readVisitorId(req), p_event: event });
  return noContent();
});
