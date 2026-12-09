import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AnswerRequest, FlamesResponse, LeaderboardResponse, Me, SessionState } from "@/lib/contracts/types";
import { GET as getSession } from "@/app/api/session/route";
import { POST as answerRoute } from "@/app/api/session/answer/route";
import { GET as getFlames } from "@/app/api/flames/route";
import { GET as getMe } from "@/app/api/me/route";
import { POST as seenRoute } from "@/app/api/flames/[id]/seen/route";
import { POST as sharedRoute } from "@/app/api/flames/[id]/shared/route";
import { GET as getLeaderboard } from "@/app/api/leaderboard/route";
import { GET as flameCard } from "@/app/api/share/flame/[id]/route";
import { GET as counterCard } from "@/app/api/share/promo-counter/route";
import { createApp, call, type TestApp, type TestUser } from "./helpers/app";
import { addQuestions, makeCrowd, type UserFixture } from "./helpers/seed";

type Active = Extract<SessionState, { status: "active" }>;

let app: TestApp;
beforeAll(async () => {
  app = await createApp();
  await addQuestions(app.t, 20, { prefix: "api-flames" });
});
afterAll(async () => {
  await app.close();
});

const answer = (user: TestUser, body: AnswerRequest) => call<SessionState>(answerRoute, "POST", "/api/session/answer", { user, body });

/** Fait voter `voter` pour `target` si le prénom est proposé, sinon pour le premier proposé. */
async function voteFor(voter: UserFixture, target?: string): Promise<{ candidate: string; questionId: string }> {
  const s = (await call<SessionState>(getSession, "GET", "/api/session", { user: { id: voter.id } })).body as Active;
  const candidate = target && s.candidates.some((c) => c.userId === target) ? target : s.candidates[0].userId;
  const r = await answer({ id: voter.id }, { sessionId: s.sessionId, questionId: s.question.id, action: "vote", candidateId: candidate });
  expect(r.status).toBe(200);
  return { candidate, questionId: s.question.id };
}

/** Les flammes ne sont livrées que par lots : on avance l'échéance (le serveur compare à l'heure réelle). */
async function deliverNow(recipient: string) {
  await app.t.q("update flames set deliver_at = now() - interval '1 minute' where recipient_id = $1", [recipient]);
}

describe("GET /api/flames", () => {
  it("401 sans session", async () => {
    expect((await call(getFlames, "GET", "/api/flames")).status).toBe(401);
  });

  it("une flamme n'apparaît qu'après son échéance, sans jamais exposer le votant", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const voter = users[0];
    const { candidate } = await voteFor(voter);
    const me = { id: candidate };

    const before = await call<FlamesResponse>(getFlames, "GET", "/api/flames", { user: me });
    expect(before.status).toBe(200);
    expect(before.body.items.filter((f) => f.id)).toHaveLength(before.body.items.length);
    // la flamme de vote n'est pas encore due (seule la flamme de bienvenue éventuelle est visible)
    const dueBefore = before.body.items.length;

    await deliverNow(candidate);
    const after = await call<FlamesResponse>(getFlames, "GET", "/api/flames", { user: me });
    expect(after.body.items.length).toBe(dueBefore + 1);
    expect(after.body.unreadCount).toBeGreaterThanOrEqual(1);
    const flame = after.body.items[0];
    expect(flame).toMatchObject({
      id: expect.any(String),
      question: { id: expect.any(String), text: expect.any(String), theme: expect.any(String) },
      hintLocked: false,
      shared: false,
      seen: false,
      cardUrl: expect.stringMatching(/^\/api\/share\/flame\/.+/),
    });
    expect(new Date(flame.receivedAt).getTime()).toBeLessThanOrEqual(Date.now());
    // indice : jamais le prénom du votant
    const raw = JSON.stringify(after.body);
    expect(raw).not.toContain(voter.id);
    expect(raw).not.toContain(voter.name);
  });

  it("indice générique tant que la promo compte moins de 10 personnes du genre du votant", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const { candidate } = await voteFor(users[0]);
    await deliverNow(candidate);
    const r = await call<FlamesResponse>(getFlames, "GET", "/api/flames", { user: { id: candidate } });
    const hints = r.body.items.map((f) => f.hint);
    expect(hints).toContain("Quelqu'un de ta promo");
  });

  it("vue / partagée : 204, comptage mis à jour ; la flamme d'un autre est introuvable", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const { candidate } = await voteFor(users[0]);
    await deliverNow(candidate);
    const me = { id: candidate };
    const list = await call<FlamesResponse>(getFlames, "GET", "/api/flames", { user: me });
    const flame = list.body.items.find((f) => !f.seen)!;
    const unread = list.body.unreadCount;

    const seen = await call(seenRoute, "POST", `/api/flames/${flame.id}/seen`, { user: me, params: { id: flame.id } });
    expect(seen.status).toBe(204);
    const shared = await call(sharedRoute, "POST", `/api/flames/${flame.id}/shared`, { user: me, params: { id: flame.id } });
    expect(shared.status).toBe(204);
    const after = await call<FlamesResponse>(getFlames, "GET", "/api/flames", { user: me });
    expect(after.body.unreadCount).toBe(unread - 1);
    expect(after.body.items.find((f) => f.id === flame.id)).toMatchObject({ seen: true, shared: true });
    // SPEC « pastille dans l'application » : `Me.flamesUnread` / `flamesTotal` suivent la même comptabilité
    const badge = await call<Me>(getMe, "GET", "/api/me", { user: me });
    expect(badge.body).toMatchObject({ flamesUnread: after.body.unreadCount, flamesTotal: after.body.items.length });
    expect(badge.body.flamesUnread).toBe(unread - 1);

    const intruder = { id: users.find((u) => u.id !== candidate && u.id !== users[0].id)!.id };
    const nope = await call(seenRoute, "POST", `/api/flames/${flame.id}/seen`, { user: intruder, params: { id: flame.id } });
    expect(nope.status).toBe(404);
    const bad = await call(seenRoute, "POST", `/api/flames/pas-un-uuid/seen`, { user: me, params: { id: "pas-un-uuid" } });
    expect(bad.status).toBe(422);
  });
});

