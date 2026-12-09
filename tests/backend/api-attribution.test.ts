import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { InviteInfo, Kpis, Me, SessionState } from "@/lib/contracts/types";
import { POST as join } from "@/app/api/join/route";
import { GET as byInvite } from "@/app/api/promos/by-invite/[code]/route";
import { GET as getInvite } from "@/app/api/me/invite/route";
import { GET as getSession } from "@/app/api/session/route";
import { POST as answerRoute } from "@/app/api/session/answer/route";
import { POST as eventRoute } from "@/app/api/events/route";
import { GET as adminKpis } from "@/app/api/admin/kpis/route";
import { ADMIN_EMAIL, call, createApp, type TestApp, type TestUser } from "./helpers/app";
import { addQuestions, makeCrowd, type PromoFixture, type UserFixture } from "./helpers/seed";

/**
 * Matrice 14 : attribution correcte des DEUX liens (personnel / communauté) de la visite à l'activation, et KPI de croissance.
 * Chaîne : visite (`referral_visit`, cookie visiteur) -> inscription (`signup_attributed`) -> 1re session terminée
 * (`session_completed`) -> `referral_qualified` (écrit par la base seule). Un partage n'est jamais une preuve de diffusion.
 */
let app: TestApp;
let admin: TestUser;
let promo: PromoFixture;
let crowd: UserFixture[];
let personalCode: string;

beforeAll(async () => {
  app = await createApp();
  await addQuestions(app.t, 30, { prefix: "attrib" });
  admin = { id: (await app.newAuthUser()).id, googleEmail: ADMIN_EMAIL };
  const made = await makeCrowd(app.t, 6, 6);
  promo = made.promo;
  crowd = made.users;
  const invite = await call<InviteInfo>(getInvite, "GET", "/api/me/invite", { user: { id: crowd[0].id } });
  personalCode = invite.body.code;
});
afterAll(async () => {
  await app.close();
});

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const cookieOf = (headers: Headers): string | null => (headers.get("set-cookie") ?? "").split(";")[0] || null;
const visit = (code: string, opts: { cookie?: string; query?: string; ua?: string } = {}) =>
  call(byInvite, "GET", `/api/promos/by-invite/${code}${opts.query ?? ""}`, {
    params: { code },
    headers: { ...(opts.cookie ? { cookie: opts.cookie } : {}), ...(opts.ua ? { "user-agent": opts.ua } : {}) },
  });
const joinWith = async (code: string, cookie?: string) => {
  const user = await app.newAuthUser();
  const r = await call<{ me: Me }>(join, "POST", "/api/join", { user, body: { inviteCode: code, displayName: `Nouveau ${LETTERS[Math.floor(Math.random() * 26)]}${LETTERS[Math.floor(Math.random() * 26)]}${LETTERS[Math.floor(Math.random() * 26)]} N.`, isAdult: true }, headers: cookie ? { cookie } : {} });
  return { user, r };
};
const kpis = async () => (await call<Kpis>(adminKpis, "GET", "/api/admin/kpis?days=28", { user: admin })).body;
const rows = (sql: string, params: unknown[] = []) => app.t.q<Record<string, unknown>>(sql, params);

async function finishSession(user: TestUser) {
  for (let i = 0; i < 40; i++) {
    const s = (await call<SessionState>(getSession, "GET", "/api/session", { user })).body;
    if (s.status !== "active") return s.status;
    const r = await call(answerRoute, "POST", "/api/session/answer", { user, body: { sessionId: s.sessionId, questionId: s.question.id, action: "skip" } });
    expect(r.status).toBe(200);
  }
  throw new Error("la session ne se termine pas");
}

