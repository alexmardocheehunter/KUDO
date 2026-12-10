/**
 * Les VRAIES réponses des Route Handlers respectent `src/lib/contracts/schemas.ts` (miroir zod de types.ts).
 * Un champ en trop, un champ manquant, un type ou un format de date différent fait échouer ce fichier.
 * Le dernier test vérifie que chaque entrée du registre RESPONSE_SCHEMAS a bien été exercée ici.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { z } from "zod";
import {
  RESPONSE_SCHEMAS,
  adminForbiddenNameSchema,
  adminPhotoSchema,
  adminPromoCreateSchema,
  answerRequestSchema,
  apiErrorBodySchema,
  blockRequestSchema,
  eventRequestSchema,
  flameCardPropsSchema,
  flamesResponseSchema,
  joinRequestSchema,
  kpisSchema,
  meSchema,
  promoCounterCardPropsSchema,
  pushPayloadSchema,
  pushSubscriptionRequestSchema,
  relationRequestSchema,
  reportRequestSchema,
  sessionStateSchema,
  type Assert,
  type Equal,
  type ResponseKey,
} from "@/lib/contracts/schemas";
import type { AnswerRequest, Me, SessionState } from "@/lib/contracts/types";
import { GET as byInvite } from "@/app/api/promos/by-invite/[code]/route";
import { GET as getPromo } from "@/app/api/promos/[promoId]/route";
import { POST as join } from "@/app/api/join/route";
import { GET as getMe, PATCH as patchMe } from "@/app/api/me/route";
import { GET as getInvite } from "@/app/api/me/invite/route";
import { POST as postPhoto } from "@/app/api/me/photo/route";
import { PUT as putSub } from "@/app/api/me/push-subscription/route";
import { GET as getSession } from "@/app/api/session/route";
import { POST as answerRoute } from "@/app/api/session/answer/route";
import { POST as relationRoute } from "@/app/api/people/[userId]/relation/route";
import { GET as getFlames } from "@/app/api/flames/route";
import { POST as reportRoute } from "@/app/api/reports/route";
import { POST as blockRoute } from "@/app/api/blocks/route";
import { POST as eventRoute } from "@/app/api/events/route";
import { GET as adminKpis } from "@/app/api/admin/kpis/route";
import { GET as adminQuestions, POST as createQuestions } from "@/app/api/admin/questions/route";
import { PATCH as patchQuestion } from "@/app/api/admin/questions/[id]/route";
import { GET as adminPromos, POST as createPromo } from "@/app/api/admin/promos/route";
import { PATCH as patchPromo } from "@/app/api/admin/promos/[id]/route";
import { GET as adminMembers } from "@/app/api/admin/promos/[id]/members/route";
import { POST as inviteLink } from "@/app/api/admin/promos/[id]/invite-link/route";
import { GET as adminReports } from "@/app/api/admin/reports/route";
import { GET as adminAudit } from "@/app/api/admin/audit/route";
import { GET as getSettings, PATCH as patchSettings } from "@/app/api/admin/settings/route";
import { GET as listForbidden, POST as addForbidden } from "@/app/api/admin/forbidden-names/route";
import { GET as listPhotos } from "@/app/api/admin/photos/route";
import { buildPushPayload, PUSH_KINDS } from "@/lib/server/push-messages";
import { buildFlameCardProps, buildPromoCounterCardProps } from "@/lib/server/share-card";
import { ADMIN_EMAIL, call, createApp, fakeJpeg, photoForm, type TestApp, type TestUser } from "./helpers/app";
import { addQuestions, joinUser, makeCrowd, makePromo, type UserFixture } from "./helpers/seed";

type Active = Extract<SessionState, { status: "active" }>;

let app: TestApp;
let admin: TestUser;
const covered = new Set<string>();

/** Valide `body` avec le schéma du registre pour `key`, journalise la couverture, renvoie la valeur typée. */
function conform<K extends ResponseKey>(key: K, body: unknown): z.infer<(typeof RESPONSE_SCHEMAS)[K]> {
  covered.add(key);
  return mustParse(RESPONSE_SCHEMAS[key], body, key) as z.infer<(typeof RESPONSE_SCHEMAS)[K]>;
}

