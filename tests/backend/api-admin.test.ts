import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdminForbiddenName, AdminMember, AdminPromoRow, AdminQuestion, AdminSettings, Kpis } from "@/lib/contracts/types";
import { GET as getKpis } from "@/app/api/admin/kpis/route";
import { GET as listQuestions, POST as createQuestions } from "@/app/api/admin/questions/route";
import { DELETE as deleteQuestion, PATCH as patchQuestion } from "@/app/api/admin/questions/[id]/route";
import { GET as listPromos, POST as createPromo } from "@/app/api/admin/promos/route";
import { PATCH as patchPromo } from "@/app/api/admin/promos/[id]/route";
import { GET as listMembers } from "@/app/api/admin/promos/[id]/members/route";
import { DELETE as removeAmbassador, POST as setAmbassador } from "@/app/api/admin/promos/[id]/ambassador/route";
import { POST as inviteLink } from "@/app/api/admin/promos/[id]/invite-link/route";
import { GET as getSettings, PATCH as patchSettings } from "@/app/api/admin/settings/route";
import { GET as listForbidden, POST as addForbidden } from "@/app/api/admin/forbidden-names/route";
import { GET as byInvite } from "@/app/api/promos/by-invite/[code]/route";
import { POST as join } from "@/app/api/join/route";
import { ADMIN_EMAIL, call, createApp, type TestApp, type TestUser } from "./helpers/app";
import { makeCrowd } from "./helpers/seed";

let app: TestApp;
let admin: TestUser;
beforeAll(async () => {
  app = await createApp();
  const u = await app.newAuthUser();
  admin = { id: u.id, googleEmail: ADMIN_EMAIL };
});
afterAll(async () => {
  await app.close();
});

describe("contrôle d'accès administrateur", () => {
  it("401 sans session, 403 pour un joueur ou pour un compte anonyme portant l'e-mail admin", async () => {
    const { users } = await makeCrowd(app.t, 3, 3);
    const spoof = await app.newAuthUser();
    const routes: Array<[string, unknown, string]> = [
      ["GET", getKpis, "/api/admin/kpis"],
      ["GET", listQuestions, "/api/admin/questions"],
      ["GET", getSettings, "/api/admin/settings"],
      ["GET", listForbidden, "/api/admin/forbidden-names"],
    ];
    for (const [method, handler, url] of routes) {
      expect((await call(handler, method, url)).status, url).toBe(401);
      expect((await call(handler, method, url, { user: { id: users[0].id } })).status, url).toBe(403);
      expect((await call(handler, method, url, { user: { id: spoof.id, anonymous: true, email: ADMIN_EMAIL } })).status, url).toBe(403);
      expect((await call(handler, method, url, { user: admin })).status, url).toBe(200);
    }
    // un autre compte Google n'est pas admin
    const other = await app.newAuthUser();
    expect((await call(getKpis, "GET", "/api/admin/kpis", { user: { id: other.id, googleEmail: "intrus@example.test" } })).status).toBe(403);
  });

  it("refuse les appels venant d'une autre origine (protection CSRF)", async () => {
    const r = await call(createQuestions, "POST", "/api/admin/questions", {
      user: admin, headers: { origin: "https://evil.example" }, body: { text: "Qui met l'ambiance ?", theme: "ambiance" },
    });
    expect(r.status).toBe(403);
  });
});

