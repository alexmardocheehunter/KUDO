import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";
import { addQuestions, hoursAgo, joinUser, makeCrowd, makePromo } from "./helpers/seed";

interface Active {
  status: "active";
  sessionId: string;
  question: { id: string };
  candidates: Array<{ userId: string }>;
}
interface FlameItem {
  id: string;
  hint: string | null;
  hintLocked: boolean;
  receivedAt: string;
  shared: boolean;
  seen: boolean;
  question: { id: string; text: string };
}
interface Flames {
  items: FlameItem[];
  unreadCount: number;
}
interface Board {
  weekStart: string;
  resetsAt: string;
  questions: Array<{ question: { id: string }; top3: Array<{ rank: number; userId: string; flames: number }> }>;
}

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await addQuestions(t, 20, { prefix: "fl" });
});
afterAll(async () => {
  await t.close();
});

const sessionState = (user: string, now?: string) => t.rpc<Active>("fl_session_state", { p_user: user, p_now: now });
const vote = async (voter: string, candidate: string | null, now?: string) => {
  const a = await sessionState(voter, now);
  const target = candidate && a.candidates.some((c) => c.userId === candidate) ? candidate : a.candidates[0].userId;
  await t.rpc("fl_session_answer", {
    p_user: voter, p_session: a.sessionId, p_question: a.question.id, p_action: "vote", p_candidate: target, p_now: now,
  });
  return { questionId: a.question.id, candidate: target };
};
const flames = (user: string, now?: string) => t.rpc<Flames>("fl_get_flames", { p_user: user, p_now: now });
const settings = () => t.q<Record<string, number>>("select * from settings").then((r) => r[0]);

describe("livraison des flammes par lots", () => {
  it("une flamme n'est jamais visible au moment du vote : livrée entre min et max heures, sur la grille des lots", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const [voter] = users;
    const s = await settings();
    const now = new Date();
    const { candidate } = await vote(voter.id, null, now.toISOString());
    const [row] = await t.q<{ deliver_at: Date; created_at: Date }>(
      "select deliver_at, created_at from flames where recipient_id=$1 and kind='vote'", [candidate]);
    const delay = (new Date(row.deliver_at).getTime() - now.getTime()) / 3_600_000;
    expect(delay).toBeGreaterThanOrEqual(Number(s.flame_delivery_delay_hours_min));
    expect(delay).toBeLessThanOrEqual(Number(s.flame_delivery_delay_hours_max) + Number(s.flame_batch_minutes) / 60);
    expect(new Date(row.deliver_at).getTime() % (Number(s.flame_batch_minutes) * 60_000)).toBe(0);
    // invisible juste après le vote, visible une fois livrée
    expect((await flames(candidate, now.toISOString())).items.filter((i) => i.question.id).length).toBe(
      (await flames(candidate, now.toISOString())).items.length);
    const before = await flames(candidate, new Date(now.getTime() + 60_000).toISOString());
    expect(before.items.some((i) => i.receivedAt === new Date(row.deliver_at).toISOString())).toBe(false);
    const after = await flames(candidate, new Date(new Date(row.deliver_at).getTime() + 1000).toISOString());
    const delivered = after.items.find((i) => new Date(i.receivedAt).getTime() === new Date(row.deliver_at).getTime());
    expect(delivered).toBeTruthy();
    // receivedAt = date de livraison, jamais l'heure du vote
    expect(new Date(delivered!.receivedAt).getTime()).not.toBe(new Date(row.created_at).getTime());
  });

  it("les flammes de plusieurs votes tombent par lots : peu de dates de livraison distinctes", async () => {
    const stamps = await t.q<{ d: Date }>("select fl_flame_deliver_at(now()) d from generate_series(1, 200)");
    const s = await settings();
    const distinct = new Set(stamps.map((r) => new Date(r.d).getTime()));
    const slots = ((Number(s.flame_delivery_delay_hours_max) - Number(s.flame_delivery_delay_hours_min)) * 60) / Number(s.flame_batch_minutes) + 2;
    expect(distinct.size).toBeLessThanOrEqual(slots);
    expect(distinct.size).toBeGreaterThan(1);
    for (const d of distinct) expect(d % (Number(s.flame_batch_minutes) * 60_000)).toBe(0);
  });

  it("la visibilité ne dépend d'aucun cron : tout est calculé à la lecture", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const { candidate } = await vote(users[0].id, null);
    const [row] = await t.q<{ id: string }>("select id from flames where recipient_id=$1 and kind='vote'", [candidate]);
    await t.q("update flames set deliver_at = now() - interval '1 minute' where id=$1", [row.id]);
    const list = await flames(candidate);
    expect(list.items.map((i) => i.id)).toContain(row.id);
    expect(list.unreadCount).toBeGreaterThanOrEqual(1);
  });
});