function mustParse<S extends z.ZodType>(schema: S, value: unknown, label: string): z.infer<S> {
  const r = schema.safeParse(value);
  if (!r.success) {
    throw new Error(`${label} ne respecte pas le contrat :\n${r.error.issues.map((i) => `  - ${i.path.join(".") || "(racine)"} : ${i.message}`).join("\n")}\nValeur : ${JSON.stringify(value).slice(0, 600)}`);
  }
  return r.data;
}

beforeAll(async () => {
  // ADAPTÉ (v2) : les photos sont désactivées par défaut (410) ; ce fichier valide les formes du contrat, y compris celles des photos
  // (code conservé derrière PHOTOS_ENABLED). Le comportement « désactivé » est testé dans api-photos-disabled.test.ts.
  app = await createApp({ PHOTOS_ENABLED: "true" });
  await addQuestions(app.t, 40, { prefix: "contract" });
  const u = await app.newAuthUser();
  admin = { id: u.id, googleEmail: ADMIN_EMAIL };
});
afterAll(async () => {
  await app.close();
});

const sessionOf = async (u: { id: string }) => {
  const r = await call(getSession, "GET", "/api/session", { user: { id: u.id } });
  expect(r.status).toBe(200);
  return conform("GET /api/session", r.body);
};
async function answer(u: { id: string }, body: AnswerRequest) {
  mustParse(answerRequestSchema, body, "AnswerRequest envoyé");
  const r = await call(answerRoute, "POST", "/api/session/answer", { user: { id: u.id }, body });
  expect(r.status).toBe(200);
  return conform("POST /api/session/answer", r.body);
}
const deliverNow = (recipient: string) => app.t.q("update flames set deliver_at = now() - interval '1 minute' where recipient_id = $1", [recipient]);

