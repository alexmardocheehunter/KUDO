// Matrice du plan §6, points 1 à 6 et 15 : faux comptes, ancienneté 48 h, un signalement par cible,
// plafond 3/24 h, quarantaine 24 h sans suppression, examen admin journalisé, communauté active à 20.
// Faille F1 (PoC d'origine : 3 faux comptes retiraient 6/6 victimes) : ici le scénario est INVERSÉ.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";
import { addQuestions, hoursAgo, joinUser, makeCrowd, makePromo, type UserFixture } from "./helpers/seed";

let t: TestDb;
let ADMIN: string;
const ADMIN_EMAIL = "admin-quarantine@example.test";
let QID: string;

beforeAll(async () => {
  t = await createTestDb();
  ADMIN = randomUUID();
  await t.q("insert into auth.users (id, email) values ($1, $2)", [ADMIN, ADMIN_EMAIL]);
  await addQuestions(t, 15, { prefix: "qr" });
  [QID] = await addQuestions(t, 1, { prefix: "qrx" });
});
afterAll(async () => {
  await t.close();
});

interface ReportRes {
  quarantined: boolean;
  reportCount: number;
  autoRemoved: boolean;
}
const report = (user: string, kind: string, target: string, now?: string) =>
  t.rpc<ReportRes>("fl_report", { p_user: user, p_kind: kind, p_target: target, p_now: now });
const member = async (userId: string) =>
  (await t.q<{ status: string; quarantined_until: string | null; removed_reason: string | null }>(
    "select status, quarantined_until, removed_reason from memberships where user_id=$1", [userId]))[0];
const audit = (action: string, target?: string) =>
  t.q<{ actor_id: string | null; actor_email: string | null; target_user_id: string | null; details: Record<string, unknown> }>(
    "select actor_id, actor_email, target_user_id, details from admin_audit_log where action=$1 and ($2::uuid is null or target_user_id=$2) order by id",
    [action, target ?? null]);
const errOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};
const setAuthCreatedAt = (id: string, iso: string) => t.q("update auth.users set created_at=$2 where id=$1", [id, iso]);

describe("matrice 1 : trois faux comptes récents ne retirent personne (F1 inversée)", () => {
  it("3 comptes de moins de 48 h signalent 6 victimes : personne n'est mis en quarantaine ni retiré", async () => {
    const { promo, users } = await makeCrowd(t, 5, 5);
    const fakes = [];
    for (let i = 0; i < 3; i++) fakes.push(await joinUser(t, promo.code, { name: `Faux ${i} F.`, ageHours: 1 }));
    const victims = users.slice(0, 6);
    let limited = 0;
    for (const f of fakes) {
      for (const v of victims) {
        const e = await errOf(report(f.id, "fake_profile", v.id));
        if (e === "rate_limited") limited++;
        else expect(e).toBeNull();
      }
    }
    expect(limited).toBe(9); // plafond : 3 signalements par faux compte, les 3 suivants sont refusés
    for (const v of victims) expect((await member(v.id)).status).toBe("active");
    const rows = await t.q<{ n: string; e: string }>(
      "select count(*)::text n, count(*) filter (where eligible)::text e from reports where reporter_id = any($1::uuid[])",
      [`{${fakes.map((f) => f.id).join(",")}}`]);
    expect(rows[0]).toEqual({ n: "9", e: "0" });
    expect((await audit("quarantine_started")).filter((a) => victims.some((v) => v.id === a.target_user_id))).toEqual([]);
  });
});