describe("indice sur le votant (règle des 10)", () => {
  it("moins de 10 du même genre dans la promo : formule générique, aucun détail", async () => {
    const { users } = await makeCrowd(t, 9, 8);
    const voter = users[0]; // un des 9 garçons
    const { candidate } = await vote(voter.id, null);
    await t.q("update flames set deliver_at = now() - interval '1 hour' where recipient_id=$1", [candidate]);
    const f = await flames(candidate);
    const item = f.items.find((i) => i.hint !== null && i.hint !== "Un compliment de l'équipe Flamme");
    expect(item?.hint).toBe("Quelqu'un de ta promo");
  });

  it("à 10 du même genre ou plus : genre + niveau + filière, jamais le nom", async () => {
    const { users } = await makeCrowd(t, 10, 10);
    const voter = users[0];
    const { candidate } = await vote(voter.id, null);
    await t.q("update flames set deliver_at = now() - interval '1 hour' where recipient_id=$1", [candidate]);
    const f = await flames(candidate);
    const hints = f.items.map((i) => i.hint).filter((h): h is string => !!h && !h.startsWith("Un compliment"));
    expect(hints).toEqual(["Un garçon de L3 Droit"]);
    expect(JSON.stringify(f)).not.toContain(voter.id);
    expect(JSON.stringify(f)).not.toContain(voter.name);
  });

  it("la barre se calcule sur le genre du votant : 10 filles mais 9 garçons -> un garçon reste anonyme", async () => {
    const { users } = await makeCrowd(t, 9, 12);
    const boy = users[0];
    const { candidate } = await vote(boy.id, null);
    await t.q("update flames set deliver_at = now() - interval '1 hour' where recipient_id=$1", [candidate]);
    const f = await flames(candidate);
    expect(f.items.some((i) => i.hint?.startsWith("Un garçon"))).toBe(false);
  });

  it("indice verrouillé tant que les notifications ne sont pas activées (réglage)", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const { candidate } = await vote(users[0].id, null);
    await t.q("update flames set deliver_at = now() - interval '1 hour' where recipient_id=$1", [candidate]);
    await t.rpc("fl_admin_settings_update", { p_patch: { hintRequiresNotifications: true } });
    try {
      const f = await flames(candidate);
      const item = f.items.find((i) => i.hintLocked);
      expect(item).toBeTruthy();
      expect(item!.hint).toBeNull();
    } finally {
      await t.rpc("fl_admin_settings_update", { p_patch: { hintRequiresNotifications: false } });
    }
  });

  it("compte du votant supprimé : l'indice devient « Quelqu'un de ta promo »", async () => {
    const { users } = await makeCrowd(t, 10, 10);
    const voter = users[0];
    const { candidate } = await vote(voter.id, null);
    await t.q("update flames set deliver_at = now() - interval '1 hour' where recipient_id=$1", [candidate]);
    await t.rpc("fl_delete_account", { p_user: voter.id });
    const f = await flames(candidate);
    expect(f.items.some((i) => i.hint === "Quelqu'un de ta promo")).toBe(true);
    expect(f.items.length).toBeGreaterThan(0);
  });
});

