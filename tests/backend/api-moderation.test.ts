import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdminAuditEntry, AdminReport, Me } from "@/lib/contracts/types";
import { GET as getMe } from "@/app/api/me/route";
import { GET as getSession } from "@/app/api/session/route";
import { GET as getFlames } from "@/app/api/flames/route";
import { GET as adminAudit } from "@/app/api/admin/audit/route";
import { POST as reportRoute } from "@/app/api/reports/route";
import { POST as blockRoute } from "@/app/api/blocks/route";
import { POST as eventRoute } from "@/app/api/events/route";
import { GET as adminReports } from "@/app/api/admin/reports/route";
import { POST as resolveRoute } from "@/app/api/admin/reports/[id]/resolve/route";
import { ADMIN_EMAIL, call, createApp, type TestApp, type TestUser } from "./helpers/app";
import { addQuestions, joinUser, makeCrowd, type UserFixture } from "./helpers/seed";

let app: TestApp;
beforeAll(async () => {
  app = await createApp();
  await addQuestions(app.t, 15, { prefix: "api-mod" });
});
afterAll(async () => {
  await app.close();
});

const report = (user: TestUser, targetUserId: string, kind = "fake_profile") =>
  call(reportRoute, "POST", "/api/reports", { user, body: { kind, targetUserId } });
const me = (user: TestUser) => call<Me>(getMe, "GET", "/api/me", { user });
const status = async (user: TestUser) => (await me(user)).body.membershipStatus ?? "active"; // absent = actif
const memberRow = async (id: string) => (await app.t.q<{ status: string; quarantined_until: string | null }>("select status, quarantined_until from memberships where user_id=$1", [id]))[0];

async function adminUser(): Promise<TestUser> {
  const u = await app.newAuthUser();
  return { id: u.id, googleEmail: ADMIN_EMAIL };
}