describe("matrice 2 : signalements de comptes de moins de 48 h ignorés", () => {
  it("3 signaleurs de 47 h : comptés 0, aucune quarantaine ; la réponse ne compte que les éligibles", async () => {
    const { promo, users } = await makeCrowd(t, 5, 5);
    const target = users[0];
    for (const age of [47, 47.9, 2]) {
      const y = await joinUser(t, promo.code, { ageHours: age });
      expect(await report(y.id, "not_in_promo", target.id)).toEqual({ quarantined: false, reportCount: 0, autoRemoved: false });
    }
    expect((await member(target.id)).status).toBe("active");
    // les signalements sont enregistrés (trace admin) mais marqués non éligibles
    const rows = await t.q<{ n: string }>("select count(*)::text n from reports where target_user_id=$1 and not eligible", [target.id]);
    expect(Number(rows[0].n)).toBe(3);
  });

  it("limite exacte : 48 h - 1 s = non éligible ; 48 h pile = éligible (horloge du signalement)", async () => {
    const { promo, users } = await makeCrowd(t, 5, 5);
    const t0 = new Date(Date.now() - 10 * 3_600_000);
    const a = await joinUser(t, promo.code, {});
    const b = await joinUser(t, promo.code, {});
    await setAuthCreatedAt(a.id, t0.toISOString());
    await setAuthCreatedAt(b.id, t0.toISOString());
    const just = new Date(t0.getTime() + 48 * 3_600_000);
    await report(a.id, "not_in_promo", users[0].id, new Date(just.getTime() - 1000).toISOString());
    await report(b.id, "not_in_promo", users[1].id, just.toISOString());
    const [ra] = await t.q<{ eligible: boolean }>("select eligible from reports where reporter_id=$1", [a.id]);
    const [rb] = await t.q<{ eligible: boolean }>("select eligible from reports where reporter_id=$1", [b.id]);
    expect([ra.eligible, rb.eligible]).toEqual([false, true]);
  });

  it("l'ancienneté vient de auth.users, jamais du profil ni du client : un profil « ancien » sur un compte auth récent reste non éligible", async () => {
    const { promo, users } = await makeCrowd(t, 5, 5);
    const sneaky = await joinUser(t, promo.code, { ageHours: 1 });
    await t.q("update profiles set created_at=$2, last_seen_at=$2 where id=$1", [sneaky.id, hoursAgo(500)]);
    await t.q("update memberships set joined_at=$2 where user_id=$1", [sneaky.id, hoursAgo(500)]);
    await report(sneaky.id, "fake_profile", users[0].id);
    const [r] = await t.q<{ eligible: boolean }>("select eligible from reports where reporter_id=$1", [sneaky.id]);
    expect(r.eligible).toBe(false);
    // la fonction n'accepte aucun paramètre d'éligibilité ni d'ancienneté fourni par l'appelant
    const args = await t.q<{ args: string }>(
      "select pg_get_function_arguments(p.oid) args from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='fl_report'");
    expect(args.map((a) => a.args)).toEqual(["p_user uuid, p_kind text, p_target uuid, p_now timestamp with time zone DEFAULT now()"]);
  });
});

describe("matrice 3 : une cible = un signalement par compte", () => {
  it("le même signaleur ne crée qu'une ligne, quel que soit le motif ; seul, il ne peut pas atteindre 3", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const target = users[0];
    const reporter = users[1];
    expect((await report(reporter.id, "not_in_promo", target.id)).reportCount).toBe(1);
    expect((await report(reporter.id, "fake_profile", target.id)).reportCount).toBe(1);
    expect(await errOf(report(reporter.id, "claim_name", target.id))).toBeNull(); // ignoré, sans erreur
    expect((await report(reporter.id, "not_in_promo", target.id)).reportCount).toBe(1);
    const rows = await t.q<{ n: string }>("select count(*)::text n from reports where reporter_id=$1 and target_user_id=$2", [reporter.id, target.id]);
    expect(Number(rows[0].n)).toBe(1);
    expect((await member(target.id)).status).toBe("active");
  });

  it("une contrainte d'unicité base de données l'impose aussi (insertion directe refusée)", async () => {
    const { promo, users } = await makeCrowd(t, 5, 5);
    await report(users[1].id, "not_in_promo", users[0].id);
    await expect(
      t.q("insert into reports (reporter_id, target_user_id, promo_id, kind, eligible) values ($1,$2,$3,'fake_profile',true)",
        [users[1].id, users[0].id, promo.id]),
    ).rejects.toThrow(/duplicate|unique|violates/i);
  });
});