describe("matrice 14 : les deux liens sont attribués correctement, de la visite à l'activation", () => {
  it("lien personnel : visite -> inscription -> 1re session terminée = parrainage qualifié (link_kind personal, parrain = propriétaire)", async () => {
    const before = await kpis();
    expect(personalCode).not.toBe(promo.code);
    expect(personalCode.length).toBeGreaterThanOrEqual(12); // jeton personnel long, distinct du code communauté de 7 caractères

    const v = await visit(personalCode);
    expect(v.status).toBe(200);
    expect(v.body).not.toHaveProperty("linkKind"); // la réponse reste un PromoPublic
    const cookie = cookieOf(v.headers)!;
    expect(cookie).toMatch(/^fl_vid=[0-9a-f-]{36}$/);
    const visitorId = cookie.split("=")[1];
    expect(await rows("select link_kind, referrer_id, user_id from events where event = 'referral_visit' and visitor_id = $1", [visitorId])).toEqual([
      { link_kind: "personal", referrer_id: crowd[0].id, user_id: null },
    ]);

    // même visiteur, même lien : une seule visite comptée ; aperçu et robots ne comptent pas
    await visit(personalCode, { cookie });
    await visit(personalCode, { cookie });
    await visit(personalCode, { query: "?preview=1" });
    await visit(personalCode, { ua: "WhatsApp/2.23 A" });
    await visit(personalCode, { ua: "facebookexternalhit/1.1" });
    expect(await rows("select 1 from events where event = 'referral_visit' and visitor_id = $1", [visitorId])).toHaveLength(1);
    expect(await rows("select 1 from events where event = 'referral_visit' and link_kind = 'personal' and referrer_id = $1", [crowd[0].id])).toHaveLength(1);

    const { user, r } = await joinWith(personalCode, cookie);
    expect(r.status).toBe(201);
    expect(await rows("select link_kind, referrer_id from events where event = 'signup_attributed' and user_id = $1", [user.id])).toEqual([
      { link_kind: "personal", referrer_id: crowd[0].id },
    ]);
    // pas encore qualifié : l'activation exige la 1re session terminée
    expect(await rows("select 1 from events where event = 'referral_qualified' and user_id = $1", [user.id])).toHaveLength(0);
    expect(await finishSession(user)).toBe("pause");
    expect(await rows("select link_kind, referrer_id from events where event = 'referral_qualified' and user_id = $1", [user.id])).toEqual([
      { link_kind: "personal", referrer_id: crowd[0].id },
    ]);
    expect(await rows("select 1 from events where event = 'session_completed' and user_id = $1", [user.id])).toHaveLength(1);

    const after = await kpis();
    expect(after.growth!.personal).toEqual({
      visits: before.growth!.personal.visits + 1,
      signupsAttributed: before.growth!.personal.signupsAttributed + 1,
      activated: before.growth!.personal.activated + 1,
    });
    expect(after.growth!.community).toEqual(before.growth!.community); // l'autre lien n'est pas touché
  });

  it("lien communauté : link_kind community, aucun parrain ; les compteurs du lien personnel ne bougent pas", async () => {
    const before = await kpis();
    const v = await visit(promo.code);
    expect(v.status).toBe(200);
    const cookie = cookieOf(v.headers)!;
    expect(await rows("select link_kind, referrer_id from events where event = 'referral_visit' and visitor_id = $1", [cookie.split("=")[1]])).toEqual([
      { link_kind: "community", referrer_id: null },
    ]);
    const { user, r } = await joinWith(promo.code, cookie);
    expect(r.status).toBe(201);
    expect(await rows("select link_kind, referrer_id from events where event = 'signup_attributed' and user_id = $1", [user.id])).toEqual([
      { link_kind: "community", referrer_id: null },
    ]);
    await finishSession(user);
    const after = await kpis();
    expect(after.growth!.community).toEqual({
      visits: before.growth!.community.visits + 1,
      signupsAttributed: before.growth!.community.signupsAttributed + 1,
      activated: before.growth!.community.activated + 1,
    });
    expect(after.growth!.personal).toEqual(before.growth!.personal);
    expect(after.growth!.activatedReferrals).toBe(before.growth!.activatedReferrals + 1);
    expect(after.growth!.activationRate).toBeGreaterThanOrEqual(0);
    expect(after.growth!.activationRate).toBeLessThanOrEqual(1);
  });
});