describe("promo, profil, invitation", () => {
  it("by-invite (public, aperçu ou clic), join (201), me, PATCH me, me/invite, promos/{id}", async () => {
    const promo = await makePromo(app.t, { openThreshold: 20 });
    for (const q of ["", "?preview=1"]) {
      const r = await call(byInvite, "GET", `/api/promos/by-invite/${promo.code}${q}`, { params: { code: promo.code } });
      expect(r.status).toBe(200);
      const p = conform("GET /api/promos/by-invite/{code}", r.body);
      expect(p).toMatchObject({ memberCount: 0, openThreshold: 20, isOpen: false, missing: 20, ambassadorName: null });
    }

    const joinBody = mustParse(joinRequestSchema, { inviteCode: promo.code, displayName: "Awa K.", isAdult: true, classNickname: "La Reine" }, "JoinRequest");
    const newcomer = await app.newAuthUser();
    const joined = await call(join, "POST", "/api/join", { user: newcomer, body: joinBody });
    expect(joined.status).toBe(201);
    const { me } = conform("POST /api/join", joined.body);
    expect(me).toMatchObject({ displayName: "Awa K.", classNickname: "La Reine", role: "player", isAnonymous: true, promo: { memberCount: 1 } });

    const got = await call(getMe, "GET", "/api/me", { user: newcomer });
    expect(conform("GET /api/me", got.body)).toEqual(me);
    const patched = await call(patchMe, "PATCH", "/api/me", { user: newcomer, body: { classNickname: null, hiddenFromPolls: true, appInstalled: true } });
    expect(conform("PATCH /api/me", patched.body)).toMatchObject({ classNickname: null, hiddenFromPolls: true, appInstalled: true });

    const inv = await call(getInvite, "GET", "/api/me/invite", { user: newcomer });
    const invite = conform("GET /api/me/invite", inv.body);
    expect(invite.url).toBe(`https://flamme.test/j/${invite.code}`);
    const byId = await call(getPromo, "GET", `/api/promos/${promo.id}`, { user: newcomer, params: { promoId: promo.id } });
    expect(conform("GET /api/promos/{promoId}", byId.body).id).toBe(promo.id);
  });

  it("Me : compte lié à Google, ambassadeur, admin sans profil, membre en quarantaine", async () => {
    const { promo, users } = await makeCrowd(app.t, 5, 5);
    // ambassadeur : « Fondateur de promo » visible dans la promo
    await app.t.rpc("fl_admin_set_ambassador", { p_promo: promo.id, p_user: users[0].id });
    const amb = mustParse(meSchema, (await call(getMe, "GET", "/api/me", { user: { id: users[1].id } })).body, "Me d'un joueur");
    expect(amb.promo?.ambassadorName).toBe(users[0].name);
    const ambMe = mustParse(meSchema, (await call(getMe, "GET", "/api/me", { user: { id: users[0].id } })).body, "Me de l'ambassadeur");
    expect(ambMe.role).toBe("ambassador");
    // compte lié à Google
    const linked = mustParse(meSchema, (await call(getMe, "GET", "/api/me", { user: { id: users[2].id, googleEmail: "joueur@example.test" } })).body, "Me lié Google");
    expect(linked.isAnonymous).toBe(false);
    // admin sans profil : Me synthétique
    const adminMe = mustParse(meSchema, (await call(getMe, "GET", "/api/me", { user: admin })).body, "Me admin");
    expect(adminMe).toMatchObject({ isAdmin: true, promo: null });
    // ADAPTÉ (v2) : 3 signalements éligibles = quarantaine de 24 h (plus de retrait automatique)
    for (const r of users.slice(3, 6)) await call(reportRoute, "POST", "/api/reports", { user: { id: r.id }, body: { kind: "fake_profile", targetUserId: users[6].id } });
    const quarantined = mustParse(meSchema, (await call(getMe, "GET", "/api/me", { user: { id: users[6].id } })).body, "Me en quarantaine");
    expect(quarantined.membershipStatus).toBe("quarantined");
    expect(quarantined.quarantinedUntil).toMatch(/Z$/);
  });

  it("photo : réponse d'envoi", async () => {
    const { users } = await makeCrowd(app.t, 3, 3);
    const r = await call(postPhoto, "POST", "/api/me/photo", { user: { id: users[0].id }, form: photoForm(fakeJpeg()) });
    expect(r.status).toBe(200);
    expect(conform("POST /api/me/photo", r.body).photoUrl).toMatch(/^\/api\/photos\//);
    const me = mustParse(meSchema, (await call(getMe, "GET", "/api/me", { user: { id: users[0].id } })).body, "Me avec photo");
    expect(me.photoUrl).toMatch(/^\/api\/photos\//);
  });
});

describe("sondage", () => {
  it("états locked, no_candidates, active, pause", async () => {
    const locked = await makePromo(app.t, { openThreshold: 20 });
    const lonely = await joinUser(app.t, locked.code);
    const s1 = await sessionOf(lonely);
    expect(s1.status).toBe("locked");

    const tiny = await makeCrowd(app.t, 2, 1); // ouverte, mais moins de 4 personnes à proposer
    const s2 = await sessionOf(tiny.users[0]);
    expect(s2.status).toBe("no_candidates");

    const { users } = await makeCrowd(app.t, 8, 8);
    const me = users[0];
    let s = await sessionOf(me);
    expect(s.status).toBe("active");
    const seen = new Set<string>();
    let n = 0;
    while (s.status === "active") {
      const a = s as Active;
      expect(a.candidates).toHaveLength(4);
      seen.add(a.status);
      n++;
      if (n === 1) s = await answer(me, { sessionId: a.sessionId, questionId: a.question.id, action: "shuffle" });
      else if (n === 2) s = await answer(me, { sessionId: a.sessionId, questionId: a.question.id, action: "vote", candidateId: a.candidates[0].userId });
      else s = await answer(me, { sessionId: a.sessionId, questionId: a.question.id, action: "skip" });
      if (n > 40) throw new Error("la session ne se termine pas");
    }
    expect(s.status).toBe("pause");
    const pause = s as Extract<SessionState, { status: "pause" }>;
    expect(pause.invite.promo?.id).toBeTruthy();
    expect(mustParse(sessionStateSchema, await sessionOf(me), "GET /api/session pendant la pause").status).toBe("pause");
  });

  it("relation, signalement, blocage, événement, abonnement push : corps du contrat acceptés (204)", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const me = { id: users[0].id };
    const rel = mustParse(relationRequestSchema, { relation: "know" }, "RelationRequest");
    expect((await call(relationRoute, "POST", `/api/people/${users[1].id}/relation`, { user: me, body: rel, params: { userId: users[1].id } })).status).toBe(204);
    const rep = mustParse(reportRequestSchema, { kind: "not_in_promo", targetUserId: users[2].id }, "ReportRequest");
    expect((await call(reportRoute, "POST", "/api/reports", { user: me, body: rep })).status).toBe(204);
    const blk = mustParse(blockRequestSchema, { targetUserId: users[3].id }, "BlockRequest");
    expect((await call(blockRoute, "POST", "/api/blocks", { user: me, body: blk })).status).toBe(204);
    // ADAPTÉ (v2) : `join` et `first_vote` sont écrits par le serveur seul ; le client déclare share_intent (intention de partage)
    for (const event of ["install_prompt_shown", "install_accepted", "notif_prompt_shown", "notif_accepted", "share_intent", "share_clicked", "share_completed", "account_secured"] as const) {
      const body = mustParse(eventRequestSchema, { event }, "EventRequest");
      expect((await call(eventRoute, "POST", "/api/events", { user: me, body })).status, event).toBe(204);
    }
    const sub = mustParse(pushSubscriptionRequestSchema, { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "BPk-fake-p256dh-key-0123", auth: "fake-auth-0123" } }, "PushSubscription");
    expect((await call(putSub, "PUT", "/api/me/push-subscription", { user: me, body: sub })).status).toBe(204);
  });
});

