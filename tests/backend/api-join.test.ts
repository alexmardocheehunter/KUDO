import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Me, PromoPublic } from "@/lib/contracts/types";
import { POST as join } from "@/app/api/join/route";
import { GET as byInvite } from "@/app/api/promos/by-invite/[code]/route";
import { GET as getMe } from "@/app/api/me/route";
import { createApp, call, type TestApp } from "./helpers/app";
import { makePromo, joinUser } from "./helpers/seed";

let app: TestApp;
let promo: { id: string; code: string };
beforeAll(async () => {
  app = await createApp();
  promo = await makePromo(app.t, { openThreshold: 20 });
});
afterAll(async () => {
  await app.close();
});

const body = (over: Record<string, unknown> = {}) => ({
  inviteCode: promo.code,
  displayName: "Awa K.",
  isAdult: true, // ADAPTÉ (v2) : plus de champ `gender`

  ...over,
});
const cookieOf = (headers: Headers) => (headers.get("set-cookie") ?? "").split(";")[0];

describe("POST /api/join", () => {
  it("exige une session : 401 unauthenticated avec le corps d'erreur du contrat", async () => {
    const r = await call(join, "POST", "/api/join", { body: body() });
    expect(r.status).toBe(401);
    expect(r.body).toEqual({ error: { code: "unauthenticated", message: expect.any(String) } });
  });

  it("refuse sans la case « 18 ans ou plus » : 403 adult_required", async () => {
    const user = await app.newAuthUser();
    const r = await call<{ error: { code: string } }>(join, "POST", "/api/join", { user, body: body({ isAdult: false }) });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("adult_required");
  });

  it("filtre les prénoms interdits, y compris les variantes (leetspeak, ponctuation) : 422 name_not_allowed", async () => {
    const user = await app.newAuthUser();
    for (const name of ["Putain", "p.u.t.e", "Nique", "N1que", "Admin", "Équipe", "FUUUCK"]) {
      const r = await call<{ error: { code: string } }>(join, "POST", "/api/join", { user, body: body({ displayName: name }) });
      expect(r.status, name).toBe(422);
      expect(["name_not_allowed", "validation"]).toContain(r.body.error.code);
    }
    const nick = await call<{ error: { code: string } }>(join, "POST", "/api/join", { user, body: body({ classNickname: "Salope" }) });
    expect(nick.status).toBe(422);
    expect(nick.body.error.code).toBe("name_not_allowed");
    // les prénoms ordinaires, même proches de mots filtrés, passent
    const fresh = await app.newAuthUser();
    const ok = await call<{ me: Me }>(join, "POST", "/api/join", { user: fresh, body: body({ displayName: "Monique C." }) });
    expect(ok.status).toBe(201);
  });

  it("valide le corps (prénom, lien, majorité) : 422 validation", async () => {
    const user = await app.newAuthUser();
    for (const bad of [{ displayName: "A" }, { displayName: "<script>" }, { inviteCode: "!!" }, { isAdult: "oui" }]) {
      const r = await call<{ error: { code: string } }>(join, "POST", "/api/join", { user, body: body(bad) });
      expect(r.status, JSON.stringify(bad)).toBe(422);
      expect(r.body.error.code).toBe("validation");
    }
    const notJson = await call(join, "POST", "/api/join", { user, body: "pas du json" });
    expect(notJson.status).toBe(422);
  });

  it("crée le profil : Me complet, cookie fl_vid, lien personnel", async () => {
    const user = await app.newAuthUser();
    const r = await call<{ me: Me }>(join, "POST", "/api/join", { user, body: body({ displayName: "  Adjoua   Koné ", classNickname: "La Boss" }) });
    expect(r.status).toBe(201);
    expect(r.body.me).toMatchObject({
      id: user.id,
      displayName: "Adjoua Koné",
      classNickname: "La Boss",
      isAnonymous: true,
      isAdmin: false,
      role: "player",
      photoUrl: null,
      hiddenFromPolls: false,
      notificationsEnabled: false,
      flamesUnread: 0,
    });
    // v2 : aucun genre ni indice dans le profil ; statut de membre absent = actif
    expect(r.body.me).not.toHaveProperty("gender");
    expect(r.body.me.membershipStatus ?? "active").toBe("active");
    expect(r.body.me.promo).toMatchObject({ id: promo.id, memberCount: expect.any(Number), isOpen: false, openThreshold: 20 });
    expect(r.body.me.promo?.label).toContain("Droit");
    expect(r.headers.get("set-cookie")).toMatch(/^fl_vid=[0-9a-f-]{36}; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Lax/);
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    const me = await call<Me>(getMe, "GET", "/api/me", { user });
    expect(me.status).toBe(200);
    expect(me.body.id).toBe(user.id);
  });

  it("un ancien client qui envoie encore `gender` n'est pas refusé, mais la valeur est ignorée (ni stockée, ni renvoyée)", async () => {
    const user = await app.newAuthUser();
    const r = await call<{ me: Me }>(join, "POST", "/api/join", { user, body: { ...body(), gender: "girl" } });
    expect(r.status).toBe(201);
    expect(r.body.me).not.toHaveProperty("gender");
    const [row] = await app.t.q<{ gender: string | null }>("select gender from profiles where id = $1", [user.id]);
    expect(row.gender).toBeNull();
  });

  it("409 already_member si le compte est déjà inscrit", async () => {
    const user = await app.newAuthUser();
    await call(join, "POST", "/api/join", { user, body: body() });
    const again = await call<{ error: { code: string } }>(join, "POST", "/api/join", { user, body: body() });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("already_member");
  });

  it("un seul compte par navigateur : le même cookie fl_vid ne crée pas deux comptes", async () => {
    const u1 = await app.newAuthUser();
    const first = await call(join, "POST", "/api/join", { user: u1, body: body() });
    const vid = cookieOf(first.headers);
    expect(vid).toMatch(/^fl_vid=/);
    const u2 = await app.newAuthUser();
    const second = await call<{ error: { code: string } }>(join, "POST", "/api/join", { user: u2, body: body(), headers: { cookie: vid } });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("conflict");
    const other = await call(join, "POST", "/api/join", { user: u2, body: body(), headers: { cookie: `fl_vid=${crypto.randomUUID()}` } });
    expect(other.status).toBe(201);
  });

  it("lien inconnu : 404 not_found", async () => {
    const user = await app.newAuthUser();
    const r = await call<{ error: { code: string } }>(join, "POST", "/api/join", { user, body: body({ inviteCode: "zzzzzzz" }) });
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe("not_found");
  });

  it("rattache le filleul à son parrain (lien personnel) et la promo compte l'inscrit", async () => {
    const sponsor = await joinUser(app.t, promo.code, { name: "Parrain P." });
    const [{ code }] = await app.t.q<{ code: string }>("select code from invites where owner_user_id=$1", [sponsor.id]);
    const user = await app.newAuthUser();
    const before = await call<PromoPublic>(byInvite, "GET", `/api/promos/by-invite/${promo.code}?preview=1`, { params: { code: promo.code } });
    const r = await call(join, "POST", "/api/join", { user, body: body({ inviteCode: code }) });
    expect(r.status).toBe(201);
    const [m] = await app.t.q<{ referrer_id: string; via_player_link: boolean }>("select referrer_id, via_player_link from memberships where user_id=$1", [user.id]);
    expect(m).toEqual({ referrer_id: sponsor.id, via_player_link: true });
    const after = await call<PromoPublic>(byInvite, "GET", `/api/promos/by-invite/${promo.code}?preview=1`, { params: { code: promo.code } });
    expect(after.body.memberCount).toBe(before.body.memberCount + 1);
  });

  it("limite de débit par compte : 429 rate_limited avec Retry-After", async () => {
    const user = await app.newAuthUser();
    let last = await call(join, "POST", "/api/join", { user, body: "x" });
    for (let i = 0; i < 9; i++) last = await call(join, "POST", "/api/join", { user, body: "x" });
    expect(last.status).toBe(429);
    expect((last.body as { error: { code: string } }).error.code).toBe("rate_limited");
    expect(Number(last.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("refuse une écriture venue d'un autre site (origine)", async () => {
    const user = await app.newAuthUser();
    const r = await call<{ error: { code: string } }>(join, "POST", "/api/join", { user, body: body(), headers: { origin: "https://evil.example" } });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("forbidden");
  });
});

describe("GET /api/promos/by-invite/{code} (public)", () => {
  const get = (code: string, query = "", headers: Record<string, string> = {}) =>
    call<PromoPublic>(byInvite, "GET", `/api/promos/by-invite/${code}${query}`, { params: { code }, headers });
  const clicks = async () => Number((await app.t.q<{ n: string }>("select count(*)::text n from events where event='invite_click'"))[0].n);

  it("renvoie la promo publique sans session et pose le cookie visiteur", async () => {
    const p = await makePromo(app.t, { filiere: "Médecine", niveau: "M1" });
    const r = await get(p.code);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: p.id, openThreshold: 20, isOpen: false, missing: 20, scope: "promo" });
    expect(r.body.label).toContain("Médecine");
    expect(r.headers.get("set-cookie")).toMatch(/^fl_vid=/);
  });

  it("compte un clic par visiteur et par lien, pas pour l'aperçu (?preview=1) ni les robots", async () => {
    const p = await makePromo(app.t);
    const base = await clicks();
    const first = await get(p.code);
    const vid = cookieOf(first.headers);
    await get(p.code, "", { cookie: vid });
    await get(p.code, "", { cookie: vid });
    expect(await clicks()).toBe(base + 1);
    await get(p.code, "?preview=1");
    await get(p.code, "", { "user-agent": "WhatsApp/2.23.20 A" });
    await get(p.code, "", { "user-agent": "facebookexternalhit/1.1" });
    await get(p.code, "", { "user-agent": "Googlebot/2.1" });
    expect(await clicks()).toBe(base + 1);
    // les navigateurs intégrés de TikTok / Instagram sont de vrais visiteurs
    await get(p.code, "", { "user-agent": "Mozilla/5.0 (Linux; Android 13) Chrome/120 musical_ly TikTok" });
    expect(await clicks()).toBe(base + 2);
    const preview = await get(p.code, "?preview=1");
    expect(preview.headers.get("set-cookie")).toBeNull();
  });

  it("404 pour un code inconnu ou mal formé", async () => {
    expect((await get("zzzzzzz")).status).toBe(404);
    const bad = await get("a%20b");
    expect(bad.status).toBe(404);
  });
});

describe("GET /api/me", () => {
  it("401 sans session, profil synthétique sans communauté et pour un admin Google lié", async () => {
    expect((await call(getMe, "GET", "/api/me")).status).toBe(401);
    const user = await app.newAuthUser();
    const none = await call<Me>(getMe, "GET", "/api/me", { user });
    expect(none.status).toBe(200);
    expect(none.body).toMatchObject({ promo: null, isAdmin: false });

    const admin = { id: user.id, googleEmail: "alex@example.test" };
    const r = await call<Me>(getMe, "GET", "/api/me", { user: admin });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ isAdmin: true, promo: null, isAnonymous: false });

    // un e-mail admin sans Google lié (anonyme) ne donne aucun droit
    const fake = await call<Me>(getMe, "GET", "/api/me", { user: { id: user.id, email: "alex@example.test", anonymous: true } });
    expect(fake.status).toBe(200);
    expect(fake.body).toMatchObject({ promo: null, isAdmin: false, isAnonymous: true });
  });
});
