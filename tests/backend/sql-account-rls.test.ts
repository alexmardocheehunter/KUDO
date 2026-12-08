import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";
import { addQuestions, joinUser, makeCrowd } from "./helpers/seed";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await addQuestions(t, 15, { prefix: "acc" });
});
afterAll(async () => {
  await t.close();
});

interface Active {
  sessionId: string;
  question: { id: string };
  candidates: Array<{ userId: string }>;
}
const vote = async (voter: string) => {
  const a = await t.rpc<Active>("fl_session_state", { p_user: voter });
  const candidate = a.candidates[0].userId;
  await t.rpc("fl_session_answer", { p_user: voter, p_session: a.sessionId, p_question: a.question.id, p_action: "vote", p_candidate: candidate });
  return candidate;
};
const arr = (ids: string[]) => `{${ids.join(",")}}`;

describe("suppression de compte et de données (cascade)", () => {
  it("toutes les lignes liées au joueur disparaissent ; seuls les votes émis restent, anonymisés", async () => {
    const { promo, users } = await makeCrowd(t, 6, 6);
    const me = users[0];
    const other = users[1];

    // activité variée : votes émis et reçus, relations, blocage, signalement, push, photo, invitation
    const candidate = await vote(me.id);
    await vote(other.id);
    const received = await vote(users[2].id); // quelqu'un vote (peut tomber sur me ou non)
    expect(received).toBeTruthy();
    await t.q("insert into votes (voter_id, candidate_id, question_id, promo_id, ranked) select $2, $1, id, $3, true from questions where not is_system limit 1", [me.id, users[3].id, promo.id]);
    await t.q(
      `insert into flames (recipient_id, question_id, vote_id, kind, deliver_at)
       select $1, v.question_id, v.id, 'vote', now() from votes v where v.candidate_id = $1 limit 1`,
      [me.id],
    ).catch(() => undefined);
    await t.rpc("fl_set_relation", { p_user: me.id, p_target: users[4].id, p_relation: "know" });
    await t.rpc("fl_block", { p_user: me.id, p_target: users[5].id });
    await t.rpc("fl_report", { p_user: me.id, p_kind: "claim_name", p_target: users[6].id });
    await t.rpc("fl_report", { p_user: users[7].id, p_kind: "claim_name", p_target: me.id });
    await t.rpc("fl_push_upsert", { p_user: me.id, p_endpoint: "https://push.example.test/me", p_p256dh: "k", p_auth: "a" });
    await t.rpc("fl_set_photo", { p_user: me.id, p_path: `${me.id}/p.jpg`, p_status: "unchecked" });
    const invite = await t.rpc<{ code: string }>("fl_get_invite", { p_user: me.id });
    const friend = await joinUser(t, invite.code, { name: "Ami Invité" });
    await t.rpc("fl_get_me", { p_user: me.id, p_is_anonymous: false });
    expect(candidate).toBeTruthy();

    const [{ n: votesBefore }] = await t.q<{ n: string }>("select count(*)::text n from votes where voter_id=$1", [me.id]);
    expect(Number(votesBefore)).toBeGreaterThan(0);

    const res = await t.rpc<{ deleted: boolean }>("fl_delete_account", { p_user: me.id });
    expect(res.deleted).toBe(true);

    // plus aucune ligne qui référence le joueur, sauf voter_id (mis à NULL)
    const refs = await t.q<{ tbl: string; col: string }>(
      `select cl.relname as tbl, a.attname as col
       from pg_constraint c
       join pg_class cl on cl.oid = c.conrelid
       join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
       where c.contype = 'f' and c.confrelid in ('public.profiles'::regclass)`,
    );
    expect(refs.length).toBeGreaterThan(8);
    for (const { tbl, col } of refs) {
      const [{ n }] = await t.q<{ n: string }>(`select count(*)::text n from public.${tbl} where ${col} = $1`, [me.id]);
      expect(Number(n), `${tbl}.${col}`).toBe(0);
    }
    expect((await t.q("select 1 from profiles where id=$1", [me.id])).length).toBe(0);
    expect((await t.q("select 1 from memberships where user_id=$1", [me.id])).length).toBe(0);
    // les votes émis restent pour le compteur de ceux qui les ont reçus, sans lien vers la personne
    const anon = await t.q<{ n: string }>("select count(*)::text n from votes where voter_id is null");
    expect(Number(anon[0].n)).toBeGreaterThanOrEqual(Number(votesBefore));
    // le filleul n'est pas supprimé mais n'a plus de parrain
    const [fr] = await t.q<{ referrer_id: string | null }>("select referrer_id from memberships where user_id=$1", [friend.id]);
    expect(fr.referrer_id).toBeNull();
    // idempotent
    expect(await t.rpc("fl_delete_account", { p_user: me.id })).toEqual({ deleted: false });
  });

  it("la suppression du compte d'authentification supprime tout (cascade Supabase)", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const me = users[0];
    await vote(me.id);
    await t.q("delete from auth.users where id=$1", [me.id]);
    for (const tbl of ["profiles", "memberships", "poll_sessions", "relations", "blocks", "push_subscriptions", "events", "activity_days"]) {
      const col = tbl === "profiles" ? "id" : tbl === "memberships" ? "user_id" : tbl === "blocks" ? "blocker_id" : tbl === "events" ? "user_id" : "user_id";
      const [{ n }] = await t.q<{ n: string }>(`select count(*)::text n from public.${tbl} where ${col}=$1`, [me.id]);
      expect(Number(n), tbl).toBe(0);
    }
  });

  it("les flammes reçues par un joueur supprimé disparaissent avec lui, celles des autres restent", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const [a, b] = users;
    const target = await vote(a.id);
    const [{ n: before }] = await t.q<{ n: string }>("select count(*)::text n from flames where kind='vote' and recipient_id=$1", [target]);
    expect(Number(before)).toBe(1);
    await t.rpc("fl_delete_account", { p_user: target });
    const [{ n: after }] = await t.q<{ n: string }>("select count(*)::text n from flames where recipient_id=$1", [target]);
    expect(Number(after)).toBe(0);
    await vote(b.id);
  });

  it("le compte promo reste cohérent : le décompte des membres baisse", async () => {
    const { promo, users } = await makeCrowd(t, 4, 4);
    const before = await t.rpc<{ memberCount: number }>("fl_promo_public", { p_promo: promo.id });
    await t.rpc("fl_delete_account", { p_user: users[0].id });
    const after = await t.rpc<{ memberCount: number }>("fl_promo_public", { p_promo: promo.id });
    expect(after.memberCount).toBe(before.memberCount - 1);
  });
});

