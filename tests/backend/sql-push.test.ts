import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";
import { addQuestions, makeCrowd, type UserFixture } from "./helpers/seed";

interface Plan {
  userId: string;
  kind: string;
  tag: string;
  count: number;
}

// Mardi 9 mars 2027, 12:00 UTC : hors heures calmes, pas dimanche.
const NOON = new Date("2027-03-09T12:00:00Z");
const at = (h: number, min = 0) => new Date(Date.UTC(2027, 2, 9, h, min)).toISOString();

let t: TestDb;
let qid: string;
beforeAll(async () => {
  t = await createTestDb();
  [qid] = await addQuestions(t, 1, { prefix: "push" });
});
afterAll(async () => {
  await t.close();
});

const plan = (now: string) => t.rpc<Plan[]>("fl_push_plan", { p_now: now });
const reserve = (user: string, kind: string, tag: string, now: string) =>
  t.rpc<boolean>("fl_push_reserve", { p_user: user, p_kind: kind, p_tag: tag, p_now: now });

async function subscribed(users: UserFixture[]) {
  for (const u of users) {
    await t.rpc("fl_push_upsert", {
      p_user: u.id,
      p_endpoint: `https://push.example.test/${u.id}`,
      p_p256dh: "BPk-fake-key",
      p_auth: "fake-auth",
      p_user_agent: "vitest",
    });
  }
}
async function giveFlame(to: string, deliverAt: string, kind: "vote" | "welcome" = "vote") {
  if (kind === "welcome") {
    await t.q("insert into flames (recipient_id, question_id, kind, deliver_at, created_at) values ($1,$2,'welcome',$3,$3)", [
      to, "00000000-0000-4000-8000-000000000001", deliverAt,
    ]);
    return;
  }
  const [vote] = await t.q<{ id: string }>(
    `insert into votes (voter_id, candidate_id, question_id, promo_id, ranked, created_at)
     select (select user_id from memberships o where o.promo_id = m.promo_id and o.user_id <> m.user_id limit 1),
            m.user_id, $2, m.promo_id, true, $3
     from memberships m where m.user_id = $1
     returning id`,
    [to, qid, deliverAt],
  );
  await t.q("insert into flames (recipient_id, question_id, vote_id, kind, deliver_at, created_at) values ($1,$2,$3,'vote',$4,$4)", [
    to, qid, vote.id, deliverAt,
  ]);
}

describe("notifications : plafond de 2 par jour", () => {
  it("réserve au plus 2 envois par joueur et par jour ; un même tag ne repart jamais", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const u = users[0];
    await subscribed([u]);
    expect(await reserve(u.id, "session_ready", "session:a", at(8))).toBe(true);
    expect(await reserve(u.id, "session_ready", "session:a", at(9))).toBe(false); // même tag
    expect(await reserve(u.id, "promo_new_members", "members:x", at(13))).toBe(true);
    expect(await reserve(u.id, "weekly_leaderboard", "lb:y", at(18))).toBe(false); // 3e du jour
    // le lendemain, le plafond repart à zéro
    expect(await reserve(u.id, "weekly_leaderboard", "lb:y", new Date(NOON.getTime() + 86_400_000).toISOString())).toBe(true);
  });

  it("le plan n'inclut plus un joueur ayant atteint 2 envois aujourd'hui", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const u = users[0];
    await subscribed([u]);
    await giveFlame(u.id, at(10));
    await t.q("insert into push_log (user_id, kind, tag, sent_at) values ($1,'session_ready','s1',$2), ($1,'promo_new_members','s2',$3)", [u.id, at(1), at(5)]);
    expect((await plan(NOON.toISOString())).find((p) => p.userId === u.id)).toBeUndefined();
  });

  it("deux envois consécutifs doivent être espacés d'au moins 3 h", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const u = users[0];
    await subscribed([u]);
    await giveFlame(u.id, at(10));
    await t.q("insert into push_log (user_id, kind, tag, sent_at) values ($1,'session_ready','s1',$2)", [u.id, at(10)]);
    expect((await plan(at(12))).find((p) => p.userId === u.id)).toBeUndefined(); // 2 h après
    expect((await plan(at(13, 5))).find((p) => p.userId === u.id)?.kind).toBe("flame_delivered"); // > 3 h
  });

  it("simulation d'une journée complète de dispatcher : jamais plus de 2 par joueur", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    await subscribed(users);
    for (const u of users) {
      await giveFlame(u.id, at(1));
      await giveFlame(u.id, at(9));
    }
    const sentPerUser = new Map<string, number>();
    for (let q = 0; q < 24 * 4; q++) {
      const now = new Date(Date.UTC(2027, 2, 9, 0, q * 15)).toISOString();
      for (const p of await plan(now)) {
        if (await reserve(p.userId, p.kind, p.tag, now)) sentPerUser.set(p.userId, (sentPerUser.get(p.userId) ?? 0) + 1);
      }
    }
    expect(sentPerUser.size).toBeGreaterThan(0);
    for (const n of sentPerUser.values()) expect(n).toBeLessThanOrEqual(2);
  });
});