describe("POST /api/reports", () => {
  it("validation, 401, cible inconnue ou hors promo, signalement de soi-même", async () => {
    const { users } = await makeCrowd(app.t, 5, 5);
    const a = { id: users[0].id };
    expect((await call(reportRoute, "POST", "/api/reports", { body: { kind: "fake_profile", targetUserId: users[1].id } })).status).toBe(401);
    expect((await report(a, "pas-un-uuid")).status).toBe(422);
    expect((await call(reportRoute, "POST", "/api/reports", { user: a, body: { kind: "autre", targetUserId: users[1].id } })).status).toBe(422);
    expect((await report(a, a.id)).status).toBe(422);
    expect((await report(a, crypto.randomUUID())).status).toBe(404);
    const outsider = (await makeCrowd(app.t, 3, 3)).users[0];
    expect((await report(a, outsider.id)).status).toBe(404);
    expect((await report(a, users[1].id)).status).toBe(204);
  });

  it("ADAPTÉ (v2, matrice 5) : 3 signaleurs distincts éligibles = quarantaine de 24 h SANS suppression ; plus de session, Kudos et profil lisibles", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const target = users[0];
    const reporters = users.slice(1, 5);
    // un même joueur qui signale deux fois ne compte qu'une fois
    expect((await report({ id: reporters[0].id }, target.id)).status).toBe(204);
    expect((await report({ id: reporters[0].id }, target.id)).status).toBe(204);
    expect((await report({ id: reporters[1].id }, target.id)).status).toBe(204);
    expect(await status({ id: target.id })).toBe("active");
    expect((await report({ id: reporters[2].id }, target.id)).status).toBe(204);

    const after = await me({ id: target.id });
    expect(after.status).toBe(200); // le profil reste lisible
    expect(after.body.membershipStatus).toBe("quarantined");
    const until = new Date(after.body.quarantinedUntil ?? "").getTime();
    expect(until).toBeGreaterThan(Date.now() + 23 * 3600_000);
    expect(until).toBeLessThanOrEqual(Date.now() + 25 * 3600_000);
    // jamais de suppression : la ligne d'appartenance est conservée
    expect(await memberRow(target.id)).toMatchObject({ status: "quarantined" });
    const session = await call<{ error: { code: string } }>(getSession, "GET", "/api/session", { user: { id: target.id } });
    expect(session.status).toBe(403);
    expect(session.body.error.code).toBe("forbidden");
    expect((await call(getFlames, "GET", "/api/flames", { user: { id: target.id } })).status).toBe(200); // les Kudos restent lisibles
    // la quarantaine est interdite d'interaction de jeu : il ne peut plus signaler non plus
    expect((await report({ id: target.id }, users[5].id)).status).toBe(403);

    // expiration paresseuse : passé l'échéance, le prochain appel rend l'accès
    await app.t.q("update memberships set quarantined_until = now() - interval '1 minute' where user_id = $1", [target.id]);
    expect(await status({ id: target.id })).toBe("active");
    expect((await call(getSession, "GET", "/api/session", { user: { id: target.id } })).status).toBe(200);
  });

  it("matrice 1 et 2 : trois comptes récents (< 48 h) ne mettent personne en quarantaine ; un signalement récent est enregistré mais ne compte pas", async () => {
    const { promo, users } = await makeCrowd(app.t, 3, 3);
    const target = users[0];
    const young = [await joinUser(app.t, promo.code, { ageHours: 10 }), await joinUser(app.t, promo.code, { ageHours: 20 }), await joinUser(app.t, promo.code, { ageHours: 47 })];
    const responses = [];
    for (const y of young) responses.push(await report({ id: y.id }, target.id));
    expect(responses.map((r) => r.status)).toEqual([204, 204, 204]);
    expect(await status({ id: target.id })).toBe("active");
    expect(await app.t.q("select 1 from reports where target_user_id=$1", [target.id])).toHaveLength(3); // enregistrés
    // 2 anciens + 3 récents : seulement 2 éligibles => toujours actif ; le 3e ancien déclenche
    expect((await report({ id: users[1].id }, target.id)).status).toBe(204);
    expect((await report({ id: users[2].id }, target.id)).status).toBe(204);
    expect(await status({ id: target.id })).toBe("active");
    expect((await report({ id: users[3].id }, target.id)).status).toBe(204);
    expect(await status({ id: target.id })).toBe("quarantined");
  });

  it("réponse identique quel que soit l'effet : 204 sans corps, mêmes en-têtes (aucun indice sur l'éligibilité ni le seuil)", async () => {
    const { promo, users } = await makeCrowd(app.t, 5, 5);
    const target = users[0];
    const young = await joinUser(app.t, promo.code, { ageHours: 5 });
    const shape = async (r: Awaited<ReturnType<typeof report>>) => ({
      status: r.status,
      body: r.res.status === 204 ? "" : JSON.stringify(r.body),
      headers: [...r.headers.entries()].filter(([k]) => !["date", "x-request-id"].includes(k)).sort(),
    });
    const counted = await shape(await report({ id: users[1].id }, target.id)); // éligible
    const ignored = await shape(await report({ id: young.id }, target.id)); // < 48 h : ne compte pas
    const duplicate = await shape(await report({ id: users[1].id }, target.id)); // idempotent
    await report({ id: users[2].id }, target.id);
    const triggering = await shape(await report({ id: users[3].id }, target.id)); // franchit le seuil
    for (const r of [ignored, duplicate, triggering]) expect(r).toEqual(counted);
    expect(counted.status).toBe(204);
    expect(counted.body).toBe("");
  });

  it("matrice 4 : plafond de 3 nouvelles cibles par signaleur sur 24 h (429 rate_limited) ; re-signaler la même cible reste idempotent", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const a = { id: users[0].id };
    for (const t of users.slice(1, 4)) expect((await report(a, t.id)).status).toBe(204);
    const fourth = await call<{ error: { code: string } }>(reportRoute, "POST", "/api/reports", { user: a, body: { kind: "fake_profile", targetUserId: users[4].id } });
    expect(fourth.status).toBe(429);
    expect(fourth.body.error.code).toBe("rate_limited");
    expect((await report(a, users[1].id)).status).toBe(204); // même cible : aucune erreur
    expect((await report(a, users[1].id, "not_in_promo")).status).toBe(204); // même cible, autre motif : idempotent aussi
  });

  it("limite de débit : 20 signalements par heure", async () => {
    const { users } = await makeCrowd(app.t, 5, 5);
    const a = { id: users[0].id };
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await report(a, crypto.randomUUID())).status;
    expect(last).toBe(429);
  });
});

