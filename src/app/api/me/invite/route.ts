import { json, requireUser, route } from "@/lib/server/http";
import { discoveryReferralUrl, inviteUrl } from "@/lib/server/mappers";
import { newVisitorId, readVisitorId, visitorSetCookie } from "@/lib/server/visitor";

interface PersonalInvite { code: string; joinedCount: number; promo: import("@/lib/contracts/types").PromoPublic | null }

export const GET = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  const cookieVisitor = readVisitorId(req);
  const visitor = cookieVisitor ?? newVisitorId();
  const sql = await deps.db.rpc<PersonalInvite>("fl_get_personal_invite", { p_user: user.id, p_visitor: visitor });
  return json(
    { ...sql, url: sql.promo ? inviteUrl(deps.config.siteUrl, sql.code) : discoveryReferralUrl(deps.config.siteUrl, sql.code) },
    200,
    cookieVisitor ? {} : { "Set-Cookie": visitorSetCookie(visitor, deps.config) },
  );
});