describe("Kudos", () => {
  async function votesTo(target: UserFixture, voters: UserFixture[]) {
    for (const v of voters) {
      const s = await sessionOf(v);
      if (s.status !== "active") continue;
      const pick = s.candidates.find((c) => c.userId === target.id) ?? s.candidates[0];
      await answer(v, { sessionId: s.sessionId, questionId: s.question.id, action: "vote", candidateId: pick.userId });
    }
  }

  it("ADAPTÉ (v2) : Kudos livrés (vote + bienvenue), sans indice ni lien vers un vote, carte", async () => {
    const { promo, users } = await makeCrowd(app.t, 12, 12);
    const [target, ...rest] = users;
    await votesTo(target, rest.slice(0, 10));
    await app.t.q("update flames set deliver_at = now() - interval '1 minute' where kind = 'welcome' and recipient_id = $1", [target.id]);
    // Kudos reçus par n'importe quel destinataire de la promo
    const recipients = (await app.t.q<{ recipient_id: string }>("select distinct recipient_id from flames where kind='vote'")).map((r) => r.recipient_id);
    expect(recipients.length).toBeGreaterThan(0);
    for (const r of recipients) await deliverNow(r);

    for (const r of recipients) {
      const res = await call(getFlames, "GET", "/api/flames", { user: { id: r } });
      expect(res.status).toBe(200);
      const parsed = conform("GET /api/flames", res.body);
      expect(parsed.items.length).toBeGreaterThan(0);
      for (const f of parsed.items) for (const key of ["hint", "hintLocked", "voterId", "voteId", "vote_id"]) expect(f, key).not.toHaveProperty(key);
    }

    // données des cartes de partage
    const rows = await app.t.q<{ id: string }>("select id from flames where recipient_id=$1 and kind='vote' limit 1", [recipients[0]]);
    const card = await app.t.rpc<{ question: string; promoLabel: string; flameCount: number; inviteCode: string }>("fl_flame_card_data", { p_user: recipients[0], p_flame: rows[0].id });
    mustParse(flameCardPropsSchema, buildFlameCardProps(card, "https://flamme.test", "light"), "FlameCardProps");
    mustParse(flameCardPropsSchema, buildFlameCardProps(card, "https://flamme.test", "dark"), "FlameCardProps (sombre)");
    const pc = await app.t.rpc<{ promoLabel: string; memberCount: number; openThreshold: number; inviteCode: string }>("fl_promo_card_data", { p_user: recipients[0] });
    mustParse(promoCounterCardPropsSchema, buildPromoCounterCardProps(pc, "https://flamme.test", "light"), "PromoCounterCardProps");
    expect(promo.id).toBeTruthy();
  });
});

