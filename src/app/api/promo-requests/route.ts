import { json, rateLimit, readJson, requireUser, route } from "@/lib/server/http";
import { promoRequestSchema } from "@/lib/server/schemas";
import { assertNamesAllowed } from "@/lib/server/names";
import { newVisitorId, readVisitorId, visitorSetCookie } from "@/lib/server/visitor";

export const POST = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  await rateLimit(deps, req, { name: "promo-request-user", limit: 3, windowSeconds: 86400 }, { userId: user.id });
  await rateLimit(deps, req, { name: "promo-request-ip", limit: 15, windowSeconds: 86400 }, { ip: true });
  const body = await readJson(req, promoRequestSchema);
  await assertNamesAllowed(deps.db, body.firstName);
  const cookieVisitor = readVisitorId(req);
  const visitor = cookieVisitor ?? newVisitorId();
  const result = await deps.db.rpc<{ status: "submitted" | "pending" | "existing"; requestId?: string; promoId?: string; inviteCode?: string; label?: string }>("fl_promo_request_create", {
    p_requester: user.id,
    p_first_name: body.firstName,
    p_etablissement: body.etablissement,
    p_filiere: body.filiere,
    p_niveau: body.niveau,
    p_annee: body.annee,
    p_is_adult: body.isAdult,
    p_visitor: visitor,
  });
  return json(result, result.status === "submitted" ? 201 : 200, cookieVisitor ? {} : { "Set-Cookie": visitorSetCookie(visitor, deps.config) });
});
