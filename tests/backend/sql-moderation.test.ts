import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";
import { addQuestions, makeCrowd } from "./helpers/seed";

let t: TestDb;
let ADMIN: string;
beforeAll(async () => {
  t = await createTestDb();
  ADMIN = crypto.randomUUID();
  await t.q("insert into auth.users (id, email) values ($1, 'admin@example.test')", [ADMIN]);
  await addQuestions(t, 15, { prefix: "mod" });
});
afterAll(async () => {
  await t.close();
});

const report = (user: string, kind: string, target: string) =>
  t.rpc<{ autoRemoved: boolean; reportCount: number }>("fl_report", { p_user: user, p_kind: kind, p_target: target });
const status = async (userId: string) =>
  (await t.q<{ status: string; removed_reason: string | null }>("select status, removed_reason from memberships where user_id=$1", [userId]))[0];

describe("signalements : retrait automatique à 3 signalements distincts", () => {
  it("2 signalements : rien ; le 3e : retrait automatique en attente de l'ambassadeur", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const target = users[0];
    expect(await report(users[1].id, "not_in_promo", target.id)).toEqual({ autoRemoved: false, reportCount: 1 });
    expect(await report(users[2].id, "fake_profile", target.id)).toEqual({ autoRemoved: false, reportCount: 2 });
    expect((await status(target.id)).status).toBe("active");
    expect(await report(users[3].id, "not_in_promo", target.id)).toEqual({ autoRemoved: true, reportCount: 3 });
    expect(await status(target.id)).toEqual({ status: "removed", removed_reason: "auto_reports" });
  });

  it("le même signaleur ne compte qu'une fois par motif (pas de farming à lui seul)", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const target = users[0];
    const reporter = users[1];
    await report(reporter.id, "not_in_promo", target.id);
    await report(reporter.id, "not_in_promo", target.id);
    const r = await report(reporter.id, "not_in_promo", target.id);
    expect(r.reportCount).toBe(1);
    expect((await status(target.id)).status).toBe("active");
  });

  it("un même signaleur avec deux motifs ne compte qu'une personne distincte", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const target = users[0];
    await report(users[1].id, "not_in_promo", target.id);
    await report(users[1].id, "fake_profile", target.id);
    const r = await report(users[2].id, "not_in_promo", target.id);
    expect(r.reportCount).toBe(2);
    expect((await status(target.id)).status).toBe("active");
  });

  it("un ambassadeur n'est jamais retiré automatiquement", async () => {
    const { promo, users } = await makeCrowd(t, 5, 5);
    const amb = users[0];
    await t.rpc("fl_admin_set_ambassador", { p_promo: promo.id, p_user: amb.id });
    for (const u of users.slice(1, 5)) await report(u.id, "fake_profile", amb.id);
    expect((await status(amb.id)).status).toBe("active");
  });

  it("« réclamer son nom » ne retire personne, même à 3", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const target = users[0];
    for (const u of users.slice(1, 5)) await report(u.id, "claim_name", target.id);
    expect((await status(target.id)).status).toBe("active");
    const open = await t.rpc<Array<{ kind: string; reportCount: number }>>("fl_admin_reports", { p_actor: ADMIN, p_is_admin: true });
    expect(open.find((r) => r.kind === "claim_name" && r.reportCount === 4)).toBeTruthy();
  });

  it("SPEC « usurpation » : « Faux profil » et « Réclamer mon nom » passent en tête de la file, même avec moins de signalements", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const [a, b, c, d] = users;
    // a : 2 signalements « pas de ma promo » ; b : 1 « faux profil » ; c : 1 « réclamer son nom » ; d : 2 « photo inappropriée »
    for (const u of users.slice(4, 6)) await report(u.id, "not_in_promo", a.id);
    await report(users[6].id, "fake_profile", b.id);
    await report(users[7].id, "claim_name", c.id);
    for (const u of users.slice(8, 10)) await report(u.id, "inappropriate_photo", d.id);
    const queue = await t.rpc<Array<{ kind: string; targetUserId: string; reportCount: number }>>("fl_admin_reports", { p_actor: ADMIN, p_is_admin: true });
    const mine = queue.filter((r) => [a.id, b.id, c.id, d.id].includes(r.targetUserId));
    expect(mine.map((r) => r.kind)).toEqual(["fake_profile", "claim_name", "not_in_promo", "inappropriate_photo"]);
    expect(mine.map((r) => r.reportCount)).toEqual([1, 1, 2, 2]);
  });

  it("3 signalements « photo inappropriée » masquent la photo, sans retirer la personne", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const target = users[0];
    await t.q("update profiles set photo_path=$2, photo_status='unchecked', photo_updated_at=now() where id=$1", [target.id, `${target.id}/a.jpg`]);
    for (const u of users.slice(1, 3)) await report(u.id, "inappropriate_photo", target.id);
    expect((await t.q<{ photo_status: string }>("select photo_status from profiles where id=$1", [target.id]))[0].photo_status).toBe("unchecked");
    await report(users[3].id, "inappropriate_photo", target.id);
    expect((await t.q<{ photo_status: string }>("select photo_status from profiles where id=$1", [target.id]))[0].photo_status).toBe("removed");
    expect((await status(target.id)).status).toBe("active");
  });

  it("le seuil est réglable (reports_before_removal)", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    await t.rpc("fl_admin_settings_update", { p_patch: { reportsBeforeRemoval: 2 } });
    try {
      const target = users[0];
      await report(users[1].id, "not_in_promo", target.id);
      const r = await report(users[2].id, "not_in_promo", target.id);
      expect(r.autoRemoved).toBe(true);
    } finally {
      await t.rpc("fl_admin_settings_update", { p_patch: { reportsBeforeRemoval: 3 } });
    }
  });

  it("refus : se signaler soi-même, motif inconnu, personne d'une autre promo", async () => {
    const a = await makeCrowd(t, 4, 4);
    const b = await makeCrowd(t, 4, 4);
    await expect(report(a.users[0].id, "not_in_promo", a.users[0].id)).rejects.toMatchObject({ message: "validation" });
    await expect(report(a.users[0].id, "nope", a.users[1].id)).rejects.toMatchObject({ message: "validation" });
    await expect(report(a.users[0].id, "not_in_promo", b.users[0].id)).rejects.toMatchObject({ message: "not_found" });
  });
});

