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
  kind: string;
  receivedAt: string;
  shared: boolean;
  seen: boolean;
  question: { id: string; text: string };
}
interface Flames {
  items: FlameItem[];
  unreadCount: number;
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

// ADAPTATION (F3, règle des 10 supprimée) : le Kudo ne porte plus AUCUN indice sur le votant (ni genre, ni
// niveau, ni filière, ni formule générique). Les anciens tests « règle des 10 » sont remplacés par des
// garanties d'anonymat : quel que soit le profil du votant, le JSON ne contient ni indice ni identité.
describe("anonymat total des Kudos (plus aucun indice sur le votant)", () => {
  const FORBIDDEN_KEYS = ["hint", "hintLocked", "voter", "voterId", "voter_id", "vote_id", "gender", "candidateId"];
  const keysOf = (v: unknown, acc: Set<string> = new Set()): Set<string> => {
    if (Array.isArray(v)) v.forEach((x) => keysOf(x, acc));
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        acc.add(k);
        keysOf(x, acc);
      }
    }
    return acc;
  };

  it("à 10 du même genre ou plus comme à moins de 10 : aucune clé d'indice, ni identité du votant", async () => {
    for (const [boys, girls] of [[10, 10], [9, 8]] as const) {
      const { users } = await makeCrowd(t, boys, girls);
      const voter = users[0];
      const { candidate } = await vote(voter.id, null);
      await t.q("update flames set deliver_at = now() - interval '1 hour' where recipient_id=$1", [candidate]);
      const f = await flames(candidate);
      expect(f.items.length).toBeGreaterThan(0);
      const keys = keysOf(f);
      for (const k of FORBIDDEN_KEYS) expect(keys.has(k), `clé interdite : ${k}`).toBe(false);
      const json = JSON.stringify(f);
      expect(json).not.toContain(voter.id);
      expect(json).not.toContain(voter.name);
      expect(json).not.toMatch(/garçon|fille|L3|Droit/i);
    }
  });

  it("le réglage hintRequiresNotifications ne change rien : toujours aucun indice", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const { candidate } = await vote(users[0].id, null);
    await t.q("update flames set deliver_at = now() - interval '1 hour' where recipient_id=$1", [candidate]);
    await t.rpc("fl_admin_settings_update", { p_patch: { hintRequiresNotifications: true } });
    try {
      const f = await flames(candidate);
      expect(keysOf(f).has("hint")).toBe(false);
      expect(keysOf(f).has("hintLocked")).toBe(false);
    } finally {
      await t.rpc("fl_admin_settings_update", { p_patch: { hintRequiresNotifications: false } });
    }
  });

  it("compte du votant supprimé : le Kudo reste lisible, toujours sans indice", async () => {
    const { users } = await makeCrowd(t, 10, 10);
    const voter = users[0];
    const { candidate } = await vote(voter.id, null);
    await t.q("update flames set deliver_at = now() - interval '1 hour' where recipient_id=$1", [candidate]);
    await t.rpc("fl_delete_account", { p_user: voter.id });
    const f = await flames(candidate);
    expect(f.items.length).toBeGreaterThan(0);
    expect(keysOf(f).has("hint")).toBe(false);
    expect(JSON.stringify(f)).not.toContain(voter.id);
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
    expect(later.items[0].kind).toBe("welcome");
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

// ADAPTATION (F3, classement et règle des 48 h supprimés) : plus de classement ni de vote « ranked » conditionné
// à l'âge du compte. On vérifie que la fonction n'existe plus et que les votes ne dépendent plus de l'ancienneté.
describe("classement hebdomadaire supprimé", () => {
  it("fl_leaderboard et fl_hint_text n'existent plus", async () => {
    const r = await t.q<{ n: string }>(
      "select count(*)::text n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in ('fl_leaderboard', 'fl_hint_text')",
    );
    expect(Number(r[0].n)).toBe(0);
  });

  it("un vote d'un compte de moins de 48 h est enregistré comme les autres (ranked toujours vrai, aucun filtre d'ancienneté)", async () => {
    const { promo } = await makeCrowd(t, 6, 6);
    const fresh = await joinUser(t, promo.code, { name: "Neuf N.", gender: "boy", ageHours: 1 });
    const { questionId, candidate } = await vote(fresh.id, null);
    const rows = await t.q<{ ranked: boolean }>("select ranked from votes where voter_id=$1 and question_id=$2 and candidate_id=$3", [fresh.id, questionId, candidate]);
    expect(rows).toHaveLength(1);
    expect(rows[0].ranked).toBe(true);
  });
});
