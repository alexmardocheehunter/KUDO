import { json, rateLimit, readJson, requireUser, route } from "@/lib/server/http";
import { promoRequestResponseSchema } from "@/lib/server/schemas";

export const POST = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  await rateLimit(deps, req, { name: "promo-request-response", limit: 5, windowSeconds: 3600 }, { userId: user.id });
  const body = await readJson(req, promoRequestResponseSchema);
  return json(await deps.db.rpc("fl_promo_request_respond", {
    p_requester: user.id, p_request: body.id, p_response: body.response,
  }));
});