describe("matrice 4 : plafond de 3 signalements par 24 h", () => {
  it("le 4e nouveau signalement est refusé (rate_limited) ; relire un dossier déjà signalé n'est pas compté ; fenêtre glissante de 24 h", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const me = users[0];
    const t0 = new Date();
    const at = (min: number) => new Date(t0.getTime() + min * 60_000).toISOString();
    for (const i of [1, 2, 3]) await report(me.id, "not_in_promo", users[i].id, at(0));
    expect(await errOf(report(me.id, "not_in_promo", users[4].id, at(10)))).toBe("rate_limited");
    // déjà signalé : idempotent, sans erreur, même au plafond
    expect(await errOf(report(me.id, "fake_profile", users[1].id, at(10)))).toBeNull();
    expect(await errOf(report(me.id, "not_in_promo", users[4].id, at(23 * 60 + 59)))).toBe("rate_limited");
    const n = await t.q<{ n: string }>("select count(*)::text n from reports where reporter_id=$1", [me.id]);
    expect(Number(n[0].n)).toBe(3);
    // 24 h plus tard : de nouveau possible
    expect(await errOf(report(me.id, "not_in_promo", users[4].id, at(24 * 60)))).toBeNull();
  });
});

describe("matrice 5 : 3 signalements éligibles = quarantaine 24 h, sans suppression", () => {
  it("quarantaine : données conservées, Kudos lisibles, session fermée, exclu des tirages et du compte de la promo ; levée automatique à 24 h", async () => {
    const { promo, users } = await makeCrowd(t, 6, 6);
    const target = users[0];
    const other = users[5];
    // données du joueur ciblé : un vote émis et un Kudo reçu (déjà livré)
    await t.q("insert into votes (voter_id, candidate_id, question_id, promo_id, ranked, created_at) values ($1,$2,$3,$4,true, now())",
      [target.id, other.id, QID, promo.id]);
    const [v] = await t.q<{ id: string }>(
      "insert into votes (voter_id, candidate_id, question_id, promo_id, ranked, created_at) values ($1,$2,$3,$4,true, now()) returning id",
      [other.id, target.id, QID, promo.id]);
    await t.q("insert into flames (recipient_id, question_id, vote_id, kind, deliver_at) values ($1,$2,$3,'vote', now() - interval '1 hour')",
      [target.id, QID, v.id]);
    const poolBefore = Number((await t.q<{ n: number }>("select public.fl_pool_count($1) n", [promo.id]))[0].n);

    const t0 = new Date();
    await report(users[1].id, "not_in_promo", target.id);
    await report(users[2].id, "fake_profile", target.id);
    const third = await report(users[3].id, "not_in_promo", target.id);
    expect(third).toEqual({ quarantined: true, reportCount: 3, autoRemoved: false });

    // état : en quarantaine pour 24 h, rien n'est supprimé
    const m = await member(target.id);
    expect(m.status).toBe("quarantined");
    expect(m.removed_reason).toBeNull();
    const dur = new Date(m.quarantined_until!).getTime() - t0.getTime();
    expect(dur).toBeGreaterThan(23.9 * 3_600_000);
    expect(dur).toBeLessThan(24.1 * 3_600_000);
    const kept = await t.q<{ v: string; f: string; p: string }>(
      "select (select count(*) from votes where voter_id=$1 or candidate_id=$1)::text v, (select count(*) from flames where recipient_id=$1)::text f, (select count(*) from profiles where id=$1)::text p",
      [target.id]);
    expect(Number(kept[0].v)).toBe(2);
    expect(Number(kept[0].f)).toBeGreaterThanOrEqual(1);
    expect(kept[0].p).toBe("1");

    // fl_get_me expose l'état ; les Kudos restent lisibles
    const me = await t.rpc<{ membershipStatus: string; quarantinedUntil: string }>("fl_get_me", { p_user: target.id });
    expect(me.membershipStatus).toBe("quarantined");
    expect(new Date(me.quarantinedUntil).getTime()).toBe(new Date(m.quarantined_until!).getTime());
    const flames = await t.rpc<{ items: Array<{ id: string }> }>("fl_get_flames", { p_user: target.id });
    expect(flames.items.length).toBeGreaterThanOrEqual(1);

    // il ne peut plus jouer
    expect(await errOf(t.rpc("fl_session_state", { p_user: target.id }))).toBe("forbidden");
    expect(await errOf(t.rpc("fl_session_answer", {
      p_user: target.id, p_session: randomUUID(), p_question: QID, p_action: "skip" }))).toBe("forbidden");
    // et il n'apparaît plus dans les tirages des autres ni dans le compte de la promo
    for (let i = 0; i < 25; i++) {
      const drawn = await t.rpc<string[]>("fl_draw", { p_voter: users[6].id, p_audience: "all", p_need: 4, p_forbid: "{}", p_soft: "{}" });
      expect(drawn).not.toContain(target.id);
    }
    expect(Number((await t.q<{ n: number }>("select public.fl_pool_count($1) n", [promo.id]))[0].n)).toBe(poolBefore - 1);

    // RLS : les camarades ne le voient plus ; lui voit toujours son propre profil
    const seenByMate = await t.asUser(users[6].id, () => t.q<{ id: string }>("select id from public.profiles where id=$1", [target.id]));
    expect(seenByMate).toEqual([]);
    const seenBySelf = await t.asUser(target.id, () => t.q<{ id: string }>("select id from public.profiles where id=$1", [target.id]));
    expect(seenBySelf).toHaveLength(1);

    // journal : début de quarantaine tracé (acteur système, sans identité de signaleur)
    const started = await audit("quarantine_started", target.id);
    expect(started).toHaveLength(1);
    expect(started[0].actor_id).toBeNull();
    expect(JSON.stringify(started[0].details)).not.toContain(users[1].id);

    // 23 h 59 : toujours en quarantaine ; 24 h + 1 min : levée paresseuse à la lecture, tracée une seule fois
    const before = new Date(new Date(m.quarantined_until!).getTime() - 60_000).toISOString();
    expect((await t.rpc<{ membershipStatus: string }>("fl_get_me", { p_user: target.id, p_now: before })).membershipStatus).toBe("quarantined");
    const after = new Date(new Date(m.quarantined_until!).getTime() + 60_000).toISOString();
    const lifted = await t.rpc<{ membershipStatus: string; quarantinedUntil: string | null }>("fl_get_me", { p_user: target.id, p_now: after });
    expect(lifted).toMatchObject({ membershipStatus: "active", quarantinedUntil: null });
    await t.rpc("fl_get_me", { p_user: target.id, p_now: after });
    expect(await audit("quarantine_expired", target.id)).toHaveLength(1);
    expect((await t.asUser(users[6].id, () => t.q<{ id: string }>("select id from public.profiles where id=$1", [target.id])))).toHaveLength(1);
    expect(Number((await t.q<{ n: number }>("select public.fl_pool_count($1) n", [promo.id]))[0].n)).toBe(poolBefore);
    // le dossier reste ouvert pour l'admin après la levée automatique
    const open = await t.rpc<Array<{ targetUserId: string }>>("fl_admin_reports", { p_actor: ADMIN, p_is_admin: true });
    expect(open.some((r) => r.targetUserId === target.id)).toBe(true);
  });

  it("deux signalements éligibles + un non éligible : pas de quarantaine ; le 3e éligible la déclenche", async () => {
    const { promo, users } = await makeCrowd(t, 6, 6);
    const target = users[0];
    const young = await joinUser(t, promo.code, { ageHours: 5 });
    await report(users[1].id, "not_in_promo", target.id);
    await report(users[2].id, "not_in_promo", target.id);
    expect((await report(young.id, "fake_profile", target.id)).quarantined).toBe(false);
    expect((await member(target.id)).status).toBe("active");
    expect((await report(users[3].id, "not_in_promo", target.id)).quarantined).toBe(true);
  });

  it("les motifs « réclamer mon prénom » et « photo » ne mettent jamais en quarantaine", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const target = users[0];
    for (const i of [1, 2, 3]) {
      expect((await report(users[i].id, "claim_name", target.id)).quarantined).toBe(false);
    }
    expect((await member(target.id)).status).toBe("active");
  });
});

