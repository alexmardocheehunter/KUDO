import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Me } from "@/lib/contracts/types";
import { completeOAuthCallback, safeNext, type CallbackClient, type CallbackUser } from "@/lib/server/auth-callback";
import { GET as getMe } from "@/app/api/me/route";
import { GET as getFlames } from "@/app/api/flames/route";
import { POST as answerRoute } from "@/app/api/session/answer/route";
import { GET as getSession } from "@/app/api/session/route";
import { call, createApp, type TestApp } from "./helpers/app";
import { addQuestions, makeCrowd } from "./helpers/seed";

/**
 * Matrice 10 : « Google rattaché sans perte de données ».
 *  - Côté base : le compte anonyme qui devient « Google » garde le MÊME identifiant ; profil, votes, Kudos et appartenance sont intacts.
 *  - Côté serveur : `/auth/callback` échange le code OAuth et vérifie que le compte n'a pas changé ; sinon il restaure la session
 *    précédente et signale l'erreur (jamais un second profil, jamais de succès affiché à tort).
 * Ce que ces tests NE prouvent PAS : le comportement du vrai Supabase Auth (`linkIdentity`, `exchangeCodeForSession`) ; voir docs/BACKEND.md
 * (vérification manuelle avec un vrai compte Google).
 */

const ANON: CallbackUser = { id: "11111111-1111-4111-8111-111111111111", is_anonymous: true };
const OTHER: CallbackUser = { id: "22222222-2222-4222-8222-222222222222", is_anonymous: false };
const TOKENS = { access_token: "old-access", refresh_token: "old-refresh" };

interface FakeOptions {
  before?: CallbackUser | null;
  after?: CallbackUser | null;
  exchangeError?: { message?: string; code?: string } | null;
}
function fakeClient(opts: FakeOptions = {}) {
  const calls: string[] = [];
  const restored: Array<typeof TOKENS> = [];
  const client: CallbackClient = {
    auth: {
      async getUser() {
        return { data: { user: opts.before === undefined ? ANON : opts.before }, error: null };
      },
      async getSession() {
        return { data: { session: (opts.before === undefined ? ANON : opts.before) ? TOKENS : null } };
      },
      async exchangeCodeForSession(code: string) {
        calls.push(`exchange:${code}`);
        if (opts.exchangeError) return { data: { user: null }, error: opts.exchangeError };
        return { data: { user: opts.after === undefined ? { ...ANON, is_anonymous: false } : opts.after }, error: null };
      },
      async setSession(tokens: typeof TOKENS) {
        restored.push(tokens);
      },
    },
  };
  return { client, calls, restored };
}
const url = (qs: string) => new URL(`https://kudo.test/auth/callback?${qs}`);