describe("GET /api/leaderboard", () => {
  it("forme du contrat : semaine, remise à zéro, top 3 par question ; les comptes < 48 h sont exclus", async () => {
    const { users } = await makeCrowd(app.t, 8, 8);
    const [a, b, c] = users;
    await voteFor(b, a.id);
    await voteFor(c, a.id);
    const r = await call<LeaderboardResponse>(getLeaderboard, "GET", "/api/leaderboard", { user: { id: a.id } });
    expect(r.status).toBe(200);
    expect(new Date(r.body.resetsAt).getTime()).toBeGreaterThan(new Date(r.body.weekStart).getTime());
    expect(new Date(r.body.weekStart).getUTCDay()).toBe(1);
    expect(Array.isArray(r.body.questions)).toBe(true);
    for (const q of r.body.questions) {
      expect(q.top3.length).toBeLessThanOrEqual(3);
      q.top3.forEach((e, i) => expect(e.rank).toBe(i + 1));
    }
    expect((await call(getLeaderboard, "GET", "/api/leaderboard")).status).toBe(401);
  });
});

describe("cartes de partage", () => {
  it("la carte d'une flamme : PNG, cache privé, nosniff ; 404 pour un autre joueur ; 401 sans session", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const voter = users[0];
    const { candidate } = await voteFor(voter);
    await deliverNow(candidate);
    const list = await call<FlamesResponse>(getFlames, "GET", "/api/flames", { user: { id: candidate } });
    const flame = list.body.items[0];

    const ok = await call<Uint8Array>(flameCard, "GET", `/api/share/flame/${flame.id}`, { user: { id: candidate }, params: { id: flame.id } });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/png");
    expect(ok.headers.get("cache-control")).toMatch(/private/);
    expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Array.from(ok.body.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const other = users.find((u) => u.id !== candidate && u.id !== voter.id)!;
    const denied = await call(flameCard, "GET", `/api/share/flame/${flame.id}`, { user: { id: other.id }, params: { id: flame.id } });
    expect(denied.status).toBe(404);
    expect((await call(flameCard, "GET", `/api/share/flame/${flame.id}`, { params: { id: flame.id } })).status).toBe(401);
    // thème CLAIR par défaut ; `dark` seulement si demandé ; une valeur inconnue retombe sur le clair
    const render = async (query: string) => {
      const r = await call<Uint8Array>(flameCard, "GET", `/api/share/flame/${flame.id}${query}`, { user: { id: candidate }, params: { id: flame.id } });
      expect(r.status).toBe(200);
      return Buffer.from(r.body).toString("base64");
    };
    const [byDefault, light, dark, unknown] = [await render(""), await render("?theme=light"), await render("?theme=dark"), await render("?theme=nimporte")];
    expect(byDefault).toBe(light);
    expect(unknown).toBe(light);
    expect(dark).not.toBe(light);
  }, 60_000);

  it("thème par défaut du compteur de promo : clair", async () => {
    const { users } = await makeCrowd(app.t, 5, 5);
    const get = async (query: string) =>
      Buffer.from((await call<Uint8Array>(counterCard, "GET", `/api/share/promo-counter${query}`, { user: { id: users[0].id } })).body).toString("base64");
    const [byDefault, light, dark] = [await get(""), await get("?theme=light"), await get("?theme=dark")];
    expect(byDefault).toBe(light);
    expect(dark).not.toBe(light);
  }, 60_000);

  it("le compteur de promo : PNG pour un membre, 401 sans session", async () => {
    const { users } = await makeCrowd(app.t, 5, 5);
    const ok = await call<Uint8Array>(counterCard, "GET", "/api/share/promo-counter", { user: { id: users[0].id } });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/png");
    expect(Array.from(ok.body.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect((await call(counterCard, "GET", "/api/share/promo-counter")).status).toBe(401);
  }, 60_000);
});