describe("GET /api/admin/kpis", () => {
  it("forme du contrat : 6 indicateurs avec cibles et seuils d'arrêt, entonnoir complet", async () => {
    const r = await call<Kpis>(getKpis, "GET", "/api/admin/kpis?days=14", { user: admin });
    expect(r.body).toMatchObject({
      windowDays: 14,
      promosOpen: { target: 10, stopBelow: 3 },
      sharersRate: { target: 0.2, stopBelow: 0.05 },
      newViaSharedLinkRate: { target: 0.5, stopBelow: 0.2 },
      d7Retention: { target: 0.3, stopBelow: 0.1 },
      viralCoefficient: { target: 0.5, stopBelow: 0.1 },
      medianSecondsClickToFirstVote: { target: 60, stopAbove: 180 },
    });
    // V3 : l'entonnoir inclut aussi la découverte publique et la création des promotions.
    expect(Object.keys(r.body.funnel).sort()).toEqual(
      ["account_secured", "first_vote", "install_accepted", "install_prompt_shown", "invite_click", "join", "notif_accepted", "notif_prompt_shown",
        "referral_qualified", "referral_visit", "return_d7", "session_completed", "share_clicked", "share_completed", "share_intent", "signup_attributed",
        "landing_view", "promo_join_intent", "promo_create_intent", "promo_search", "public_qr_open", "personal_qr_open", "promo_request_started",
        "promo_request_submitted", "promo_request_accepted", "promo_request_rejected", "promo_opened"].sort(),
    );
    expect(r.body.acquisition).toMatchObject({ requestsPending: expect.any(Number), promosOpen: expect.any(Number), usersActivated: expect.any(Number) });
    // v2 : KPI principal de croissance + rétention stricte J7 / large J7–J13 (fuseau Africa/Abidjan)
    expect(r.body.growth).toMatchObject({
      activeUsers: expect.any(Number), activatedReferrals: expect.any(Number), activationRate: expect.any(Number), shareIntents: expect.any(Number),
      personal: { visits: expect.any(Number), signupsAttributed: expect.any(Number), activated: expect.any(Number) },
      community: { visits: expect.any(Number), signupsAttributed: expect.any(Number), activated: expect.any(Number) },
    });
    expect(r.body.retention).toMatchObject({
      timezone: "Africa/Abidjan",
      d7Strict: { cohort: expect.any(Number), retained: expect.any(Number), rate: expect.any(Number) },
      d7to13: { cohort: expect.any(Number), retained: expect.any(Number), rate: expect.any(Number) },
    });
    expect(typeof r.body.promosOpen.value).toBe("number");
    expect((await call<Kpis>(getKpis, "GET", "/api/admin/kpis", { user: admin })).body.windowDays).toBe(28);
    for (const days of ["0", "abc", "1000"]) {
      expect((await call(getKpis, "GET", `/api/admin/kpis?days=${days}`, { user: admin })).status, days).toBe(422);
    }
  });
});

describe("questions", () => {
  it("création unitaire, lot, doublons ignorés, modification, archivage/suppression", async () => {
    const one = await call<AdminQuestion>(createQuestions, "POST", "/api/admin/questions", {
      user: admin, body: { text: "Qui a le plus de swag en cours ?", theme: "style" }, // ADAPTÉ (v2) : plus de champ `audience`
    });
    expect(one.status).toBe(201);
    expect(one.body).toMatchObject({ theme: "style", active: false, createdAt: expect.any(String) });
    expect(one.body).not.toHaveProperty("audience");
    // v2 : un ancien client qui enverrait encore `audience` n'est pas refusé, mais le champ est ignoré (ni stocké, ni renvoyé)
    const stale = await call<AdminQuestion>(createQuestions, "POST", "/api/admin/questions", { user: admin, body: { text: "Qui garde toujours le sourire ?", theme: "humour", audience: "boys" } });
    expect(stale.status).toBe(201);
    expect(stale.body).not.toHaveProperty("audience");
    // même texte : conflit explicite
    const dup = await call(createQuestions, "POST", "/api/admin/questions", { user: admin, body: { text: "Qui a le plus de swag en cours ?", theme: "style" } });
    expect(dup.status).toBe(409);

    const batch = await call<AdminQuestion[]>(createQuestions, "POST", "/api/admin/questions", {
      user: admin,
      body: { items: [
        { text: "Qui fait rire toute la classe ?", theme: "humour", active: true },
        { text: "Qui aide toujours avant les examens ?", theme: "entraide" },
        { text: "Qui fait rire toute la classe ?", theme: "humour" },
      ] },
    });
    expect(batch.status).toBe(201);
    expect(batch.body.length).toBeGreaterThanOrEqual(2);

    for (const bad of [{ text: "x", theme: "style" }, { text: "Question valide ?", theme: "amour" }, { items: [] }]) {
      expect((await call(createQuestions, "POST", "/api/admin/questions", { user: admin, body: bad })).status, JSON.stringify(bad)).toBe(422);
    }

    const patched = await call<AdminQuestion>(patchQuestion, "PATCH", `/api/admin/questions/${one.body.id}`, { user: admin, params: { id: one.body.id }, body: { active: true } });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ id: one.body.id, active: true });
    expect(patched.body).not.toHaveProperty("audience");
    // v2 : le ciblage par genre n'existe plus
    expect((await call(patchQuestion, "PATCH", `/api/admin/questions/${one.body.id}`, { user: admin, params: { id: one.body.id }, body: { audience: "girls" } })).status).toBe(422);
    expect((await call(patchQuestion, "PATCH", `/api/admin/questions/${one.body.id}`, { user: admin, params: { id: one.body.id }, body: {} })).status).toBe(422);
    expect((await call(patchQuestion, "PATCH", `/api/admin/questions/${crypto.randomUUID()}`, { user: admin, params: { id: crypto.randomUUID() }, body: { active: false } })).status).toBe(404);

    const list = await call<AdminQuestion[]>(listQuestions, "GET", "/api/admin/questions", { user: admin });
    expect(list.body.some((q) => q.id === one.body.id)).toBe(true);

    // jamais servie : suppression définitive
    const del = await call(deleteQuestion, "DELETE", `/api/admin/questions/${one.body.id}`, { user: admin, params: { id: one.body.id } });
    expect(del.status).toBe(204);
    expect((await call<AdminQuestion[]>(listQuestions, "GET", "/api/admin/questions", { user: admin })).body.some((q) => q.id === one.body.id)).toBe(false);
  });

  it("une question déjà servie est archivée (désactivée), pas détruite : les flammes reçues restent lisibles", async () => {
    const { users } = await makeCrowd(app.t, 5, 5);
    const [q] = await app.t.q<{ id: string }>("insert into questions (text, theme, audience, active) values ('Qui illumine la classe ?','style','all',true) returning id");
    await app.t.q(
      "insert into votes (voter_id, candidate_id, question_id, promo_id, ranked) select $1,$2,$3,promo_id,true from memberships where user_id=$1",
      [users[0].id, users[1].id, q.id],
    );
    const del = await call(deleteQuestion, "DELETE", `/api/admin/questions/${q.id}`, { user: admin, params: { id: q.id } });
    expect(del.status).toBe(204);
    const [row] = await app.t.q<{ active: boolean }>("select active from questions where id=$1", [q.id]);
    expect(row.active).toBe(false);
  });
});