describe("administration", () => {
  it("kpis, questions, promos, membres, lien, signalements, réglages, mots interdits, photos", async () => {
    const { promo, users } = await makeCrowd(app.t, 6, 6);

    const kpis = await call(adminKpis, "GET", "/api/admin/kpis?days=7", { user: admin });
    expect(conform("GET /api/admin/kpis", kpis.body).windowDays).toBe(7);

    const createdQ = await call(createQuestions, "POST", "/api/admin/questions", { user: admin, body: { text: "Qui illumine toute la promo ?", theme: "ambiance" } });
    expect(createdQ.status).toBe(201);
    const list = conform("GET /api/admin/questions", (await call(adminQuestions, "GET", "/api/admin/questions", { user: admin })).body);
    const q = list.find((x) => x.text === "Qui illumine toute la promo ?")!;
    const patchedQ = await call(patchQuestion, "PATCH", `/api/admin/questions/${q.id}`, { user: admin, params: { id: q.id }, body: { active: true } });
    expect(conform("PATCH /api/admin/questions/{id}", patchedQ.body).active).toBe(true);

    const createBody = mustParse(adminPromoCreateSchema, { etablissement: "Université Contrat", filiere: "Droit", niveau: "L3", annee: "2026-2027", openThreshold: 15 }, "AdminPromoCreate");
    const createdP = await call(createPromo, "POST", "/api/admin/promos", { user: admin, body: createBody });
    expect(createdP.status).toBe(201);
    const newPromo = conform("POST /api/admin/promos", createdP.body);
    const patchedP = await call(patchPromo, "PATCH", `/api/admin/promos/${newPromo.id}`, { user: admin, params: { id: newPromo.id }, body: { openThreshold: 5, scope: "filiere" } });
    expect(conform("PATCH /api/admin/promos/{id}", patchedP.body)).toMatchObject({ openThreshold: 5, scope: "filiere" });
    expect(conform("GET /api/admin/promos", (await call(adminPromos, "GET", "/api/admin/promos", { user: admin })).body).length).toBeGreaterThan(1);

    await app.t.rpc("fl_admin_set_ambassador", { p_promo: promo.id, p_user: users[0].id });
    const members = conform("GET /api/admin/promos/{id}/members", (await call(adminMembers, "GET", `/api/admin/promos/${promo.id}/members`, { user: admin, params: { id: promo.id } })).body);
    expect(members).toHaveLength(12);
    const link = conform("POST /api/admin/promos/{id}/invite-link", (await call(inviteLink, "POST", `/api/admin/promos/${promo.id}/invite-link`, { user: admin, params: { id: promo.id } })).body);
    expect(link.url).toContain(link.code);

    for (const r of users.slice(1, 4)) await call(reportRoute, "POST", "/api/reports", { user: { id: r.id }, body: { kind: "fake_profile", targetUserId: users[5].id } });
    const reports = conform("GET /api/admin/reports", (await call(adminReports, "GET", "/api/admin/reports?status=open", { user: admin })).body);
    expect(reports.some((r) => r.targetUserId === users[5].id && r.reportCount === 3 && r.eligibleReporters === 3 && r.targetStatus === "quarantined")).toBe(true);
    const audit = conform("GET /api/admin/audit", (await call(adminAudit, "GET", "/api/admin/audit?limit=20", { user: admin })).body);
    expect(audit.length).toBeGreaterThan(0);

    const settings = conform("GET /api/admin/settings", (await call(getSettings, "GET", "/api/admin/settings", { user: admin })).body);
    expect(settings).toMatchObject({ pushQuietStartHour: 22, pushQuietEndHour: 7, pushFlameEnabled: true });
    expect(settings).not.toHaveProperty("minHintGroupSize"); // ADAPTÉ (v2)
    conform("PATCH /api/admin/settings", (await call(patchSettings, "PATCH", "/api/admin/settings", { user: admin, body: { pauseMinutes: 45 } })).body);
    await call(patchSettings, "PATCH", "/api/admin/settings", { user: admin, body: { pauseMinutes: 60 } });

    const word = await call(addForbidden, "POST", "/api/admin/forbidden-names", { user: admin, body: { word: "Blorp" } });
    mustParse(adminForbiddenNameSchema, word.body, "AdminForbiddenName");
    mustParse(adminForbiddenNameSchema.array(), (await call(addForbidden, "POST", "/api/admin/forbidden-names", { user: admin, body: { words: ["Zonk", "Glorb"] } })).body, "AdminForbiddenName[]");
    expect(conform("GET /api/admin/forbidden-names", (await call(listForbidden, "GET", "/api/admin/forbidden-names", { user: admin })).body).length).toBeGreaterThanOrEqual(3);

    await call(postPhoto, "POST", "/api/me/photo", { user: { id: users[2].id }, form: photoForm(fakeJpeg()) });
    const photos = conform("GET /api/admin/photos", (await call(listPhotos, "GET", "/api/admin/photos", { user: admin })).body);
    expect(photos.some((p) => p.userId === users[2].id)).toBe(true);
    mustParse(adminPhotoSchema.array(), photos, "AdminPhoto[]");
  });
});

