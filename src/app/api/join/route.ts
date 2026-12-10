import { ApiError } from "@/lib/server/errors";
import { json, rateLimit, readJson, requireUser, route } from "@/lib/server/http";
import { assertNamesAllowed } from "@/lib/server/names";
import { joinSchema } from "@/lib/server/schemas";
import { assertInviteCodeAllowed, buildMe } from "@/lib/server/service";
import { newVisitorId, readPersonalReferralCode, readVisitorId, visitorSetCookie } from "@/lib/server/visitor";

/**
 * Inscription : prénom + case « 18 ans ou plus » (le genre n'est plus demandé). Exige une session (compte anonyme
 * suffisant). Un seul compte par navigateur (cookie `fl_vid`, lié au profil). Crée le profil, l'appartenance,
 * le parrainage et le Kudo de bienvenue ; l'attribution (`signup_attributed`) est écrite par la base dans la même transaction.
 */
export const POST = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  // Limites larges : plusieurs étudiants partagent souvent la même adresse IP (Wi-Fi du campus, réseau mobile).
  await rateLimit(deps, req, { name: "join", limit: 8, windowSeconds: 3600 }, { userId: user.id });
  await rateLimit(deps, req, { name: "join-ip", limit: 3000, windowSeconds: 3600 }, { ip: true });

  const body = await readJson(req, joinSchema);
  if (!body.isAdult) throw new ApiError("adult_required", "Tu dois avoir 18 ans ou plus pour rejoindre Kudo.");
  assertInviteCodeAllowed(deps, body.inviteCode);
  await assertNamesAllowed(deps.db, body.displayName, body.classNickname);

  let visitor = readVisitorId(req);
  const issueCookie = !visitor;
  if (!visitor) visitor = newVisitorId();

  const personalReferralCode = readPersonalReferralCode(req);
  await deps.db.rpc("fl_join", {
    p_user: user.id,
    p_invite_code: body.inviteCode,
    p_display_name: body.displayName,
    p_class_nickname: body.classNickname ? body.classNickname : null,
    p_visitor_id: deps.config.singleAccountPerBrowser ? visitor : null,
    // Keep normal promo invitations compatible while the optional discovery-referral
    // schema is rolling out; pass the new named argument only for /r/ referrals.
    ...(personalReferralCode ? { p_discovery_referral_code: personalReferralCode } : {}),
  });
  const me = await buildMe(deps, user, false);
  return json({ me }, 201, issueCookie ? { "Set-Cookie": visitorSetCookie(visitor, deps.config) } : {});
});