describe("promos, ambassadeur, liens", () => {
  it("création d'une promo (libellé, seuil par défaut), lien d'invitation, liste, seuil modifiable", async () => {
    const created = await call<AdminPromoRow>(createPromo, "POST", "/api/admin/promos", {
      user: admin, body: { etablissement: "Université de Cocody", filiere: "Droit", niveau: "L3", annee: "2026-2027" },
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ label: expect.stringContaining("Cocody"), memberCount: 0, openThreshold: 20, isOpen: false, ambassadorName: null });
    const id = created.body.id;

    expect((await call(createPromo, "POST", "/api/admin/promos", { user: admin, body: { etablissement: "X" } })).status).toBe(422);
    expect((await call(createPromo, "POST", "/api/admin/promos", { user: { id: (await makeCrowd(app.t, 3, 3)).users[0].id }, body: { etablissement: "Université Y", filiere: "A", niveau: "L1", annee: "2026" } })).status).toBe(403);

    const link = await call<{ code: string; url: string }>(inviteLink, "POST", `/api/admin/promos/${id}/invite-link`, { user: admin, params: { id } });
    expect(link.status).toBe(200);
    expect(link.body.url).toBe(`https://flamme.test/j/${link.body.code}`);
    const same = await call<{ code: string }>(inviteLink, "POST", `/api/admin/promos/${id}/invite-link`, { user: admin, params: { id } });
    expect(same.body.code).toBe(link.body.code);

    // le lien fonctionne tel quel pour s'inscrire
    const pub = await call<{ promo: { id: string } }>(byInvite, "GET", `/api/promos/by-invite/${link.body.code}?preview=1`, { params: { code: link.body.code } });
    expect(pub.status).toBe(200);

    const patched = await call<AdminPromoRow>(patchPromo, "PATCH", `/api/admin/promos/${id}`, { user: admin, params: { id }, body: { openThreshold: 5 } });
    expect(patched.body.openThreshold).toBe(5);
    expect((await call(patchPromo, "PATCH", `/api/admin/promos/${id}`, { user: admin, params: { id }, body: { openThreshold: 1 } })).status).toBe(422);
    expect((await call(patchPromo, "PATCH", `/api/admin/promos/${id}`, { user: admin, params: { id }, body: { scope: "monde" } })).status).toBe(422);

    // rotation : l'ancien lien est révoqué
    const rotated = await call<{ code: string }>(inviteLink, "POST", `/api/admin/promos/${id}/invite-link`, { user: admin, params: { id }, body: { rotate: true } });
    expect(rotated.body.code).not.toBe(link.body.code);
    expect((await call(byInvite, "GET", `/api/promos/by-invite/${link.body.code}?preview=1`, { params: { code: link.body.code } })).status).toBe(404);

    const list = await call<AdminPromoRow[]>(listPromos, "GET", "/api/admin/promos", { user: admin });
    expect(list.body.some((p) => p.id === id)).toBe(true);
  });

  it("l'ambassadeur : nommé par l'admin parmi les membres, visible dans la liste et les membres ; la rotation du lien lui est refusée", async () => {
    const { promo, users } = await makeCrowd(app.t, 5, 5);
    const target = users[0];
    const set = await call(setAmbassador, "POST", `/api/admin/promos/${promo.id}/ambassador`, { user: admin, params: { id: promo.id }, body: { userId: target.id } });
    expect(set.status).toBe(204);

    const members = await call<AdminMember[]>(listMembers, "GET", `/api/admin/promos/${promo.id}/members`, { user: admin, params: { id: promo.id } });
    expect(members.status).toBe(200);
    expect(members.body).toHaveLength(10);
    expect(members.body.find((m) => m.userId === target.id)).toMatchObject({ role: "ambassador", displayName: target.name, photoUrl: null });
    expect(members.body.filter((m) => m.role === "ambassador")).toHaveLength(1);

    const asAmb = { id: target.id };
    expect((await call(listMembers, "GET", `/api/admin/promos/${promo.id}/members`, { user: asAmb, params: { id: promo.id } })).status).toBe(200);
    const mine = await call<AdminPromoRow[]>(listPromos, "GET", "/api/admin/promos", { user: asAmb });
    expect(mine.body.map((p) => p.id)).toEqual([promo.id]);
    expect(mine.body[0].ambassadorName).toBe(target.name);
    expect((await call(inviteLink, "POST", `/api/admin/promos/${promo.id}/invite-link`, { user: asAmb, params: { id: promo.id } })).status).toBe(200);
    expect((await call(inviteLink, "POST", `/api/admin/promos/${promo.id}/invite-link`, { user: asAmb, params: { id: promo.id }, body: { rotate: true } })).status).toBe(403);
    expect((await call(setAmbassador, "POST", `/api/admin/promos/${promo.id}/ambassador`, { user: asAmb, params: { id: promo.id }, body: { userId: users[1].id } })).status).toBe(403);

    // un joueur ordinaire de la promo ne voit pas les membres
    expect((await call(listMembers, "GET", `/api/admin/promos/${promo.id}/members`, { user: { id: users[2].id }, params: { id: promo.id } })).status).toBe(403);

    // un membre d'une autre promo ne peut pas être nommé
    const outsider = (await makeCrowd(app.t, 3, 3)).users[0];
    expect((await call(setAmbassador, "POST", `/api/admin/promos/${promo.id}/ambassador`, { user: admin, params: { id: promo.id }, body: { userId: outsider.id } })).status).toBeGreaterThanOrEqual(400);

    const del = await call(removeAmbassador, "DELETE", `/api/admin/promos/${promo.id}/ambassador`, { user: admin, params: { id: promo.id } });
    expect(del.status).toBe(204);
    const after = await call<AdminMember[]>(listMembers, "GET", `/api/admin/promos/${promo.id}/members`, { user: admin, params: { id: promo.id } });
    expect(after.body.filter((m) => m.role === "ambassador")).toHaveLength(0);
  });

  it("SPEC « petites promos » : l'ambassadeur élargit le périmètre de SA promo après 7 jours sous le seuil ; le seuil reste à l'admin", async () => {
    const { promo, users } = await makeCrowd(app.t, 2, 1, { openThreshold: 20 });
    const amb = { id: users[0].id };
    await call(setAmbassador, "POST", `/api/admin/promos/${promo.id}/ambassador`, { user: admin, params: { id: promo.id }, body: { userId: amb.id } });
    const patch = (user: TestUser | undefined, body: unknown, id = promo.id) =>
      call<AdminPromoRow & { error?: { code: string } }>(patchPromo, "PATCH", `/api/admin/promos/${id}`, { user, params: { id }, body });

    // trop tôt : l'élargissement n'est pas encore proposé
    expect((await patch(amb, { scope: "filiere" })).status).toBe(403);
    expect((await patch(undefined, { scope: "filiere" })).status).toBe(401);

    await app.t.q("update promos set created_at = now() - interval '8 days' where id = $1", [promo.id]);
    const widened = await patch(amb, { scope: "filiere" });
    expect(widened.status).toBe(200);
    expect(widened.body).toMatchObject({ id: promo.id, scope: "filiere", ambassadorName: users[0].name });
    // le compte repart de zéro : pas de second élargissement tout de suite
    expect((await patch(amb, { scope: "etablissement" })).status).toBe(403);
    // resserrer est toujours possible
    expect((await patch(amb, { scope: "promo" })).body.scope).toBe("promo");

    // le seuil d'ouverture reste réservé à l'admin
    expect((await patch(amb, { openThreshold: 3 })).status).toBe(403);
    expect((await patch(amb, { scope: "filiere", openThreshold: 3 })).status).toBe(403);
    expect((await patch(amb, { scope: "monde" })).status).toBe(422);
    expect((await patch(admin, { openThreshold: 3 })).body.openThreshold).toBe(3);

    // ni un joueur ordinaire, ni l'ambassadeur d'une autre promo
    expect((await patch({ id: users[1].id }, { scope: "promo" })).status).toBe(403);
    const other = await makeCrowd(app.t, 2, 1, { openThreshold: 20 });
    await call(setAmbassador, "POST", `/api/admin/promos/${other.promo.id}/ambassador`, { user: admin, params: { id: other.promo.id }, body: { userId: other.users[0].id } });
    expect((await patch({ id: other.users[0].id }, { scope: "promo" })).status).toBe(403);
    // l'admin garde la main sur toutes les promos
    expect((await patch(admin, { scope: "etablissement" })).body.scope).toBe("etablissement");
  });
});

