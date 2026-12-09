// Matrice du plan §6, point 11 + audit d'anonymat des fonctions qui renvoient du JSON (docs/DB-CONTRACT.md §7) :
// aucun vote visible côté utilisateur, aucune clé ni valeur permettant de remonter au votant, quel que soit le genre,
// le réglage ou l'état du compte du votant. Les anciens « indices » (genre, niveau, filière) n'existent plus.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";
import { addQuestions, makeCrowd, type UserFixture } from "./helpers/seed";

interface Active {
  status: "active";
  sessionId: string;
  question: { id: string };
  candidates: Array<{ userId: string }>;
}

const FORBIDDEN_KEYS = [
  "voter", "voterId", "voter_id", "voterName", "vote", "voteId", "vote_id", "hint", "hintLocked", "gender",
  "reporter", "reporterId", "reporter_id", "referrerId", "visitorId", "visitor_id", "candidateId", "candidate_id",
];
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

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
const expectNoVoterTrace = (label: string, json: unknown, voter: UserFixture) => {
  const keys = keysOf(json);
  for (const k of FORBIDDEN_KEYS) expect(keys.has(k), `${label} : clé interdite « ${k} »`).toBe(false);
  const text = JSON.stringify(json);
  expect(text, `${label} : identifiant du votant`).not.toContain(voter.id);
  expect(text, `${label} : nom du votant`).not.toContain(voter.name);
};

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await addQuestions(t, 15, { prefix: "an" });
});
afterAll(async () => {
  await t.close();
});

async function scenario(boys: number, girls: number) {
  const { promo, users } = await makeCrowd(t, boys, girls);
  const voter = users[0];
  const s = await t.rpc<Active>("fl_session_state", { p_user: voter.id });
  const candidate = users.find((u) => u.id === s.candidates[0].userId)!;
  await t.rpc("fl_session_answer", {
    p_user: voter.id, p_session: s.sessionId, p_question: s.question.id, p_action: "vote", p_candidate: candidate.id,
  });
  await t.q("update flames set deliver_at = now() - interval '1 hour' where recipient_id=$1 and kind='vote'", [candidate.id]);
  const bystander = users.find((u) => u.id !== voter.id && u.id !== candidate.id)!;
  return { promo, users, voter, candidate, bystander };
}

describe("matrice 11 : aucun vote visible côté utilisateur, aucune trace du votant dans les JSON du destinataire", () => {
  for (const [boys, girls] of [[10, 10], [9, 3], [3, 9]] as const) {
    it(`promo de ${boys} garçons et ${girls} filles : Kudo, carte de partage, profil, push, sessions des autres`, async () => {
      const { voter, candidate, bystander } = await scenario(boys, girls);
      const flames = await t.rpc<{ items: Array<{ id: string }> }>("fl_get_flames", { p_user: candidate.id });
      expect(flames.items.length).toBeGreaterThanOrEqual(1);
      expectNoVoterTrace("fl_get_flames", flames, voter);
      // forme exacte du Kudo : question + date + états, rien d'autre
      expect(Object.keys(flames.items[0]).sort()).toEqual(["id", "kind", "question", "receivedAt", "seen", "shared"]);
      expect(Object.keys(flames).sort()).toEqual(["items", "unreadCount"]);

      const card = await t.rpc<Record<string, unknown>>("fl_flame_card_data", { p_user: candidate.id, p_flame: flames.items[0].id });
      expectNoVoterTrace("fl_flame_card_data", card, voter);
      expect(Object.keys(card).sort()).toEqual(["flameCount", "inviteCode", "promoLabel", "question"]);

      expectNoVoterTrace("fl_get_me", await t.rpc("fl_get_me", { p_user: candidate.id }), voter);

      await t.rpc("fl_push_upsert", { p_user: candidate.id, p_endpoint: `https://push.example.test/${candidate.id}`, p_p256dh: "k", p_auth: "a" });
      await t.q("update flames set deliver_at = '2027-03-09T11:00:00Z' where recipient_id=$1 and kind='vote'", [candidate.id]);
      const plan = await t.rpc<Array<Record<string, unknown>>>("fl_push_plan", { p_now: "2027-03-09T12:00:00Z" });
      const mine = plan.filter((x) => x.userId === candidate.id);
      expect(mine).toHaveLength(1); // le plan existe bien : l'absence de trace n'est pas due à un plan vide
      for (const item of plan) {
        expect(Object.keys(item).sort()).toEqual(["count", "kind", "tag", "userId"]);
        expectNoVoterTrace("fl_push_plan", item, voter);
      }

      // les autres joueurs ne voient rien du vote : ni dans leur session, ni dans leur profil
      expectNoVoterTrace("fl_get_flames(tiers)", await t.rpc("fl_get_flames", { p_user: bystander.id }), voter);
      expectNoVoterTrace("fl_get_me(tiers)", await t.rpc("fl_get_me", { p_user: bystander.id }), voter);
    });
  }

  it("compte du votant supprimé : le Kudo reste lisible, toujours sans identité ni indice", async () => {
    const { voter, candidate } = await scenario(10, 10);
    await t.rpc("fl_delete_account", { p_user: voter.id });
    const flames = await t.rpc<{ items: unknown[] }>("fl_get_flames", { p_user: candidate.id });
    expect(flames.items.length).toBeGreaterThanOrEqual(1);
    expectNoVoterTrace("après suppression", flames, voter);
  });

  it("un client authentifié ne peut lire aucun vote ni relier un Kudo à un vote (RLS + colonnes)", async () => {
    const { voter, candidate } = await scenario(6, 6);
    for (const who of [voter, candidate]) {
      await expect(t.asUser(who.id, () => t.q("select count(*) from public.votes"))).rejects.toThrow(/permission denied/);
      await expect(t.asUser(who.id, () => t.q("select vote_id from public.flames"))).rejects.toThrow(/permission denied/);
      await expect(t.asUser(who.id, () => t.q("select * from public.session_items"))).rejects.toThrow(/permission denied/);
    }
    await expect(t.asAnon(() => t.q("select count(*) from public.votes"))).rejects.toThrow(/permission denied/);
    // et aucune fonction fl_* n'est appelable avec un jeton client (seul service_role y accède)
    await expect(t.asUser(candidate.id, () => t.q("select public.fl_get_flames($1)", [candidate.id]))).rejects.toThrow(/permission denied/);
  });
});

