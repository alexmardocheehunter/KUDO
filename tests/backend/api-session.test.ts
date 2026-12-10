import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AnswerRequest, SessionState } from "@/lib/contracts/types";
import { GET as getSession } from "@/app/api/session/route";
import { POST as answerRoute } from "@/app/api/session/answer/route";
import { POST as relationRoute } from "@/app/api/people/[userId]/relation/route";
import { GET as getPromo } from "@/app/api/promos/[promoId]/route";
import { createApp, call, type TestApp, type TestUser } from "./helpers/app";
import { addQuestions, joinUser, makeCrowd, makePromo } from "./helpers/seed";

let app: TestApp;
beforeAll(async () => {
  app = await createApp();
  await addQuestions(app.t, 30, { prefix: "api-session" });
});
afterAll(async () => {
  await app.close();
});

type Active = Extract<SessionState, { status: "active" }>;
const state = (user: TestUser) => call<SessionState>(getSession, "GET", "/api/session", { user });
const answer = (user: TestUser, body: AnswerRequest | Record<string, unknown>) =>
  call<SessionState & { error?: { code: string } }>(answerRoute, "POST", "/api/session/answer", { user, body });

describe("GET /api/session", () => {
  it("401 sans session", async () => {
    const r = await call(getSession, "GET", "/api/session");
    expect(r.status).toBe(401);
  });

  it("promo sous le seuil : état locked avec le compteur", async () => {
    const promo = await makePromo(app.t, { openThreshold: 20 });
    const u = await joinUser(app.t, promo.code);
    const r = await state({ id: u.id });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "locked", promo: { memberCount: 1, openThreshold: 20, missing: 19, isOpen: false } });
    const gate = await answer({ id: u.id }, { sessionId: crypto.randomUUID(), questionId: crypto.randomUUID(), action: "skip" });
    expect(gate.status).toBe(403);
    expect(gate.body.error?.code).toBe("promo_not_open");
  });

  it("promo ouverte : question en cours, 4 prénoms au format du contrat (sans le votant)", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const me = { id: users[0].id };
    const r = await state(me);
    expect(r.status).toBe(200);
    const s = r.body as Active;
    expect(s).toMatchObject({ status: "active", index: 1, total: 12, shuffleAvailable: true });
    expect(s.question).toEqual({ id: expect.any(String), text: expect.any(String), theme: expect.any(String) });
    expect(s.candidates).toHaveLength(4);
    for (const c of s.candidates) {
      expect(c).toEqual({ userId: expect.any(String), displayName: expect.any(String), photoUrl: null, classNickname: null });
      expect(c.userId).not.toBe(me.id);
    }
    // la même question et les mêmes prénoms après rechargement
    const again = (await state(me)).body as Active;
    expect(again.sessionId).toBe(s.sessionId);
    expect(again.candidates.map((c) => c.userId)).toEqual(s.candidates.map((c) => c.userId));
  });
});