describe("matrice 6 : l'admin examine, lève ou sanctionne, tout est journalisé", () => {
  async function quarantined() {
    const { promo, users } = await makeCrowd(t, 6, 6);
    const target = users[0];
    for (const i of [1, 2, 3]) await report(users[i].id, "not_in_promo", target.id);
    const list = await t.rpc<Array<{ id: string; targetUserId: string; eligibleReporters: number; reportCount: number; memberStatus: string }>>(
      "fl_admin_reports", { p_actor: ADMIN, p_is_admin: true });
    const item = list.find((r) => r.targetUserId === target.id)!;
    return { promo, users, target, item };
  }

  it("le dossier montre le nombre de signaleurs éligibles et le statut du membre, sans identité de signaleur", async () => {
    const { item, users } = await quarantined();
    expect(item).toMatchObject({ reportCount: 3, eligibleReporters: 3, memberStatus: "quarantined" });
    const json = JSON.stringify(item);
    for (const u of users.slice(1, 4)) expect(json).not.toContain(u.id);
  });

  it("réservé à l'admin : joueur, ambassadeur et appel sans vérification admin reçoivent forbidden", async () => {
    const { promo, users, item } = await quarantined();
    await t.rpc("fl_admin_set_ambassador", { p_promo: promo.id, p_user: users[4].id, p_actor: ADMIN });
    for (const actor of [users[5].id, users[4].id]) {
      expect(await errOf(t.rpc("fl_admin_reports", { p_actor: actor, p_is_admin: false }))).toBe("forbidden");
      expect(await errOf(t.rpc("fl_admin_resolve_report", { p_actor: actor, p_is_admin: false, p_report: item.id, p_action: "dismiss" }))).toBe("forbidden");
    }
    expect(await errOf(t.rpc("fl_admin_resolve_report", { p_actor: ADMIN, p_is_admin: null, p_report: item.id, p_action: "dismiss" }))).toBe("forbidden");
    expect((await member(users[0].id)).status).toBe("quarantined"); // rien n'a bougé
  });

  it("classer sans suite lève la quarantaine, clôt le dossier et écrit le journal (acteur + e-mail admin)", async () => {
    const { target, item } = await quarantined();
    await t.rpc("fl_admin_resolve_report", { p_actor: ADMIN, p_is_admin: true, p_report: item.id, p_action: "dismiss" });
    expect((await member(target.id)).status).toBe("active");
    const open = await t.rpc<Array<{ targetUserId: string }>>("fl_admin_reports", { p_actor: ADMIN, p_is_admin: true });
    expect(open.some((r) => r.targetUserId === target.id)).toBe(false);
    const a = await audit("report_dismiss", target.id);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ actor_id: ADMIN, actor_email: ADMIN_EMAIL });
  });

  it("retirer puis rétablir : réversible, jamais de suppression, deux lignes de journal", async () => {
    const { target, item } = await quarantined();
    await t.rpc("fl_admin_resolve_report", { p_actor: ADMIN, p_is_admin: true, p_report: item.id, p_action: "remove_member" });
    expect(await member(target.id)).toMatchObject({ status: "removed", removed_reason: "moderator", quarantined_until: null });
    expect((await t.q("select 1 from profiles where id=$1", [target.id])).length).toBe(1);
    const dossier = await t.rpc<Array<{ id: string; targetUserId: string }>>("fl_admin_reports", { p_actor: ADMIN, p_is_admin: true, p_status: "actioned" });
    const again = dossier.find((r) => r.targetUserId === target.id)!;
    await t.rpc("fl_admin_resolve_report", { p_actor: ADMIN, p_is_admin: true, p_report: again.id, p_action: "restore_member" });
    expect((await member(target.id)).status).toBe("active");
    expect((await audit("report_remove_member", target.id))[0]).toMatchObject({ actor_id: ADMIN, actor_email: ADMIN_EMAIL });
    expect((await audit("report_restore_member", target.id))[0]).toMatchObject({ actor_id: ADMIN, actor_email: ADMIN_EMAIL });
  });
});