describe("JSON destinés à l'administration : agrégats et dossiers sans identité de votant ni de signaleur", () => {
  it("fl_admin_kpis : uniquement des nombres et des libellés, aucun identifiant", async () => {
    await scenario(6, 6);
    const k = await t.rpc("fl_admin_kpis");
    expect(JSON.stringify(k).match(UUID) ?? []).toEqual([]);
    const keys = keysOf(k);
    for (const bad of FORBIDDEN_KEYS) expect(keys.has(bad), bad).toBe(false);
  });

  it("dossiers et journal : le signaleur n'apparaît jamais (ni dans les dossiers, ni dans le journal)", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const admin = randomUUID();
    await t.q("insert into auth.users (id, email) values ($1, 'admin-anon@example.test')", [admin]);
    const reporters = users.slice(1, 4);
    for (const r of reporters) await t.rpc("fl_report", { p_user: r.id, p_kind: "fake_profile", p_target: users[0].id });
    const dossiers = await t.rpc("fl_admin_reports", { p_actor: admin, p_is_admin: true });
    const log = await t.rpc("fl_admin_audit_list", { p_limit: 200 });
    for (const r of reporters) {
      expect(JSON.stringify(dossiers)).not.toContain(r.id);
      expect(JSON.stringify(dossiers)).not.toContain(r.name);
      expect(JSON.stringify(log)).not.toContain(r.id);
    }
    for (const bad of ["reporter", "reporterId", "reporter_id"]) expect(keysOf(dossiers).has(bad)).toBe(false);
  });
});

describe("aucun vote artificiel ; la date de livraison ne trahit pas le moment du vote", () => {
  it("la flamme de bienvenue est un message système (kind « welcome », sans vote) : aucun vote n'est généré à l'inscription", async () => {
    const { promo, users } = await makeCrowd(t, 3, 3);
    const before = await t.q<{ n: string }>("select count(*)::text n from votes where promo_id=$1", [promo.id]);
    expect(before[0].n).toBe("0");
    const welcome = await t.q<{ kind: string; vote_id: string | null }>("select kind, vote_id from flames where recipient_id=$1", [users[0].id]);
    expect(welcome).toEqual([{ kind: "welcome", vote_id: null }]);
    // la contrainte de base interdit une flamme « vote » sans vote et un « welcome » avec vote
    await expect(t.q("insert into flames (recipient_id, question_id, kind, deliver_at) values ($1, (select id from questions limit 1), 'vote', now())", [users[0].id]))
      .rejects.toThrow(/check/i);
  });

  it("deliver_at tombe sur la grille des lots (heure pleine par défaut), jamais sur l'instant exact du vote", async () => {
    const { voter, candidate } = await scenario(5, 5);
    // `scenario` a avancé deliver_at pour la lecture ; on relit un vote frais, intact
    const { users } = await makeCrowd(t, 5, 5);
    const s = await t.rpc<Active>("fl_session_state", { p_user: users[0].id });
    await t.rpc("fl_session_answer", {
      p_user: users[0].id, p_session: s.sessionId, p_question: s.question.id, p_action: "vote", p_candidate: s.candidates[0].userId,
    });
    const [grid] = await t.q<{ g: number }>("select flame_batch_minutes * 60 g from settings");
    const rows = await t.q<{ r: string; d: string }>(
      "select (extract(epoch from deliver_at))::bigint % $2 r, (deliver_at = created_at)::text d from flames where recipient_id=$1 and kind='vote'",
      [s.candidates[0].userId, grid.g],
    );
    expect(rows.length).toBeGreaterThanOrEqual(1);
    for (const r of rows) {
      expect(Number(r.r)).toBe(0);
      expect(r.d).toBe("false");
    }
    expect(voter.id).not.toBe(candidate.id);
  });
});
