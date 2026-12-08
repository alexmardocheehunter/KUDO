import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdminReport, Me } from "@/lib/contracts/types";
import { GET as getMe } from "@/app/api/me/route";
import { GET as getSession } from "@/app/api/session/route";
import { POST as reportRoute } from "@/app/api/reports/route";
import { POST as blockRoute } from "@/app/api/blocks/route";
import { POST as eventRoute } from "@/app/api/events/route";
import { GET as adminReports } from "@/app/api/admin/reports/route";
import { POST as resolveRoute } from "@/app/api/admin/reports/[id]/resolve/route";
import { ADMIN_EMAIL, call, createApp, type TestApp, type TestUser } from "./helpers/app";
import { addQuestions, makeCrowd, type UserFixture } from "./helpers/seed";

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

  it("3 signalements distincts retirent la personne : Me.membershipStatus = removed, plus de session", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const target = users[0];
    const reporters = users.slice(1, 5);
    // un même joueur qui signale deux fois ne compte qu'une fois
    expect((await report({ id: reporters[0].id }, target.id)).status).toBe(204);
    expect((await report({ id: reporters[0].id }, target.id)).status).toBe(204);
    expect((await report({ id: reporters[1].id }, target.id)).status).toBe(204);
    expect((await me({ id: target.id })).body.membershipStatus).toBeUndefined(); // absent = actif
    expect((await report({ id: reporters[2].id }, target.id)).status).toBe(204);

    const after = await me({ id: target.id });
    expect(after.status).toBe(200);
    expect(after.body.membershipStatus).toBe("removed");
    const session = await call<{ error: { code: string } }>(getSession, "GET", "/api/session", { user: { id: target.id } });
    expect(session.status).toBe(403);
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

  it("événements : ceux du client sont acceptés ; invite_click et return_d7 sont réservés au serveur", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const a = { id: users[0].id };
    for (const event of ["install_prompt_shown", "install_accepted", "notif_prompt_shown", "share_clicked", "share_completed"]) {
      expect((await call(eventRoute, "POST", "/api/events", { user: a, body: { event } })).status, event).toBe(204);
    }
    for (const event of ["invite_click", "return_d7", "inconnu"]) {
      expect((await call(eventRoute, "POST", "/api/events", { user: a, body: { event } })).status, event).toBe(422);
    }
    expect((await call(eventRoute, "POST", "/api/events", { body: { event: "join" } })).status).toBe(401);
    const [{ n }] = await app.t.q<{ n: string }>("select count(*)::text n from events where user_id=$1 and event='share_clicked'", [a.id]);
    expect(Number(n)).toBe(1);
  });
});

describe("administration des signalements", () => {
  async function removedTarget(): Promise<{ promoUsers: UserFixture[]; target: UserFixture }> {
    const { users } = await makeCrowd(app.t, 6, 6);
    const target = users[0];
    for (const r of users.slice(1, 4)) await report({ id: r.id }, target.id);
    return { promoUsers: users, target };
  }

  it("un joueur ordinaire n'a aucun accès (403), sans session 401", async () => {
    const { promoUsers } = await removedTarget();
    expect((await call(adminReports, "GET", "/api/admin/reports", { user: { id: promoUsers[5].id } })).status).toBe(403);
    expect((await call(adminReports, "GET", "/api/admin/reports")).status).toBe(401);
  });

  it("l'admin voit la file et peut rétablir la personne retirée ; un e-mail admin sans Google lié n'est pas admin", async () => {
    const { target } = await removedTarget();
    const admin = await adminUser();
    const list = await call<AdminReport[]>(adminReports, "GET", "/api/admin/reports", { user: admin });
    expect(list.status).toBe(200);
    const item = list.body.find((r) => r.targetUserId === target.id)!;
    expect(item).toMatchObject({ kind: "fake_profile", status: "open", reportCount: 3, targetDisplayName: target.name });

    const resolved = await call(resolveRoute, "POST", `/api/admin/reports/${item.id}/resolve`, { user: admin, params: { id: item.id }, body: { action: "restore_member" } });
    expect(resolved.status).toBe(204);
    expect((await me({ id: target.id })).body.membershipStatus).toBeUndefined(); // absent = actif
    const bad = await call(resolveRoute, "POST", `/api/admin/reports/${item.id}/resolve`, { user: admin, params: { id: item.id }, body: { action: "explose" } });
    expect(bad.status).toBe(422);

    // jeton portant l'e-mail admin mais sans identité Google liée (compte anonyme) : refusé
    const spoof = await app.newAuthUser();
    const denied = await call(adminReports, "GET", "/api/admin/reports", { user: { id: spoof.id, anonymous: true, email: ADMIN_EMAIL } });
    expect(denied.status).toBe(403);
  });

  it("l'ambassadeur ne traite que sa promo", async () => {
    const { promoUsers, target } = await removedTarget();
    const amb = promoUsers[5];
    await app.t.rpc("fl_admin_set_ambassador", { p_promo: (await app.t.q<{ promo_id: string }>("select promo_id from memberships where user_id=$1", [amb.id]))[0].promo_id, p_user: amb.id });
    const list = await call<AdminReport[]>(adminReports, "GET", "/api/admin/reports", { user: { id: amb.id } });
    expect(list.status).toBe(200);
    const item = list.body.find((r) => r.targetUserId === target.id);
    expect(item).toBeTruthy();

    const other = (await makeCrowd(app.t, 4, 4)).users[0];
    await app.t.rpc("fl_admin_set_ambassador", { p_promo: (await app.t.q<{ promo_id: string }>("select promo_id from memberships where user_id=$1", [other.id]))[0].promo_id, p_user: other.id });
    const foreign = await call(resolveRoute, "POST", `/api/admin/reports/${item!.id}/resolve`, { user: { id: other.id }, params: { id: item!.id }, body: { action: "dismiss" } });
    expect(foreign.status).toBe(403);
    const foreignList = await call<AdminReport[]>(adminReports, "GET", "/api/admin/reports", { user: { id: other.id } });
    expect(foreignList.body.find((r) => r.targetUserId === target.id)).toBeUndefined();
    const own = await call(resolveRoute, "POST", `/api/admin/reports/${item!.id}/resolve`, { user: { id: amb.id }, params: { id: item!.id }, body: { action: "dismiss" } });
    expect(own.status).toBe(204);
  });
});