describe("décisions admin : actions autorisées et quarantaine non renouvelable par un rejeu", () => {
  it("remove_photo n'existe plus (photos désactivées) : validation, aucun effet ni journal", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const target = users[0];
    for (const i of [1, 2, 3]) await report(users[i].id, "not_in_promo", target.id);
    const [item] = (await t.rpc<Array<{ id: string; targetUserId: string }>>("fl_admin_reports", { p_actor: ADMIN, p_is_admin: true }))
      .filter((r) => r.targetUserId === target.id);
    expect(await errOf(t.rpc("fl_admin_resolve_report", { p_actor: ADMIN, p_is_admin: true, p_report: item.id, p_action: "remove_photo" }))).toBe("validation");
    expect(await errOf(t.rpc("fl_admin_resolve_report", { p_actor: ADMIN, p_is_admin: true, p_report: item.id, p_action: "n_importe_quoi" }))).toBe("validation");
    expect((await member(target.id)).status).toBe("quarantined");
    expect(await audit("report_remove_photo", target.id)).toEqual([]);
    const still = await t.rpc<Array<{ targetUserId: string }>>("fl_admin_reports", { p_actor: ADMIN, p_is_admin: true });
    expect(still.some((r) => r.targetUserId === target.id)).toBe(true);
  });

  it("après l'échéance, rejouer un signalement déjà fait ne relance pas la quarantaine ; un NOUVEAU signaleur éligible la relance", async () => {
    const { users } = await makeCrowd(t, 7, 6);
    const target = users[0];
    for (const i of [1, 2, 3]) await report(users[i].id, "not_in_promo", target.id);
    const [{ until }] = await t.q<{ until: string }>("select quarantined_until until from memberships where user_id=$1", [target.id]);
    const after = new Date(new Date(until).getTime() + 3_600_000).toISOString();
    expect((await t.rpc<{ membershipStatus: string }>("fl_get_me", { p_user: target.id, p_now: after })).membershipStatus).toBe("active");
    // un des trois signaleurs d'origine rejoue son signalement : idempotent, la cible reste active
    expect((await report(users[1].id, "not_in_promo", target.id, after)).quarantined).toBe(false);
    expect((await member(target.id)).status).toBe("active");
    // un quatrième compte éligible signale : nouvelle preuve, nouvelle quarantaine de 24 h
    expect((await report(users[4].id, "not_in_promo", target.id, after)).quarantined).toBe(true);
    expect((await member(target.id)).status).toBe("quarantined");
  });
});