describe("flamme de bienvenue, vue, partage", () => {
  it("chaque nouvelle personne reçoit une flamme de bienvenue après le délai réglé", async () => {
    const promo = await makePromo(t);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    await t.q("insert into auth.users (id, is_anonymous) values ($1, true)", [id]);
    await t.rpc("fl_join", { p_user: id, p_invite_code: promo.code, p_display_name: "Nouvelle A.", p_gender: "girl", p_now: now });
    const s = await settings();
    const early = await flames(id, now);
    expect(early.items).toHaveLength(0);
    const later = await flames(id, new Date(Date.now() + (Number(s.welcome_flame_delay_minutes) + 1) * 60_000).toISOString());
    expect(later.items).toHaveLength(1);
    expect(later.items[0].hint).toBe("Un compliment de l'équipe Flamme");
    expect(later.unreadCount).toBe(1);
  });

  it("marquer vu / partagé met à jour le compteur et enregistre l'événement de partage", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const { candidate } = await vote(users[0].id, null);
    const [fl] = await t.q<{ id: string }>("select id from flames where recipient_id=$1 and kind='vote'", [candidate]);
    await t.q("update flames set deliver_at = now() - interval '1 hour' where id=$1", [fl.id]);
    const before = await flames(candidate);
    await t.rpc("fl_flame_seen", { p_user: candidate, p_flame: fl.id });
    const mid = await flames(candidate);
    expect(mid.unreadCount).toBe(before.unreadCount - 1);
    await t.rpc("fl_flame_shared", { p_user: candidate, p_flame: fl.id });
    const after = await flames(candidate);
    expect(after.items.find((i) => i.id === fl.id)).toMatchObject({ shared: true, seen: true });
    const ev = await t.q<{ n: string }>("select count(*)::text n from events where event='share_completed' and user_id=$1", [candidate]);
    expect(Number(ev[0].n)).toBe(1);
  });

  it("une flamme non livrée ou appartenant à quelqu'un d'autre : not_found", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const { candidate } = await vote(users[0].id, null);
    const [fl] = await t.q<{ id: string }>("select id from flames where recipient_id=$1 and kind='vote'", [candidate]);
    await expect(t.rpc("fl_flame_seen", { p_user: candidate, p_flame: fl.id })).rejects.toMatchObject({ message: "not_found" }); // pas encore livrée
    await t.q("update flames set deliver_at = now() - interval '1 hour' where id=$1", [fl.id]);
    const other = users.find((u) => u.id !== candidate)!;
    await expect(t.rpc("fl_flame_seen", { p_user: other.id, p_flame: fl.id })).rejects.toMatchObject({ message: "not_found" });
  });
});