describe("POST /api/blocks et POST /api/events", () => {
  it("blocage : 204, validation, un joueur bloqué sort des tirages", async () => {
    const { users } = await makeCrowd(app.t, 5, 5);
    const a = { id: users[0].id };
    const b = users[1];
    expect((await call(blockRoute, "POST", "/api/blocks", { user: a, body: { targetUserId: b.id } })).status).toBe(204);
    expect((await call(blockRoute, "POST", "/api/blocks", { user: a, body: { targetUserId: "x" } })).status).toBe(422);
    expect((await call(blockRoute, "POST", "/api/blocks", { body: { targetUserId: b.id } })).status).toBe(401);
    for (let i = 0; i < 15; i++) {
      const draw = await app.t.rpc<string[]>("fl_draw", { p_voter: a.id, p_audience: "all", p_need: 4 });
      expect(draw).not.toContain(b.id);
    }
  });

  it("ADAPTÉ (v2) : événements du client acceptés (share_intent = intention, share_clicked enregistré comme share_intent) ; événements serveur refusés", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const a = { id: users[0].id };
    for (const event of ["install_prompt_shown", "install_accepted", "notif_prompt_shown", "share_intent", "share_clicked", "share_completed"]) {
      expect((await call(eventRoute, "POST", "/api/events", { user: a, body: { event } })).status, event).toBe(204);
    }
    const count = async (event: string) => Number((await app.t.q<{ n: string }>("select count(*)::text n from events where user_id=$1 and event=$2", [a.id, event]))[0].n);
    const reserved = ["invite_click", "return_d7", "join", "first_vote", "referral_visit", "signup_attributed", "session_completed", "referral_qualified", "inconnu"];
    const before = Object.fromEntries(await Promise.all(reserved.map(async (e) => [e, await count(e)])));
    for (const event of reserved) {
      const r = await call<{ error: { code: string } }>(eventRoute, "POST", "/api/events", { user: a, body: { event } });
      expect(r.status, event).toBe(422);
      expect(r.body.error.code, event).toBe("validation");
    }
    expect((await call(eventRoute, "POST", "/api/events", { body: { event: "join" } })).status).toBe(401);
    expect(await count("share_intent")).toBe(2); // l'ancien nom share_clicked est enregistré comme share_intent
    expect(await count("share_clicked")).toBe(0);
    for (const event of reserved) expect(await count(event), event).toBe(before[event]); // rien d'écrit pour un événement refusé
  });
});

describe("administration des signalements (admin seulement)", () => {
  /** Une cible mise en quarantaine par 3 signaleurs éligibles. */
  async function quarantinedTarget(): Promise<{ promoUsers: UserFixture[]; target: UserFixture }> {
    const { users } = await makeCrowd(app.t, 6, 6);
    const target = users[0];
    for (const r of users.slice(1, 4)) await report({ id: r.id }, target.id);
    return { promoUsers: users, target };
  }
  const setAmbassador = async (u: UserFixture) =>
    app.t.rpc("fl_admin_set_ambassador", { p_promo: (await app.t.q<{ promo_id: string }>("select promo_id from memberships where user_id=$1", [u.id]))[0].promo_id, p_user: u.id });

  it("un joueur ordinaire n'a aucun accès (403), sans session 401", async () => {
    const { promoUsers } = await quarantinedTarget();
    expect((await call(adminReports, "GET", "/api/admin/reports", { user: { id: promoUsers[5].id } })).status).toBe(403);
    expect((await call(adminReports, "GET", "/api/admin/reports")).status).toBe(401);
  });

  it("matrice 6 : l'admin voit la file (sans identité des signaleurs), lève la quarantaine ; l'action est journalisée ; un e-mail admin sans Google lié n'est pas admin", async () => {
    const { promoUsers, target } = await quarantinedTarget();
    const admin = await adminUser();
    const list = await call<AdminReport[]>(adminReports, "GET", "/api/admin/reports", { user: admin });
    expect(list.status).toBe(200);
    const item = list.body.find((r) => r.targetUserId === target.id)!;
    expect(item).toMatchObject({ kind: "fake_profile", status: "open", reportCount: 3, eligibleReporters: 3, targetStatus: "quarantined", targetDisplayName: target.name });
    expect(typeof item.quarantinedUntil).toBe("string");
    const raw = JSON.stringify(item);
    for (const reporter of promoUsers.slice(1, 4)) expect(raw).not.toContain(reporter.id); // jamais l'identité des signaleurs

    const resolved = await call(resolveRoute, "POST", `/api/admin/reports/${item.id}/resolve`, { user: admin, params: { id: item.id }, body: { action: "restore_member" } });
    expect(resolved.status).toBe(204);
    expect(await status({ id: target.id })).toBe("active");
    const bad = await call(resolveRoute, "POST", `/api/admin/reports/${item.id}/resolve`, { user: admin, params: { id: item.id }, body: { action: "explose" } });
    expect(bad.status).toBe(422);
    // `remove_photo` n'existe plus dans le contrat v2 (photos désactivées)
    expect((await call(resolveRoute, "POST", `/api/admin/reports/${item.id}/resolve`, { user: admin, params: { id: item.id }, body: { action: "remove_photo" } })).status).toBe(422);

    const audit = await call<AdminAuditEntry[]>(adminAudit, "GET", "/api/admin/audit", { user: admin });
    expect(audit.status).toBe(200);
    const entry = audit.body.find((e) => e.action === "report_restore_member" && e.targetUserId === target.id);
    expect(entry).toMatchObject({ actorId: admin.id, reportId: item.id });

    // jeton portant l'e-mail admin mais sans identité Google liée (compte anonyme) : refusé
    const spoof = await app.newAuthUser();
    const denied = await call(adminReports, "GET", "/api/admin/reports", { user: { id: spoof.id, anonymous: true, email: ADMIN_EMAIL } });
    expect(denied.status).toBe(403);
  });

  it("décisions : classer (dismiss) conserve la quarantaine en cours ; retirer (remove_member) est une sanction distincte, journalisée", async () => {
    const a = await quarantinedTarget();
    const b = await quarantinedTarget();
    const admin = await adminUser();
    const list = await call<AdminReport[]>(adminReports, "GET", "/api/admin/reports", { user: admin });
    const itemA = list.body.find((r) => r.targetUserId === a.target.id)!;
    const itemB = list.body.find((r) => r.targetUserId === b.target.id)!;

    expect((await call(resolveRoute, "POST", `/api/admin/reports/${itemA.id}/resolve`, { user: admin, params: { id: itemA.id }, body: { action: "dismiss" } })).status).toBe(204);
    expect((await call(resolveRoute, "POST", `/api/admin/reports/${itemB.id}/resolve`, { user: admin, params: { id: itemB.id }, body: { action: "remove_member" } })).status).toBe(204);
    expect(await status({ id: b.target.id })).toBe("removed");
    expect((await call(getSession, "GET", "/api/session", { user: { id: b.target.id } })).status).toBe(403);
    const audit = await call<AdminAuditEntry[]>(adminAudit, "GET", "/api/admin/audit?limit=50", { user: admin });
    const actions = audit.body.filter((e) => e.targetUserId === a.target.id || e.targetUserId === b.target.id).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["report_dismiss", "report_remove_member"]));
  });

  it("l'ambassadeur n'a plus accès aux signalements : 403 sur la liste et sur la décision, même pour sa propre promo", async () => {
    const { promoUsers, target } = await quarantinedTarget();
    const amb = promoUsers[5];
    await setAmbassador(amb);
    expect((await call(adminReports, "GET", "/api/admin/reports", { user: { id: amb.id } })).status).toBe(403);

    const admin = await adminUser();
    const item = (await call<AdminReport[]>(adminReports, "GET", "/api/admin/reports", { user: admin })).body.find((r) => r.targetUserId === target.id)!;
    const refused = await call(resolveRoute, "POST", `/api/admin/reports/${item.id}/resolve`, { user: { id: amb.id }, params: { id: item.id }, body: { action: "dismiss" } });
    expect(refused.status).toBe(403);
    expect((await call<AdminReport[]>(adminReports, "GET", "/api/admin/reports", { user: admin })).body.find((r) => r.id === item.id)?.status).toBe("open");
  });
});