describe("matrice 10 : base de données — le compte lié à Google garde toutes ses données", () => {
  let app: TestApp;
  beforeAll(async () => {
    app = await createApp();
    await addQuestions(app.t, 20, { prefix: "auth-cb" });
  });
  afterAll(async () => {
    await app.close();
  });

  it("même identifiant avant/après : profil, promo, votes et Kudos reçus intacts ; seul isAnonymous change", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const [me, friend] = users;
    // le futur compte Google a déjà voté (et en a reçu un Kudo de la part d'un camarade)
    const s = (await call<{ status: string; sessionId: string; question: { id: string }; candidates: Array<{ userId: string }> }>(getSession, "GET", "/api/session", { user: { id: me.id } })).body;
    const voted = await call(answerRoute, "POST", "/api/session/answer", { user: { id: me.id }, body: { sessionId: s.sessionId, questionId: s.question.id, action: "vote", candidateId: s.candidates[0].userId } });
    expect(voted.status).toBe(200);
    const s2 = (await call<typeof s>(getSession, "GET", "/api/session", { user: { id: friend.id } })).body;
    await call(answerRoute, "POST", "/api/session/answer", { user: { id: friend.id }, body: { sessionId: s2.sessionId, questionId: s2.question.id, action: "vote", candidateId: me.id in Object.fromEntries(s2.candidates.map((c) => [c.userId, 1])) ? me.id : s2.candidates[0].userId } });
    await app.t.q("update flames set deliver_at = now() - interval '1 minute' where recipient_id = $1", [me.id]);

    const before = await call<Me>(getMe, "GET", "/api/me", { user: { id: me.id } });
    const flamesBefore = await call<{ items: Array<{ id: string }>; unreadCount: number }>(getFlames, "GET", "/api/flames", { user: { id: me.id } });
    expect(before.body.isAnonymous).toBe(true);
    const votesBefore = await app.t.q("select id from votes where voter_id = $1 or candidate_id = $1 order by id", [me.id]);

    // rattachement : même id côté Auth, le jeton porte maintenant l'identité Google
    const after = await call<Me>(getMe, "GET", "/api/me", { user: { id: me.id, googleEmail: "awa@gmail.test" } });
    const flamesAfter = await call<{ items: Array<{ id: string }>; unreadCount: number }>(getFlames, "GET", "/api/flames", { user: { id: me.id, googleEmail: "awa@gmail.test" } });
    expect(after.status).toBe(200);
    expect(after.body.id).toBe(me.id);
    expect(after.body.isAnonymous).toBe(false);
    expect({ ...after.body, isAnonymous: true }).toEqual(before.body);
    expect(flamesAfter.body.items.map((f) => f.id)).toEqual(flamesBefore.body.items.map((f) => f.id));
    expect(await app.t.q("select id from votes where voter_id = $1 or candidate_id = $1 order by id", [me.id])).toEqual(votesBefore);
    // aucun second profil ni seconde appartenance
    expect(await app.t.q("select 1 from profiles where id = $1", [me.id])).toHaveLength(1);
    expect(await app.t.q("select 1 from memberships where user_id = $1", [me.id])).toHaveLength(1);
  });
});