describe("notifications : seulement des messages réels, au bon moment", () => {
  it("nouvelle flamme livrée -> un message « flame_delivered » (regroupé), puis plus rien tant qu'il n'y a rien de neuf", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const u = users[0];
    await subscribed([u]);
    await giveFlame(u.id, at(10));
    await giveFlame(u.id, at(11));
    const first = (await plan(NOON.toISOString())).find((p) => p.userId === u.id)!;
    expect(first).toMatchObject({ kind: "flame_delivered", count: 2 });
    expect(await reserve(u.id, first.kind, first.tag, NOON.toISOString())).toBe(true);
    // les flammes sont marquées notifiées : rien de nouveau à annoncer
    const [{ n }] = await t.q<{ n: string }>("select count(*)::text n from flames where recipient_id=$1 and kind='vote' and notified_at is null", [u.id]);
    expect(Number(n)).toBe(0);
    expect((await plan(at(16))).find((p) => p.userId === u.id)).toBeUndefined();
  });

  it("aucune notification la nuit (heures calmes 22 h - 7 h)", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    await subscribed([users[0]]);
    await giveFlame(users[0].id, at(2));
    expect(await plan(at(23))).toEqual([]);
    expect(await plan(at(3))).toEqual([]);
    expect((await plan(at(8))).some((p) => p.userId === users[0].id)).toBe(true);
  });

  it("pas d'abonnement, ou notifications désactivées : aucun message", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const [noSub, off, ok] = users;
    await subscribed([off, ok]);
    for (const u of [noSub, off, ok]) await giveFlame(u.id, at(10));
    await t.rpc("fl_push_delete", { p_user: off.id });
    const ids = (await plan(NOON.toISOString())).map((p) => p.userId);
    expect(ids).toContain(ok.id);
    expect(ids).not.toContain(noSub.id);
    expect(ids).not.toContain(off.id);
    const [{ notifications_enabled }] = await t.q<{ notifications_enabled: boolean }>("select notifications_enabled from profiles where id=$1", [off.id]);
    expect(notifications_enabled).toBe(false);
  });

  it("une flamme de plus de 24 h n'est pas annoncée (pas de message périmé)", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    await subscribed([users[0]]);
    await giveFlame(users[0].id, new Date(NOON.getTime() - 30 * 3_600_000).toISOString());
    expect((await plan(NOON.toISOString())).find((p) => p.userId === users[0].id)).toBeUndefined();
  });

  it("le classement hebdomadaire n'est annoncé que le dimanche soir et seulement s'il y a des votes", async () => {
    const { promo, users } = await makeCrowd(t, 5, 5);
    await subscribed([users[0]]);
    await t.q("update promos set opened_at = now() where id=$1", [promo.id]);
    const sunday = (h: number) => new Date(Date.UTC(2027, 2, 14, h)).toISOString();
    expect((await plan(sunday(18))).find((p) => p.userId === users[0].id)).toBeUndefined(); // aucun vote cette semaine
    await t.q("insert into votes (voter_id, candidate_id, question_id, promo_id, ranked, created_at) values ($1,$2,$3,$4,true,$5)", [
      users[1].id, users[2].id, qid, promo.id, new Date(Date.UTC(2027, 2, 12, 10)).toISOString(),
    ]);
    expect((await plan(sunday(12))).find((p) => p.userId === users[0].id && p.kind === "weekly_leaderboard")).toBeUndefined();
    expect((await plan(sunday(18))).find((p) => p.userId === users[0].id)?.kind).toBe("weekly_leaderboard");
  });

  it("reprise de session : annoncée une fois la pause écoulée, sauf si le joueur est déjà revenu", async () => {
    const { promo, users } = await makeCrowd(t, 5, 5);
    const u = users[0];
    await subscribed([u]);
    await t.q("update promos set opened_at = now() where id=$1", [promo.id]);
    await t.q("insert into poll_sessions (user_id, promo_id, total, started_at, finished_at) values ($1,$2,12,$3,$4)", [u.id, promo.id, at(9), at(10)]);
    expect((await plan(at(10, 30))).find((p) => p.userId === u.id)).toBeUndefined(); // encore en pause
    expect((await plan(at(11, 5))).find((p) => p.userId === u.id)?.kind).toBe("session_ready");
    await t.q("update profiles set last_seen_at=$2 where id=$1", [u.id, at(11, 1)]);
    expect((await plan(at(11, 5))).find((p) => p.userId === u.id)).toBeUndefined(); // déjà revenu
  });
});