describe("réglages", () => {
  it("lecture, modification partielle, validation des bornes, effet immédiat sur la logique", async () => {
    const before = await call<AdminSettings>(getSettings, "GET", "/api/admin/settings", { user: admin });
    expect(before.body).toMatchObject({
      openThreshold: 20, questionsPerSession: 12, pauseMinutes: 60, reportsBeforeRemoval: 3,
    });
    expect(before.body).not.toHaveProperty("newAccountVoteDelayHours"); // ADAPTÉ (v2) : l'ancienneté de 48 h est une règle fixe de la base, plus un réglage
    // ADAPTÉ (v2) : les réglages d'indices (minHintGroupSize, hintRequiresNotifications) n'existent plus
    expect(before.body).not.toHaveProperty("minHintGroupSize");
    expect(before.body).not.toHaveProperty("hintRequiresNotifications");
    const r = await call<AdminSettings>(patchSettings, "PATCH", "/api/admin/settings", { user: admin, body: { questionsPerSession: 8, pauseMinutes: 30 } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ questionsPerSession: 8, pauseMinutes: 30, openThreshold: 20 });
    for (const bad of [{}, { openThreshold: 1 }, { questionsPerSession: 0 }, { pauseMinutes: -1 }, { flameDeliveryDelayHoursMin: 5, flameDeliveryDelayHoursMax: 2 }, { inconnu: 3 }, { minHintGroupSize: 5 }, { hintRequiresNotifications: true }]) {
      const res = await call(patchSettings, "PATCH", "/api/admin/settings", { user: admin, body: bad });
      expect(res.status, JSON.stringify(bad)).toBe(422);
    }
    // remise aux valeurs d'origine
    await call(patchSettings, "PATCH", "/api/admin/settings", { user: admin, body: { questionsPerSession: 12, pauseMinutes: 60 } });
  });
});