describe("journal d'audit : ajout seul, aucun accès client", () => {
  it("UPDATE, DELETE et TRUNCATE sont refusés, même pour un superutilisateur", async () => {
    await t.rpc("fl_audit", { p_actor: ADMIN, p_action: "test_probe", p_details: { a: 1 } });
    await expect(t.q("update admin_audit_log set action='x'")).rejects.toThrow(/append-only|ajout seul/i);
    await expect(t.q("delete from admin_audit_log")).rejects.toThrow(/append-only|ajout seul/i);
    await expect(t.q("truncate admin_audit_log")).rejects.toThrow(/append-only|ajout seul/i);
  });

  it("anon et authenticated : aucun droit ; service_role : lecture seule, pas d'écriture directe", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    await expect(t.asAnon(() => t.q("select * from public.admin_audit_log"))).rejects.toThrow(/permission denied/);
    await expect(t.asUser(users[0].id, () => t.q("select * from public.admin_audit_log"))).rejects.toThrow(/permission denied/);
    await expect(t.asUser(users[0].id, () => t.q("insert into public.admin_audit_log (action) values ('forge')"))).rejects.toThrow(/permission denied/);
    await expect(t.asUser(users[0].id, () => t.q("select public.fl_admin_audit_list()"))).rejects.toThrow(/permission denied/);
    await expect(t.asUser(users[0].id, () => t.q("select public.fl_audit(null, 'forge')"))).rejects.toThrow(/permission denied/);
    await t.pg.exec("set role service_role");
    try {
      await expect(t.q("insert into public.admin_audit_log (action) values ('forge')")).rejects.toThrow(/permission denied/);
      await expect(t.q("update public.admin_audit_log set action='x'")).rejects.toThrow(/permission denied/);
      await expect(t.q("delete from public.admin_audit_log")).rejects.toThrow(/permission denied/);
    } finally {
      await t.pg.exec("reset role");
    }
  });

  it("fl_admin_audit_list : du plus récent au plus ancien, pagination par id sans doublon, limite bornée", async () => {
    for (let i = 0; i < 7; i++) await t.rpc("fl_audit", { p_actor: ADMIN, p_action: "page_probe", p_details: { i } });
    type Entry = { id: number; action: string; actorEmail: string | null; createdAt: string };
    const p1 = await t.rpc<Entry[]>("fl_admin_audit_list", { p_limit: 3 });
    expect(p1).toHaveLength(3);
    const p2 = await t.rpc<Entry[]>("fl_admin_audit_list", { p_limit: 3, p_before: p1[2].id });
    expect(p2).toHaveLength(3);
    const ids = [...p1, ...p2].map((e) => Number(e.id));
    expect(new Set(ids).size).toBe(6);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    expect(p1[0]).toMatchObject({ action: "page_probe", actorEmail: ADMIN_EMAIL });
    expect((await t.rpc<Entry[]>("fl_admin_audit_list", { p_limit: 100000 })).length).toBeLessThanOrEqual(200);
    expect((await t.rpc<Entry[]>("fl_admin_audit_list", { p_limit: 0 })).length).toBe(1);
  });
});