describe("GET /api/admin/audit (admin seulement)", () => {
  it("401 sans session, 403 joueur et ambassadeur, 422 paramètres invalides, pagination par curseur (plus récent d'abord)", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const admin = await adminUser();
    expect((await call(adminAudit, "GET", "/api/admin/audit")).status).toBe(401);
    expect((await call(adminAudit, "GET", "/api/admin/audit", { user: { id: users[0].id } })).status).toBe(403);
    await app.t.rpc("fl_admin_set_ambassador", { p_promo: (await app.t.q<{ promo_id: string }>("select promo_id from memberships where user_id=$1", [users[1].id]))[0].promo_id, p_user: users[1].id });
    expect((await call(adminAudit, "GET", "/api/admin/audit", { user: { id: users[1].id } })).status).toBe(403);
    for (const q of ["limit=0", "limit=500", "limit=abc", "before=x"]) expect((await call(adminAudit, "GET", `/api/admin/audit?${q}`, { user: admin })).status, q).toBe(422);

    // trois actions admin -> trois entrées
    for (let i = 0; i < 3; i++) await app.t.rpc("fl_admin_forbidden_add", { p_words: [`motaudit${i}x`], p_actor: admin.id });
    const page1 = await call<AdminAuditEntry[]>(adminAudit, "GET", "/api/admin/audit?limit=2", { user: admin });
    expect(page1.status).toBe(200);
    expect(page1.body).toHaveLength(2);
    expect(page1.body[0].id).toBeGreaterThan(page1.body[1].id);
    expect(page1.body[0]).toMatchObject({ actorId: admin.id, createdAt: expect.any(String), details: expect.any(Object) });
    const page2 = await call<AdminAuditEntry[]>(adminAudit, "GET", `/api/admin/audit?limit=2&before=${page1.body[1].id}`, { user: admin });
    expect(page2.body.every((e) => e.id < page1.body[1].id)).toBe(true);
  });
});