describe("matrice 10 : completeOAuthCallback (échange du code, même compte garanti)", () => {
  it("rattachement normal : même compte, redirection vers `next`, aucune erreur", async () => {
    const { client, calls, restored } = fakeClient();
    const r = await completeOAuthCallback(client, url("code=abc&next=%2Freglages"));
    expect(r).toEqual({ ok: true, redirectTo: "/reglages" });
    expect(calls).toEqual(["exchange:abc"]);
    expect(restored).toHaveLength(0);
  });

  it("le code n'est échangé qu'une fois ; `next` absent -> /sondage", async () => {
    const { client, calls } = fakeClient();
    expect((await completeOAuthCallback(client, url("code=abc"))).redirectTo).toBe("/sondage");
    expect(calls).toHaveLength(1);
  });

  it("l'échange donnerait un AUTRE compte : session précédente restaurée, erreur session_mismatch, pas de succès affiché", async () => {
    const { client, restored } = fakeClient({ after: OTHER });
    const r = await completeOAuthCallback(client, url("code=abc&next=%2Freglages"));
    expect(r.ok).toBe(false);
    expect(r.error).toBe("session_mismatch");
    expect(r.redirectTo).toBe("/reglages?auth_error=session_mismatch");
    expect(restored).toEqual([TOKENS]);
  });

  it("Google déjà lié à un autre profil Kudo : erreur explicite identity_already_exists, rien n'est fusionné", async () => {
    for (const exchangeError of [{ code: "identity_already_exists", message: "Identity is already linked to another user" }, { message: "identity already exists" }]) {
      const { client, restored } = fakeClient({ exchangeError });
      const r = await completeOAuthCallback(client, url("code=abc&next=%2Freglages"));
      expect(r).toMatchObject({ ok: false, error: "identity_already_exists", redirectTo: "/reglages?auth_error=identity_already_exists" });
      expect(restored).toHaveLength(0); // la session anonyme n'a jamais été touchée
    }
  });

  it("refus de Google, code manquant, échec d'échange : codes courts, jamais le message brut du fournisseur", async () => {
    const denied = await completeOAuthCallback(fakeClient().client, url("error=access_denied&error_description=User+said+no&next=%2Freglages"));
    expect(denied).toMatchObject({ ok: false, error: "access_denied" });
    const generic = await completeOAuthCallback(fakeClient().client, url("error=server_error&error_description=secret+internal+detail"));
    expect(generic.error).toBe("oauth_error");
    expect(generic.redirectTo).not.toContain("secret");
    expect(await completeOAuthCallback(fakeClient().client, url("next=%2Freglages"))).toMatchObject({ ok: false, error: "missing_code" });
    const failed = await completeOAuthCallback(fakeClient({ exchangeError: { message: "boom: stack trace here" } }).client, url("code=abc"));
    expect(failed).toMatchObject({ ok: false, error: "exchange_failed" });
    expect(failed.redirectTo).not.toContain("boom");
  });

  it("connexion d'un admin (sans compte joueur préalable, cible /admin) : le changement d'identité est normal", async () => {
    const { client } = fakeClient({ before: null, after: OTHER });
    expect(await completeOAuthCallback(client, url("code=abc&next=%2Fadmin"))).toEqual({ ok: true, redirectTo: "/admin" });
    // un joueur anonyme qui se retrouve avec un autre compte sur /reglages n'est PAS un cas admin
    const { client: c2 } = fakeClient({ after: OTHER });
    expect((await completeOAuthCallback(c2, url("code=abc&next=%2Freglages"))).error).toBe("session_mismatch");
  });

  it("`next` : seuls les chemins internes sont suivis (pas de redirection ouverte)", () => {
    expect(safeNext("/reglages")).toBe("/reglages");
    expect(safeNext("/reglages?tab=1")).toBe("/reglages?tab=1");
    for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)", "evil", "", null, undefined, "/ok\nSet-Cookie: x=1"]) {
      expect(safeNext(bad as string | null | undefined), String(bad)).toBe("/sondage");
    }
  });
});

describe("GET /auth/callback (Route Handler)", () => {
  it("303 vers `next` ; en cas d'erreur 303 vers `next?auth_error=…` ; jamais de corps ni de cache", async () => {
    vi.resetModules();
    const { client } = fakeClient({ after: OTHER });
    vi.doMock("@/lib/supabase/server", () => ({ createSupabaseServer: async () => client }));
    const { GET } = await import("@/app/auth/callback/route");
    const { NextRequest } = await import("next/server");
    const res = await GET(new NextRequest("https://kudo.test/auth/callback?code=abc&next=%2Freglages"));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://kudo.test/reglages?auth_error=session_mismatch");
    expect(res.headers.get("cache-control")).toBe("private, no-store");

    vi.resetModules();
    const ok = fakeClient();
    vi.doMock("@/lib/supabase/server", () => ({ createSupabaseServer: async () => ok.client }));
    const { GET: GET2 } = await import("@/app/auth/callback/route");
    const good = await GET2(new NextRequest("https://kudo.test/auth/callback?code=abc&next=%2Freglages"));
    expect(good.headers.get("location")).toBe("https://kudo.test/reglages");

    vi.resetModules();
    vi.doMock("@/lib/supabase/server", () => ({
      createSupabaseServer: async () => {
        throw new Error("cookies indisponibles");
      },
    }));
    const { GET: GET3 } = await import("@/app/auth/callback/route");
    const crashed = await GET3(new NextRequest("https://kudo.test/auth/callback?code=abc"));
    expect(crashed.status).toBe(303);
    expect(crashed.headers.get("location")).toBe("https://kudo.test/?auth_error=oauth_error");
    vi.doUnmock("@/lib/supabase/server");
  });
});
