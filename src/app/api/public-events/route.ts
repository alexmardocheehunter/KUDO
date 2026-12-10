import { noContent, rateLimit, readJson, route } from "@/lib/server/http";
import { publicEventSchema } from "@/lib/server/schemas";
import { newVisitorId, readVisitorId, visitorSetCookie } from "@/lib/server/visitor";

export const POST = route(async (req, _ctx, deps) => {
  await rateLimit(deps, req, { name: "public-event", limit: 60, windowSeconds: 60 }, { ip: true });
  const { event } = await readJson(req, publicEventSchema);
  const visitor = readVisitorId(req) ?? newVisitorId();
  const issueCookie = !readVisitorId(req);
  await deps.db.rpc("fl_record_public_event", { p_visitor: visitor, p_event: event });
  return noContent(issueCookie ? { "Set-Cookie": visitorSetCookie(visitor, deps.config) } : {});
});