describe("POST /api/session/answer", () => {
  it("vote -> question suivante ; skip illimité ; shuffle une seule fois (409 shuffle_used) ; 12 questions puis pause", async () => {
    const { users } = await makeCrowd(app.t, 8, 8);
    const me = { id: users[0].id };
    let s = (await state(me)).body as Active;

    // Mélanger : une fois par question
    const shuffled = await answer(me, { sessionId: s.sessionId, questionId: s.question.id, action: "shuffle" });
    expect(shuffled.status).toBe(200);
    expect((shuffled.body as Active).shuffleAvailable).toBe(false);
    expect((shuffled.body as Active).index).toBe(1);
    const second = await answer(me, { sessionId: s.sessionId, questionId: s.question.id, action: "shuffle" });
    expect(second.status).toBe(409);
    expect(second.body.error?.code).toBe("shuffle_used");

    s = shuffled.body as Active;
    let r = await answer(me, { sessionId: s.sessionId, questionId: s.question.id, action: "vote", candidateId: s.candidates[0].userId });
    expect(r.status).toBe(200);
    expect((r.body as Active).index).toBe(2);
    expect((r.body as Active).shuffleAvailable).toBe(true); // nouvelle question

    for (let i = 2; i <= 12; i++) {
      s = r.body as Active;
      expect(s.status).toBe("active");
      r = await answer(me, { sessionId: s.sessionId, questionId: s.question.id, action: "skip" });
      expect(r.status).toBe(200);
    }
    expect(r.body.status).toBe("pause");
    const pause = r.body as Extract<SessionState, { status: "pause" }>;
    expect(new Date(pause.resumeAt).getTime() - Date.now()).toBeGreaterThan(55 * 60_000);
    expect(pause.invite.url).toBe(`https://flamme.test/j/${pause.invite.code}`);
    expect(pause.invite.promo?.id).toBeTruthy();
    expect(pause.invite.joinedCount).toBe(0);

    // rejeu de la dernière réponse : idempotent, renvoie l'état courant (pause) sans doublon
    const replay = await answer(me, { sessionId: s.sessionId, questionId: s.question.id, action: "skip" });
    expect(replay.status).toBe(200);
    expect(replay.body.status).toBe("pause");
    // tenter de répondre à une session pas encore débloquée : 409 pause_active
    const late = await answer(me, { sessionId: crypto.randomUUID(), questionId: s.question.id, action: "skip" });
    expect(late.status).toBe(409);
    expect(late.body.error?.code).toBe("pause_active");
    expect((await state(me)).body.status).toBe("pause");
  });

  it("ADAPTÉ (v2, matrice 9) : des inscriptions par le lien de pause NE débloquent PAS la session suivante (aucun crédit) ; la pause finit à l'horloge", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const me = { id: users[0].id };
    let r = await state(me);
    while (r.body.status === "active") {
      const s = r.body as Active;
      r = await answer(me, { sessionId: s.sessionId, questionId: s.question.id, action: "skip" });
    }
    const pause = r.body as Extract<SessionState, { status: "pause" }>;
    // un lien de partage est bien proposé, mais sans promesse de déblocage
    expect(pause.invite.code).toMatch(/^[a-z0-9]{4,16}$/);
    const resumeAt = new Date(pause.resumeAt).getTime();
    // parrainage multiplié : 6 nouveaux comptes (anciens) s'inscrivent par ce lien
    for (let i = 0; i < 6; i++) await joinUser(app.t, pause.invite.code);
    const next = await state(me);
    expect(next.body.status).toBe("pause");
    expect(new Date((next.body as typeof pause).resumeAt).getTime()).toBe(resumeAt); // l'échéance n'a pas bougé
    // répondre pendant la pause reste refusé
    const late = await answer(me, { sessionId: crypto.randomUUID(), questionId: crypto.randomUUID(), action: "skip" });
    expect(late.status).toBe(409);
    expect(late.body.error?.code).toBe("pause_active");
    expect(JSON.stringify(next.body)).not.toMatch(/credit|unlock|débloqu/i);
    // la pause se termine à l'horloge, pas avant
    await app.t.q("update poll_sessions set finished_at = now() - interval '2 hours' where user_id = $1", [me.id]);
    expect((await state(me)).body.status).toBe("active");
  });

  it("valide le corps : prénom manquant, action inconnue, identifiants invalides -> 422 validation", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const me = { id: users[0].id };
    const s = (await state(me)).body as Active;
    for (const bad of [
      { sessionId: s.sessionId, questionId: s.question.id, action: "vote" },
      { sessionId: s.sessionId, questionId: s.question.id, action: "dance" },
      { sessionId: "pas-un-uuid", questionId: s.question.id, action: "skip" },
      {},
    ]) {
      const r = await answer(me, bad);
      expect(r.status, JSON.stringify(bad)).toBe(422);
      expect(r.body.error?.code).toBe("validation");
    }
  });

  it("refuse un prénom hors des 4 proposés (422) et l'anonymat du votant n'est jamais exposé", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const me = { id: users[0].id };
    const s = (await state(me)).body as Active;
    const outsider = users.find((u) => u.id !== me.id && !s.candidates.some((c) => c.userId === u.id))!;
    const r = await answer(me, { sessionId: s.sessionId, questionId: s.question.id, action: "vote", candidateId: outsider.id });
    expect(r.status).toBe(422);
    expect(JSON.stringify(r.body)).not.toContain(me.id);
  });

  it("un double envoi du même vote ne donne qu'une seule flamme", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const me = { id: users[0].id };
    const s = (await state(me)).body as Active;
    const body = { sessionId: s.sessionId, questionId: s.question.id, action: "vote", candidateId: s.candidates[0].userId } as const;
    const [a, b] = await Promise.all([answer(me, body), answer(me, body)]);
    expect([a.status, b.status].filter((x) => x === 200).length).toBeGreaterThanOrEqual(1);
    const [{ n }] = await app.t.q<{ n: string }>("select count(*)::text n from votes where voter_id=$1", [me.id]);
    expect(Number(n)).toBe(1);
  });

  it("limite de débit : au-delà de 90 réponses par minute -> 429", async () => {
    const { users } = await makeCrowd(app.t, 5, 5);
    const me = { id: users[0].id };
    let last = await answer(me, {});
    for (let i = 0; i < 91; i++) last = await answer(me, {});
    expect(last.status).toBe(429);
    expect(last.body.error?.code).toBe("rate_limited");
  });
});

describe("POST /api/people/{userId}/relation et GET /api/promos/{promoId}", () => {
  it("« Je ne connais pas » sort la personne des tirages ; validation et accès", async () => {
    const { promo, users } = await makeCrowd(app.t, 5, 5);
    const me = { id: users[0].id };
    const target = users[1];
    const ok = await call(relationRoute, "POST", `/api/people/${target.id}/relation`, { user: me, body: { relation: "unknown" }, params: { userId: target.id } });
    expect(ok.status).toBe(204);
    for (let i = 0; i < 15; i++) {
      const draw = await app.t.rpc<string[]>("fl_draw", { p_voter: me.id, p_audience: "all", p_need: 4 });
      expect(draw).not.toContain(target.id);
    }
    const bad = await call(relationRoute, "POST", `/api/people/${target.id}/relation`, { user: me, body: { relation: "love" }, params: { userId: target.id } });
    expect(bad.status).toBe(422);
    const self = await call(relationRoute, "POST", `/api/people/${me.id}/relation`, { user: me, body: { relation: "know" }, params: { userId: me.id } });
    expect(self.status).toBe(422);
    const stranger = await call(relationRoute, "POST", `/api/people/${crypto.randomUUID()}/relation`, { user: me, body: { relation: "know" }, params: { userId: crypto.randomUUID() } });
    expect(stranger.status).toBe(404);

    const p = await call(getPromo, "GET", `/api/promos/${promo.id}`, { user: me, params: { promoId: promo.id } });
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({ id: promo.id, memberCount: 10 });
    const other = await makePromo(app.t);
    const denied = await call(getPromo, "GET", `/api/promos/${other.id}`, { user: me, params: { promoId: other.id } });
    expect(denied.status).toBe(403);
    expect((await call(getPromo, "GET", `/api/promos/nope`, { user: me, params: { promoId: "nope" } })).status).toBe(422);
  });
});