describe("mots interdits", () => {
  it("ajout d'un mot (objet) ou d'une liste (tableau) ; normalisé ; bloque ensuite les inscriptions", async () => {
    const one = await call<AdminForbiddenName>(addForbidden, "POST", "/api/admin/forbidden-names", { user: admin, body: { word: "Zorglub" } });
    expect(one.status).toBe(201);
    expect(one.body).toMatchObject({ id: expect.any(String), word: "zorglub" });
    const many = await call<AdminForbiddenName[]>(addForbidden, "POST", "/api/admin/forbidden-names", { user: admin, body: { words: ["Kroumir", "Bidule"] } });
    expect(many.status).toBe(201);
    expect(many.body.map((w) => w.word).sort()).toEqual(["bidule", "kroumir"]);
    expect((await call(addForbidden, "POST", "/api/admin/forbidden-names", { user: admin, body: { word: "a" } })).status).toBe(422);
    expect((await call(addForbidden, "POST", "/api/admin/forbidden-names", { user: admin, body: {} })).status).toBe(422);
    const list = await call<AdminForbiddenName[]>(listForbidden, "GET", "/api/admin/forbidden-names", { user: admin });
    expect(list.body.map((w) => w.word)).toEqual(expect.arrayContaining(["zorglub", "kroumir", "bidule"]));

    const { promo } = await makeCrowd(app.t, 3, 3);
    const newcomer = await app.newAuthUser();
    const blocked = await call<{ error: { code: string } }>(join, "POST", "/api/join", {
      user: newcomer, body: { inviteCode: promo.code, displayName: "Zorglub K.", isAdult: true },
    });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe("name_not_allowed");
  });
});
