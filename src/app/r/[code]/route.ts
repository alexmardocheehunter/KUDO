import { rateLimit, route } from "@/lib/server/http";
import { isPreviewBot, newVisitorId, personalReferralSetCookie, readVisitorId, visitorSetCookie } from "@/lib/server/visitor";

/** Lien personnel sans communauté : journalise la visite, conserve l'attribution puis ouvre la découverte publique. */
export const GET = route(async (req, ctx: { params: Promise<{ code: string }> }, deps) => {
  const { code } = await ctx.params;
  if (!/^[a-f0-9]{14}$/i.test(code)) return Response.redirect(new URL("/decouvrir?source=direct", req.url), 303);
  await rateLimit(deps, req, { name: "discovery-referral", limit: 120, windowSeconds: 60 }, { ip: true });
  const cookieVisitor = readVisitorId(req);
  const visitor = cookieVisitor ?? newVisitorId();
  const bot = isPreviewBot(req);
  const valid = await deps.db.rpc<boolean>("fl_discovery_referral_visit", {
    p_code: code.toLowerCase(), p_visitor: visitor, p_is_bot: bot,
  });
  const destination = new URL(valid ? "/decouvrir?source=personal_referral" : "/decouvrir?source=direct", req.url);
  const response = new Response(null, { status: 303, headers: { Location: destination.toString() } });
  if (valid) response.headers.append("Set-Cookie", personalReferralSetCookie(code.toLowerCase(), deps.config));
  if (!cookieVisitor) response.headers.append("Set-Cookie", visitorSetCookie(visitor, deps.config));
  return response;
});