describe("journal d'audit : chaque fonction d'administration qui modifie l'état écrit une ligne", () => {
  it("une seule version de chaque fl_admin_* (aucun ancien appel sans acteur ne subsiste)", async () => {
    const rows = await t.q<{ proname: string; n: string }>(
      `select p.proname, count(*)::text n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
       where s.nspname='public' and (p.proname like 'fl\\_admin\\_%' or p.proname='fl_promo_set_scope') group by 1 having count(*) > 1`);
    expect(rows).toEqual([]);
  });

  it("question, promo, ambassadeur, lien, réglages, mots interdits, photo, périmètre : acteur et e-mail tracés", async () => {
    const { promo, users } = await makeCrowd(t, 5, 5);
    const word = `auditmot${Math.floor(Math.random() * 1e6)}`;
    let q: Array<{ id: string }> = [];
    let fresh = "";
    const cases: Array<[string, () => Promise<unknown>]> = [
      ["question_create", async () => {
        q = await t.rpc<Array<{ id: string }>>("fl_admin_questions_create", { p_items: [{ text: "Question audit ?", theme: "humour", active: false }], p_actor: ADMIN });
      }],
      ["question_update", () => t.rpc("fl_admin_question_update", { p_id: q[0].id, p_patch: { active: true }, p_actor: ADMIN })],
      ["question_delete", () => t.rpc("fl_admin_question_delete", { p_id: q[0].id, p_actor: ADMIN })],
      ["promo_create", async () => {
        fresh = (await t.rpc<{ id: string }>("fl_admin_promo_create", {
          p_data: { etablissement: "Audit U", filiere: "Droit", niveau: "L1", annee: "2026-2027" }, p_actor: ADMIN })).id;
      }],
      ["promo_update", () => t.rpc("fl_admin_promo_update", { p_id: promo.id, p_patch: { openThreshold: 30 }, p_actor: ADMIN })],
      ["promo_set_scope", () => t.rpc("fl_promo_set_scope", { p_actor: ADMIN, p_is_admin: true, p_promo: promo.id, p_scope: "filiere" })],
      ["ambassador_set", () => t.rpc("fl_admin_set_ambassador", { p_promo: promo.id, p_user: users[1].id, p_actor: ADMIN })],
      ["ambassador_remove", () => t.rpc("fl_admin_remove_ambassador", { p_promo: promo.id, p_user: users[1].id, p_actor: ADMIN })],
      ["invite_link_create", async () => {
        // la création d'une promo génère déjà son lien : on le révoque pour tester la (re)création
        await t.q("update invites set revoked_at = now() where promo_id=$1 and owner_user_id is null", [fresh]);
        await t.rpc("fl_admin_invite_link", { p_actor: ADMIN, p_is_admin: true, p_promo: fresh });
      }],
      ["invite_link_rotate", () => t.rpc("fl_admin_invite_link", { p_actor: ADMIN, p_is_admin: true, p_promo: fresh, p_rotate: true })],
      ["settings_update", () => t.rpc("fl_admin_settings_update", { p_patch: { pauseMinutes: 60 }, p_actor: ADMIN })],
      ["forbidden_add", () => t.rpc("fl_admin_forbidden_add", { p_words: [word], p_actor: ADMIN })],
    ];
    for (const [action, run] of cases) {
      const before = Number((await t.q<{ n: string }>("select count(*)::text n from admin_audit_log where action=$1", [action]))[0].n);
      await run();
      const rows = await t.q<{ actor_id: string; actor_email: string }>(
        "select actor_id, actor_email from admin_audit_log where action=$1 order by id desc", [action]);
      expect(rows.length, action).toBe(before + 1);
      expect(rows[0], action).toEqual({ actor_id: ADMIN, actor_email: ADMIN_EMAIL });
    }
  });

  it("photo : validation et rejet sont journalisés ; un non-admin est refusé et ne laisse aucune trace", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const u = users[0];
    await t.q("update profiles set photo_path=$2, photo_status='unchecked', photo_updated_at=now() where id=$1", [u.id, `p/${u.id}.jpg`]);
    expect(await errOf(t.rpc("fl_admin_photo_review", { p_actor: users[1].id, p_is_admin: false, p_user: u.id, p_action: "approve" }))).toBe("forbidden");
    expect(await audit("photo_approve", u.id)).toEqual([]);
    await t.rpc("fl_admin_photo_review", { p_actor: ADMIN, p_is_admin: true, p_user: u.id, p_action: "approve" });
    await t.rpc("fl_admin_photo_review", { p_actor: ADMIN, p_is_admin: true, p_user: u.id, p_action: "reject" });
    expect((await audit("photo_approve", u.id))[0]).toMatchObject({ actor_id: ADMIN, actor_email: ADMIN_EMAIL });
    expect((await audit("photo_reject", u.id))[0]).toMatchObject({ actor_id: ADMIN, actor_email: ADMIN_EMAIL });
  });
});