describe("attribution : pas de contournement", () => {
  it("le cookie visiteur identifie l'appareil : il ne qualifie qu'un compte ; sans cookie, le serveur en émet un à l'inscription", async () => {
    const cookie = cookieOf((await visit(personalCode)).headers)!;
    const first = await joinWith(personalCode, cookie);
    expect(first.r.status).toBe(201);
    await finishSession(first.user);
    expect(await rows("select 1 from events where event = 'referral_qualified' and user_id = $1", [first.user.id])).toHaveLength(1);

    // le même navigateur ne crée pas un second compte (donc ne peut pas qualifier une seconde fois)
    const again = await joinWith(personalCode, cookie);
    expect(again.r.status).toBe(409);
    expect(await rows("select 1 from events where event = 'signup_attributed' and user_id = $1", [again.user.id])).toHaveLength(0);

    // sans cookie : le serveur en émet un à l'inscription, qui devient l'identifiant d'appareil du profil ; il ne sert qu'une fois
    const noCookie = await joinWith(personalCode);
    expect(noCookie.r.status).toBe(201);
    const issued = cookieOf(noCookie.r.headers)!;
    expect(issued).toMatch(/^fl_vid=[0-9a-f-]{36}$/);
    expect(await rows("select visitor_id from profiles where id = $1", [noCookie.user.id])).toEqual([{ visitor_id: issued.split("=")[1] }]);
    expect((await joinWith(personalCode, issued)).r.status).toBe(409);
    // limite connue (docs/BACKEND.md) : vider ses cookies donne un nouvel identifiant ; la protection de fond est le captcha Turnstile
    // sur la création du compte anonyme et la règle « session terminée » avant toute qualification.
  });

  it("auto-parrainage : le parrain ne peut pas s'inviter lui-même depuis son propre navigateur", async () => {
    const referrer = (await joinWithVisitor())!;
    const invite = await call<InviteInfo>(getInvite, "GET", "/api/me/invite", { user: { id: referrer.id } });
    const self = await joinWith(invite.body.code, referrer.cookie);
    expect(self.r.status).toBe(409); // même navigateur = même visiteur
    expect(await rows("select 1 from events where event = 'referral_qualified' and referrer_id = $1", [referrer.id])).toHaveLength(0);
  });

  async function joinWithVisitor() {
    const cookie = cookieOf((await visit(promo.code)).headers)!;
    const { user, r } = await joinWith(promo.code, cookie);
    expect(r.status).toBe(201);
    return { id: user.id, cookie };
  }

  it("un partage est une intention, jamais une preuve : share_intent (et l'ancien share_clicked) ne créent ni visite, ni inscription, ni diffusion", async () => {
    const before = await kpis();
    const user = { id: crowd[1].id };
    for (const event of ["share_intent", "share_clicked", "share_intent"]) expect((await call(eventRoute, "POST", "/api/events", { user, body: { event } })).status).toBe(204);
    const after = await kpis();
    // le tunnel compte des PERSONNES distinctes (+1 : même joueur, 3 clics) ; les clics bruts sont dans growth.shareIntents
    expect(after.funnel.share_intent).toBe(before.funnel.share_intent + 1);
    expect(after.growth!.shareIntents).toBe(before.growth!.shareIntents + 3);
    expect(after.funnel.share_completed).toBe(before.funnel.share_completed); // aucune diffusion déclarée
    expect(after.funnel.referral_visit).toBe(before.funnel.referral_visit);
    expect(after.funnel.signup_attributed).toBe(before.funnel.signup_attributed);
    expect(after.growth!.activatedReferrals).toBe(before.growth!.activatedReferrals);
    // le client ne peut pas écrire les événements d'attribution lui-même
    for (const event of ["referral_visit", "signup_attributed", "session_completed", "referral_qualified"]) {
      expect((await call(eventRoute, "POST", "/api/events", { user, body: { event } })).status, event).toBe(422);
    }
  });
});