describe("erreurs et notifications", () => {
  it("tous les corps d'erreur respectent ApiErrorBody avec le bon statut", async () => {
    const { users } = await makeCrowd(app.t, 5, 5);
    const me = { id: users[0].id };
    const cases: Array<[string, number, string, () => Promise<{ status: number; body: unknown }>]> = [
      ["401", 401, "unauthenticated", () => call(getMe, "GET", "/api/me")],
      ["403 admin", 403, "forbidden", () => call(adminKpis, "GET", "/api/admin/kpis", { user: me })],
      ["404 promo inconnue", 404, "not_found", () => call(byInvite, "GET", "/api/promos/by-invite/zzzzzzz", { params: { code: "zzzzzzz" } })],
      ["422 validation", 422, "validation", () => call(reportRoute, "POST", "/api/reports", { user: me, body: { kind: "x", targetUserId: "y" } })],
      ["409 shuffle_used", 409, "shuffle_used", async () => {
        const s = (await sessionOf(me)) as Active;
        await answer(me, { sessionId: s.sessionId, questionId: s.question.id, action: "shuffle" });
        return call(answerRoute, "POST", "/api/session/answer", { user: me, body: { sessionId: s.sessionId, questionId: s.question.id, action: "shuffle" } });
      }],
      ["403 adult_required", 403, "adult_required", async () => {
        const fresh = await app.newAuthUser();
        return call(join, "POST", "/api/join", { user: fresh, body: { inviteCode: (await makePromo(app.t)).code, displayName: "Awa K.", isAdult: false } });
      }],
      ["422 name_not_allowed", 422, "name_not_allowed", async () => {
        const fresh = await app.newAuthUser();
        return call(join, "POST", "/api/join", { user: fresh, body: { inviteCode: (await makePromo(app.t)).code, displayName: "Salope", isAdult: true } });
      }],
      ["409 already_member", 409, "already_member", () => call(join, "POST", "/api/join", { user: me, body: { inviteCode: "abcdefg", displayName: "Awa K.", isAdult: true } })],
      ["422 photo_rejected", 422, "photo_rejected", () => call(postPhoto, "POST", "/api/me/photo", { user: me, form: photoForm(new TextEncoder().encode("pas une image".repeat(20))) })],
      ["403 promo_not_open", 403, "promo_not_open", async () => {
        const p = await makePromo(app.t, { openThreshold: 20 });
        const lone = await joinUser(app.t, p.code);
        return call(answerRoute, "POST", "/api/session/answer", { user: { id: lone.id }, body: { sessionId: crypto.randomUUID(), questionId: crypto.randomUUID(), action: "skip" } });
      }],
    ];
    for (const [label, status, code, run] of cases) {
      const r = await run();
      expect(r.status, label).toBe(status);
      const err = mustParse(apiErrorBodySchema, r.body, `corps d'erreur ${label}`);
      expect(err.error.code, label).toBe(code);
    }
    // 429 : trop de réponses d'affilée
    let last: { status: number; body: unknown } = { status: 0, body: null };
    for (let i = 0; i < 95; i++) last = await call(answerRoute, "POST", "/api/session/answer", { user: me, body: {} });
    expect(last.status).toBe(429);
    expect(mustParse(apiErrorBodySchema, last.body, "corps d'erreur 429").error.code).toBe("rate_limited");
  });

  it("ADAPTÉ (v2) : toutes les notifications ont la forme PushPayload (signées « Kudo »)", () => {
    for (const kind of PUSH_KINDS) for (const count of [1, 4]) mustParse(pushPayloadSchema, buildPushPayload(kind, count), `PushPayload ${kind}`);
  });
});