describe("matrice 15 : une communauté devient active à 20 membres éligibles (quarantaine exclue), de façon collante", () => {
  it("19 actifs = fermée ; un membre en quarantaine ne compte pas ; le 20e actif l'ouvre ; elle reste ouverte ensuite", async () => {
    const promo = await makePromo(t, { openThreshold: null }); // seuil global (20)
    const users: UserFixture[] = [];
    for (let i = 0; i < 19; i++) users.push(await joinUser(t, promo.code, { gender: i % 2 ? "girl" : "boy" })); // 19 membres actifs
    const pub = () => t.rpc<{ isOpen: boolean; memberCount: number; missing: number; openThreshold: number }>(
      "fl_promo_for_member", { p_user: users[5].id, p_promo: promo.id });
    expect(await pub()).toMatchObject({ isOpen: false, memberCount: 19, openThreshold: 20, missing: 1 });
    // un membre mis en quarantaine ne compte plus
    for (const i of [1, 2, 3]) await report(users[i].id, "fake_profile", users[0].id);
    expect((await member(users[0].id)).status).toBe("quarantined");
    expect(await pub()).toMatchObject({ isOpen: false, memberCount: 18, missing: 2 });
    // 20 lignes d'appartenance dont 1 en quarantaine = 19 éligibles : toujours fermée
    await joinUser(t, promo.code, { name: "Dix-neuvième Q.", gender: "girl" });
    expect(await pub()).toMatchObject({ isOpen: false, memberCount: 19, missing: 1 });
    expect((await t.q<{ n: string }>("select count(*)::text n from memberships where promo_id=$1", [promo.id]))[0].n).toBe("20");
    // le 20e membre éligible : la communauté s'ouvre
    await joinUser(t, promo.code, { name: "Vingtième R.", gender: "boy" });
    expect(await pub()).toMatchObject({ isOpen: true, memberCount: 20, missing: 0 });
    // collante : une quarantaine ultérieure ne la referme pas
    for (const i of [6, 7, 8]) await report(users[i].id, "fake_profile", users[4].id);
    expect((await member(users[4].id)).status).toBe("quarantined");
    expect(await pub()).toMatchObject({ isOpen: true, memberCount: 19 });
    const [row] = await t.q<{ opened_at: string | null }>("select opened_at from promos where id=$1", [promo.id]);
    expect(row.opened_at).not.toBeNull();
  });
});