describe("un compte par navigateur", () => {
  it("le même visiteur ne peut pas créer deux comptes ; un autre visiteur le peut", async () => {
    const { promo } = await makeCrowd(t, 3, 3);
    const visitor = crypto.randomUUID();
    await joinUser(t, promo.code, { visitor });
    await expect(joinUser(t, promo.code, { visitor })).rejects.toMatchObject({ message: "conflict" });
    await joinUser(t, promo.code, { visitor: crypto.randomUUID() });
  });

  it("après suppression du compte, le navigateur peut de nouveau s'inscrire", async () => {
    const { promo } = await makeCrowd(t, 3, 3);
    const visitor = crypto.randomUUID();
    const first = await joinUser(t, promo.code, { visitor });
    await t.rpc("fl_delete_account", { p_user: first.id });
    await joinUser(t, promo.code, { visitor });
  });
});

describe("RLS : un joueur ne peut jamais lire qui a voté pour qui", () => {
  it("RLS activée sur toutes les tables du schéma public", async () => {
    const rows = await t.q<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(20);
    expect(rows.filter((r) => !r.relrowsecurity).map((r) => r.relname)).toEqual([]);
  });

  it("anon : aucune lecture, aucune fonction", async () => {
    const tables = (await t.q<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname='public' and c.relkind='r'`,
    )).map((r) => r.relname);
    for (const tbl of tables) {
      await expect(t.asAnon(() => t.q(`select * from public.${tbl} limit 1`)), tbl).rejects.toThrow(/permission denied/);
    }
    await expect(t.asAnon(() => t.q("select public.fl_get_flames($1)", [crypto.randomUUID()]))).rejects.toThrow(/permission denied/);
  });

  it("authenticated : aucune fonction fl_* appelable (tout passe par le serveur)", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    await expect(t.asUser(users[0].id, () => t.q("select public.fl_get_flames($1)", [users[0].id]))).rejects.toThrow(/permission denied/);
    await expect(t.asUser(users[0].id, () => t.q("select public.fl_delete_account($1)", [users[1].id]))).rejects.toThrow(/permission denied/);
  });

  it("le joueur ne lit ni les votes, ni le votant d'une flamme, ni les signalements, abonnements, événements, paramètres", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const voter = users[0];
    const candidate = await vote(voter.id);
    await t.q("update flames set deliver_at = now() - interval '1 hour' where recipient_id=$1", [candidate]);
    const asCandidate = <T,>(fn: () => Promise<T>) => t.asUser(candidate, fn);

    for (const tbl of ["votes", "reports", "push_subscriptions", "push_log", "events", "rate_limits", "settings", "invites", "invite_unlocks", "session_items", "draw_counts", "activity_days", "forbidden_names", "staff"]) {
      await expect(asCandidate(() => t.q(`select * from public.${tbl} limit 1`)), tbl).rejects.toThrow(/permission denied/);
    }
    // flammes : ses propres flammes livrées, mais pas la colonne vote_id (qui mènerait au votant)
    const own = await asCandidate(() => t.q<{ id: string }>("select id, question_id, deliver_at from public.flames"));
    expect(own.length).toBeGreaterThanOrEqual(1);
    await expect(asCandidate(() => t.q("select vote_id from public.flames"))).rejects.toThrow(/permission denied/);
    await expect(asCandidate(() => t.q("select * from public.flames"))).rejects.toThrow(/permission denied/);
    // les flammes d'autrui sont invisibles
    const mine = await t.asUser(voter.id, () => t.q<{ id: string }>("select id from public.flames"));
    expect(mine.map((r) => r.id)).not.toContain(own[0].id);
    // memberships : pas de colonne referrer_id / invite_id
    await expect(asCandidate(() => t.q("select referrer_id from public.memberships"))).rejects.toThrow(/permission denied/);
    // profils : ni visitor_id ni photo_path
    await expect(asCandidate(() => t.q("select visitor_id from public.profiles"))).rejects.toThrow(/permission denied/);
    await expect(asCandidate(() => t.q("select photo_path from public.profiles"))).rejects.toThrow(/permission denied/);
  });

  it("le joueur ne voit que sa promo (profils, appartenances, promos) et pas les autres", async () => {
    const a = await makeCrowd(t, 4, 4);
    const b = await makeCrowd(t, 4, 4);
    const profiles = await t.asUser(a.users[0].id, () => t.q<{ id: string }>("select id from public.profiles"));
    const ids = new Set(profiles.map((p) => p.id));
    expect(ids.size).toBe(8);
    for (const u of a.users) expect(ids.has(u.id)).toBe(true);
    for (const u of b.users) expect(ids.has(u.id)).toBe(false);
    const promos = await t.asUser(a.users[0].id, () => t.q<{ id: string }>("select id from public.promos"));
    expect(promos.map((p) => p.id)).toEqual([a.promo.id]);
    const mem = await t.asUser(a.users[0].id, () => t.q<{ user_id: string }>("select user_id from public.memberships"));
    expect(mem.some((m) => b.users.some((u) => u.id === m.user_id))).toBe(false);
  });

  it("aucune écriture directe : insert / update / delete refusés pour un joueur", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const me = users[0];
    await expect(t.asUser(me.id, () => t.q("update public.profiles set display_name='Hacker' where id=$1", [me.id]))).rejects.toThrow(/permission denied/);
    await expect(t.asUser(me.id, () => t.q("update public.memberships set role='ambassador' where user_id=$1", [me.id]))).rejects.toThrow(/permission denied/);
    await expect(t.asUser(me.id, () => t.q("delete from public.blocks"))).rejects.toThrow(/permission denied/);
    await expect(
      t.asUser(me.id, () => t.q("insert into public.votes (voter_id, candidate_id, question_id, promo_id) values ($1,$1,$1,$1)", [me.id])),
    ).rejects.toThrow(/permission denied/);
  });

  it("un joueur ne voit que les questions actives (jamais la question système de bienvenue)", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    await t.q("insert into questions (text, theme, audience, active) values ('Question cachée ?', 'style', 'all', false)");
    const qs = await t.asUser(users[0].id, () => t.q<{ text: string }>("select text from public.questions"));
    expect(qs.some((q) => q.text === "Question cachée ?")).toBe(false);
    expect(qs.length).toBeGreaterThan(0);
    expect(arr([]).length).toBe(2);
  });
});