describe("notifications : les messages de la liste de la SPEC", () => {
  it("« Ta promo a N nouveaux inscrits » : seulement à partir de 3 vrais nouveaux inscrits, et jamais les mêmes deux fois", async () => {
    const { users } = await makeCrowd(t, 3, 3);
    const [u, n1, n2, n3, ...old] = users;
    const ago = (days: number) => new Date(NOON.getTime() - days * 86_400_000).toISOString();
    await subscribed([u]);
    await t.q("update profiles set created_at=$2 where id=$1", [u.id, ago(5)]);
    await t.q("update memberships set joined_at=$2 where user_id=$1", [u.id, ago(5)]);
    for (const o of old) await t.q("update memberships set joined_at=$2 where user_id=$1", [o.id, ago(10)]); // arrivés avant lui : pas « nouveaux »
    await t.q("update memberships set joined_at=$2 where user_id in ($1,$3)", [n1.id, at(11), n2.id]);
    expect((await plan(NOON.toISOString())).find((p) => p.userId === u.id)).toBeUndefined(); // 2 seulement

    await t.q("update memberships set joined_at=$2 where user_id=$1", [n3.id, at(11, 30)]);
    const p = (await plan(NOON.toISOString())).find((x) => x.userId === u.id)!;
    expect(p).toMatchObject({ kind: "promo_new_members", count: 3 }); // le nombre annoncé est le vrai nombre
    expect(await reserve(u.id, p.kind, p.tag, NOON.toISOString())).toBe(true);
    // rien de nouveau depuis l'envoi : pas de répétition
    expect((await plan(at(16))).find((x) => x.userId === u.id)).toBeUndefined();
    expect((await plan(at(16, 1))).find((x) => x.userId === u.id)).toBeUndefined();
  });

  it("« Flamme de bienvenue de l'équipe Flamme » : un message « welcome », une seule fois", async () => {
    const { users } = await makeCrowd(t, 3, 3);
    const u = users[0];
    await subscribed([u]);
    await giveFlame(u.id, at(10), "welcome");
    const p = (await plan(NOON.toISOString())).find((x) => x.userId === u.id)!;
    expect(p).toMatchObject({ kind: "welcome", tag: "welcome", count: 1 });
    expect(await reserve(u.id, p.kind, p.tag, NOON.toISOString())).toBe(true);
    const [{ n }] = await t.q<{ n: string }>("select count(*)::text n from flames where recipient_id=$1 and kind='welcome' and notified_at is null", [u.id]);
    expect(Number(n)).toBe(0);
    expect((await plan(at(16))).find((x) => x.userId === u.id)).toBeUndefined();
  });

  it("un seul message à la fois par joueur : la flamme reçue passe avant la bienvenue", async () => {
    const { users } = await makeCrowd(t, 3, 3);
    const u = users[0];
    await subscribed([u]);
    await giveFlame(u.id, at(10), "welcome");
    await giveFlame(u.id, at(10, 30));
    const mine = (await plan(NOON.toISOString())).filter((x) => x.userId === u.id);
    expect(mine.map((x) => x.kind)).toEqual(["flame_delivered"]);
  });
});

describe("abonnements", () => {
  it("5 appareils maximum, remplacement par endpoint, nettoyage des abonnements morts", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const u = users[0];
    for (let i = 0; i < 7; i++) {
      await t.rpc("fl_push_upsert", { p_user: u.id, p_endpoint: `https://push.example.test/${u.id}/${i}`, p_p256dh: "k", p_auth: "a" });
    }
    const subs = await t.rpc<Array<{ endpoint: string }>>("fl_push_subscriptions", { p_user: u.id });
    expect(subs).toHaveLength(5);
    const dead = subs[0].endpoint;
    await t.rpc("fl_push_mark", { p_endpoint: dead, p_outcome: "gone" });
    expect(await t.rpc<unknown[]>("fl_push_subscriptions", { p_user: u.id })).toHaveLength(4);
    for (let i = 0; i < 5; i++) await t.rpc("fl_push_mark", { p_endpoint: subs[1].endpoint, p_outcome: "error" });
    expect(await t.rpc<unknown[]>("fl_push_subscriptions", { p_user: u.id })).toHaveLength(3);
    await t.rpc("fl_push_delete", { p_user: u.id });
    expect(await t.rpc<unknown[]>("fl_push_subscriptions", { p_user: u.id })).toHaveLength(0);
  });
});

describe("entretien", () => {
  it("fl_housekeeping purge les compteurs de débit anciens sans erreur", async () => {
    await t.rpc("fl_rate_limit", { p_key: "k:test", p_limit: 5, p_window_seconds: 60, p_now: new Date(Date.now() - 5 * 86_400_000).toISOString() });
    const r = await t.rpc<{ rateLimitsPurged: number }>("fl_housekeeping", {});
    expect(r.rateLimitsPurged).toBeGreaterThanOrEqual(1);
  });
});