describe("conséquences d'un retrait et traitement par l'ambassadeur", () => {
  it("un membre retiré disparaît des tirages, ne peut plus jouer, et peut être rétabli", async () => {
    const { promo, users } = await makeCrowd(t, 6, 6);
    const target = users[0];
    for (const u of users.slice(1, 4)) await report(u.id, "not_in_promo", target.id);
    expect((await status(target.id)).status).toBe("removed");
    for (let i = 0; i < 20; i++) {
      const r = await t.rpc<string[]>("fl_draw", { p_voter: users[5].id, p_audience: "all", p_need: 4 });
      expect(r).not.toContain(target.id);
    }
    await expect(t.rpc("fl_session_state", { p_user: target.id })).rejects.toMatchObject({ message: "forbidden" });

    const queue = await t.rpc<Array<{ id: string; targetUserId: string; reportCount: number; status: string }>>("fl_admin_reports", {
      p_actor: ADMIN, p_is_admin: true,
    });
    const item = queue.find((r) => r.targetUserId === target.id)!;
    expect(item.reportCount).toBe(3);

    // un ambassadeur d'une AUTRE promo n'a pas la main
    const other = await makeCrowd(t, 4, 4);
    await t.rpc("fl_admin_set_ambassador", { p_promo: other.promo.id, p_user: other.users[0].id });
    await expect(
      t.rpc("fl_admin_resolve_report", { p_actor: other.users[0].id, p_is_admin: false, p_report: item.id, p_action: "dismiss" }),
    ).rejects.toMatchObject({ message: "forbidden" });
    expect(await t.rpc<Array<{ id: string }>>("fl_admin_reports", { p_actor: other.users[0].id, p_is_admin: false })).toEqual([]);

    // l'ambassadeur de la bonne promo classe sans suite : le retrait automatique est annulé
    await t.rpc("fl_admin_set_ambassador", { p_promo: promo.id, p_user: users[5].id });
    expect((await t.rpc<unknown[]>("fl_admin_reports", { p_actor: users[5].id, p_is_admin: false })).length).toBeGreaterThan(0);
    await t.rpc("fl_admin_resolve_report", { p_actor: users[5].id, p_is_admin: false, p_report: item.id, p_action: "dismiss" });
    expect((await status(target.id)).status).toBe("active");
    expect((await t.rpc<unknown[]>("fl_admin_reports", { p_actor: users[5].id, p_is_admin: false })).length).toBe(0);
    expect(((await t.rpc<unknown[]>("fl_admin_reports", { p_actor: users[5].id, p_is_admin: false, p_status: "dismissed" })) as unknown[]).length).toBe(1);
  });

  it("remove_member retire définitivement ; restore_member rétablit", async () => {
    const { promo, users } = await makeCrowd(t, 5, 5);
    const target = users[0];
    await report(users[1].id, "fake_profile", target.id);
    const { id } = (await t.rpc<Array<{ id: string; targetUserId: string }>>("fl_admin_reports", { p_actor: ADMIN, p_is_admin: true })).find(
      (r) => r.targetUserId === target.id,
    )!;
    await t.rpc("fl_admin_resolve_report", { p_actor: ADMIN, p_is_admin: true, p_report: id, p_action: "remove_member" });
    expect(await status(target.id)).toEqual({ status: "removed", removed_reason: "moderator" });
    const done = await t.rpc<Array<{ targetUserId: string }>>("fl_admin_reports", { p_actor: ADMIN, p_is_admin: true, p_status: "actioned" });
    expect(done.some((r) => r.targetUserId === target.id)).toBe(true);
    await t.rpc("fl_admin_resolve_report", { p_actor: ADMIN, p_is_admin: true, p_report: id, p_action: "restore_member" });
    expect((await status(target.id)).status).toBe("active");
    expect(promo.id).toBeTruthy();
  });
});

describe("blocages", () => {
  it("bloquer retire la personne des tirages dans les deux sens ; refuse soi-même et hors promo", async () => {
    const a = await makeCrowd(t, 5, 5);
    const b = await makeCrowd(t, 4, 4);
    await t.rpc("fl_block", { p_user: a.users[0].id, p_target: a.users[1].id });
    await t.rpc("fl_block", { p_user: a.users[0].id, p_target: a.users[1].id }); // idempotent
    const pool = await t.q<{ user_id: string }>("select user_id from fl_eligible($1, 'all')", [a.users[1].id]);
    expect(pool.map((r) => r.user_id)).not.toContain(a.users[0].id);
    await expect(t.rpc("fl_block", { p_user: a.users[0].id, p_target: a.users[0].id })).rejects.toMatchObject({ message: "validation" });
    await expect(t.rpc("fl_block", { p_user: a.users[0].id, p_target: b.users[0].id })).rejects.toMatchObject({ message: "not_found" });
  });
});