describe("classement hebdomadaire (top 3, règle des 48 h)", () => {
  async function seedVotes(promoId: string, qid: string, voters: string[], candidate: string, opts: { ranked?: boolean; at?: string } = {}) {
    for (const v of voters) {
      await t.q(
        "insert into votes (voter_id, candidate_id, question_id, promo_id, ranked, created_at) values ($1,$2,$3,$4,$5,$6)",
        [v, candidate, qid, promoId, opts.ranked ?? true, opts.at ?? new Date().toISOString()],
      );
    }
  }

  it("ne renvoie que les 3 premiers par question, triés, sans le bas du classement", async () => {
    const { promo, users } = await makeCrowd(t, 6, 6);
    const [q] = await addQuestions(t, 1, { prefix: "lb" });
    const [a, b, c, d, e] = users.slice(0, 5);
    const voters = users.slice(5).map((u) => u.id);
    await seedVotes(promo.id, q, voters.slice(0, 5), a.id);
    await seedVotes(promo.id, q, voters.slice(0, 4), b.id);
    await seedVotes(promo.id, q, voters.slice(0, 3), c.id);
    await seedVotes(promo.id, q, voters.slice(0, 2), d.id);
    await seedVotes(promo.id, q, voters.slice(0, 1), e.id);
    const lb = await t.rpc<Board>("fl_leaderboard", { p_user: users[11].id });
    const entry = lb.questions.find((x) => x.question.id === q)!;
    expect(entry.top3.map((x) => [x.rank, x.userId, x.flames])).toEqual([
      [1, a.id, 5], [2, b.id, 4], [3, c.id, 3],
    ]);
    expect(new Date(lb.weekStart).getUTCDay()).toBe(1); // lundi
    expect(new Date(lb.weekStart).getUTCHours()).toBe(0);
    expect(new Date(lb.resetsAt).getTime() - new Date(lb.weekStart).getTime()).toBe(7 * 86_400_000);
  });

  it("les votes de comptes de moins de 48 h ne comptent pas (non « ranked »)", async () => {
    const { promo, users } = await makeCrowd(t, 6, 6);
    const [q] = await addQuestions(t, 1, { prefix: "lb48" });
    const target = users[0];
    // 4 nouveaux comptes (< 48 h) votent via la vraie fonction : ils doivent être non classés
    const fresh = [] as string[];
    for (let i = 0; i < 4; i++) fresh.push((await joinUser(t, promo.code, { ageHours: 10 })).id);
    await t.q("update questions set active=false where id <> $1 and not is_system", [q]);
    try {
      for (const f of fresh) {
        const st = await sessionState(f);
        const pick = st.candidates.some((c) => c.userId === target.id) ? target.id : st.candidates[0].userId;
        await t.rpc("fl_session_answer", { p_user: f, p_session: st.sessionId, p_question: st.question.id, p_action: "vote", p_candidate: pick });
      }
    } finally {
      await t.q("update questions set active=true where theme is not null and not is_system and deleted_at is null");
    }
    const ranked = await t.q<{ ranked: boolean }>("select ranked from votes where voter_id = any($1::uuid[])", [`{${fresh.join(",")}}`]);
    expect(ranked).toHaveLength(4);
    expect(ranked.every((r) => r.ranked === false)).toBe(true);
    const lb = await t.rpc<Board>("fl_leaderboard", { p_user: users[1].id });
    expect(lb.questions.some((x) => x.question.id === q)).toBe(false);
    // un compte de plus de 48 h compte bien
    const old = users[1];
    await seedVotes(promo.id, q, [old.id], users[2].id);
    const lb2 = await t.rpc<Board>("fl_leaderboard", { p_user: users[3].id });
    expect(lb2.questions.find((x) => x.question.id === q)?.top3[0]).toMatchObject({ userId: users[2].id, flames: 1 });
  });

  it("remise à zéro le lundi : les votes de la semaine précédente ne comptent pas", async () => {
    const { promo, users } = await makeCrowd(t, 6, 6);
    const [q] = await addQuestions(t, 1, { prefix: "lbwk" });
    await seedVotes(promo.id, q, users.slice(5, 9).map((u) => u.id), users[0].id, { at: hoursAgo(24 * 8) });
    const lb = await t.rpc<Board>("fl_leaderboard", { p_user: users[1].id });
    expect(lb.questions.some((x) => x.question.id === q)).toBe(false);
  });

  it("exclut ceux qui ne veulent plus apparaître et les membres retirés", async () => {
    const { promo, users } = await makeCrowd(t, 6, 6);
    const [q] = await addQuestions(t, 1, { prefix: "lbhid" });
    await seedVotes(promo.id, q, users.slice(6, 10).map((u) => u.id), users[0].id);
    await seedVotes(promo.id, q, users.slice(6, 8).map((u) => u.id), users[1].id);
    await t.q("update profiles set hidden_from_polls = true where id=$1", [users[0].id]);
    const lb = await t.rpc<Board>("fl_leaderboard", { p_user: users[2].id });
    const top = lb.questions.find((x) => x.question.id === q)!.top3;
    expect(top.map((x) => x.userId)).toEqual([users[1].id]);
    await t.q("update memberships set status='removed', removed_reason='moderator', removed_at=now() where user_id=$1", [users[1].id]);
    const lb2 = await t.rpc<Board>("fl_leaderboard", { p_user: users[2].id });
    expect(lb2.questions.some((x) => x.question.id === q)).toBe(false);
  });

  it("n'expose jamais un classement d'une autre promo", async () => {
    const a = await makeCrowd(t, 5, 5);
    const b = await makeCrowd(t, 5, 5);
    const [q] = await addQuestions(t, 1, { prefix: "lbiso" });
    await seedVotes(b.promo.id, q, b.users.slice(5, 8).map((u) => u.id), b.users[0].id);
    const lb = await t.rpc<Board>("fl_leaderboard", { p_user: a.users[0].id });
    expect(lb.questions.some((x) => x.question.id === q)).toBe(false);
  });
});