describe("les schémas eux-mêmes", () => {
  it("sont stricts : champ inconnu, champ manquant et date sans « Z » sont refusés", () => {
    const valid = {
      id: "u1", displayName: "Awa K.", photoUrl: null, classNickname: null, isAnonymous: true, notificationsEnabled: false,
      appInstalled: false, hiddenFromPolls: false, role: "player", isAdmin: false, promo: null, flamesUnread: 0, flamesTotal: 0,
    };
    expect(meSchema.safeParse(valid).success).toBe(true);
    expect(meSchema.safeParse({ ...valid, surprise: 1 }).success).toBe(false);
    const { displayName, ...missing } = valid;
    void displayName;
    expect(meSchema.safeParse(missing).success).toBe(false);
    // v2 : les champs supprimés sont refusés comme n'importe quel champ inconnu
    expect(meSchema.safeParse({ ...valid, gender: "girl" }).success).toBe(false);
    expect(meSchema.safeParse({ ...valid, flamesUnread: -1 }).success).toBe(false);
    expect(flamesResponseSchema.safeParse({ items: [{ id: "f", question: { id: "q", text: "Qui ?", theme: "style" }, receivedAt: "2026-12-08T09:30:00", shared: false, cardUrl: "/x" }], unreadCount: 0 }).success).toBe(false);
    expect(flamesResponseSchema.safeParse({ items: [{ id: "f", question: { id: "q", text: "Qui ?", theme: "style" }, receivedAt: "2026-12-08T09:30:00.000Z", shared: false, cardUrl: "/x" }], unreadCount: 0 }).success).toBe(true);
    expect(flamesResponseSchema.safeParse({ items: [{ id: "f", question: { id: "q", text: "Qui ?", theme: "style" }, hint: null, receivedAt: "2026-12-08T09:30:00.000Z", shared: false, cardUrl: "/x" }], unreadCount: 0 }).success).toBe(false); // v2 : plus d'indice
    expect(kpisSchema.safeParse({}).success).toBe(false);
    expect(pushPayloadSchema.safeParse({ title: "Autre", body: "x", url: "/flammes", tag: "t" }).success).toBe(false);
    expect(pushPayloadSchema.safeParse({ title: "Flamme", body: "x", url: "/flammes", tag: "t" }).success).toBe(false); // v2 : signé « Kudo »
  });

  it("le contrôle de compilation détecte une divergence entre un schéma et son type", () => {
    // Chaque `@ts-expect-error` doit être « utilisé » : si `Equal` cessait de voir la divergence, tsc signalerait
    // l'annotation inutile et ces lignes ne protégeraient plus rien.
    // @ts-expect-error -- divergence volontaire : champ optionnel en trop
    type Mismatch1 = Assert<Equal<{ a: string }, { a: string; b?: number }>>;
    // @ts-expect-error -- divergence volontaire : obligatoire ≠ optionnel
    type Mismatch2 = Assert<Equal<{ a: string }, { a?: string }>>;
    // @ts-expect-error -- divergence volontaire : type différent
    type Mismatch3 = Assert<Equal<{ a: string }, { a: number }>>;
    const unused: [Mismatch1?, Mismatch2?, Mismatch3?] = [];
    expect(unused).toHaveLength(0);
  });

  it("chaque entrée du registre RESPONSE_SCHEMAS a été exercée par une vraie réponse de handler", () => {
    const missing = (Object.keys(RESPONSE_SCHEMAS) as ResponseKey[]).filter((k) => !covered.has(k));
    expect(missing).toEqual([]);
  });
});

// Garde-fou de typage : `Me` du contrat est bien celui que valide meSchema.
export type _MeCheck = Assert<Equal<z.infer<typeof meSchema>, Me>>;
