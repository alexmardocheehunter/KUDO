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
    expect(await reserve(u.id, "new_kudo", "kudo:y", at(18))).toBe(false); // 3e du jour
    // le lendemain, le plafond repart à zéro
    expect(await reserve(u.id, "new_kudo", "kudo:y", new Date(NOON.getTime() + 86_400_000).toISOString())).toBe(true);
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
    expect((await plan(at(13, 5))).find((p) => p.userId === u.id)?.kind).toBe("new_kudo"); // > 3 h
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
  it("ouverture de communauté : notifie chaque membre opt-in une fois, dans les limites existantes", async () => {
    const { promo, users } = await makeCrowd(t, 2, 2, { openThreshold: 4 });
    for (const user of users) await t.q("update profiles set notifications_enabled=true where id=$1", [user.id]);
    await subscribed(users);
    await t.q("delete from events where event='promo_opened' and promo_id=$1", [promo.id]);
    await t.q("update promos set opened_at=null where id=$1", [promo.id]);
    await t.rpc("fl_refresh_open", { p_promo: promo.id, p_now: NOON.toISOString() });
    const planned = (await plan(NOON.toISOString())).filter((p) => p.kind === "promo_opened");
    expect(planned.map((p) => p.userId).sort()).toEqual(users.map((u) => u.id).sort());
    expect(planned.every((p) => p.tag.startsWith("opened:"))).toBe(true);
    expect(await reserve(users[0].id, "promo_opened", planned.find((p) => p.userId === users[0].id)!.tag, NOON.toISOString())).toBe(true);
    expect(await reserve(users[0].id, "promo_opened", planned.find((p) => p.userId === users[0].id)!.tag, NOON.toISOString())).toBe(false);
  });

  it("nouveau Kudo livré -> un message « new_kudo » (regroupé par lot), puis plus rien tant qu'il n'y a rien de neuf", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const u = users[0];
    await subscribed([u]);
    await giveFlame(u.id, at(10));
    await giveFlame(u.id, at(11));
    const first = (await plan(NOON.toISOString())).find((p) => p.userId === u.id)!;
    expect(first).toMatchObject({ kind: "new_kudo", count: 2 });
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

  // ADAPTATION (classement supprimé) : le dimanche soir n'annonce plus rien, même avec des votes dans la semaine.
  it("plus aucune annonce de classement hebdomadaire, même le dimanche soir avec des votes", async () => {
    const { promo, users } = await makeCrowd(t, 5, 5);
    await subscribed([users[0]]);
    await t.q("update promos set opened_at = now() where id=$1", [promo.id]);
    await t.q("insert into votes (voter_id, candidate_id, question_id, promo_id, ranked, created_at) values ($1,$2,$3,$4,true,$5)", [
      users[1].id, users[2].id, qid, promo.id, new Date(Date.UTC(2027, 2, 12, 10)).toISOString(),
    ]);
    const sunday = (h: number) => new Date(Date.UTC(2027, 2, 14, h)).toISOString();
    for (const h of [12, 18, 20]) {
      expect((await plan(sunday(h))).filter((p) => p.userId === users[0].id && p.kind === "weekly_leaderboard")).toEqual([]);
    }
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
    expect(mine.map((x) => x.kind)).toEqual(["new_kudo"]);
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

// ---------------------------------------------------------------------------------------------
// Matrice du plan §6, points 12 et 13 : heures calmes, plafond quotidien, un envoi par lot, opt-in,
// aucun indice dans le plan. Fuseau et jour civil : Africa/Abidjan, quel que soit le fuseau de la session SQL.
// ---------------------------------------------------------------------------------------------
describe("matrice 12 : aucune notification pendant les heures calmes (22 h - 7 h, Africa/Abidjan)", () => {
  it("bornes exactes : 21:59 envoie, 22:00 se tait, 06:59 se tait, 07:00 reprend ; la réservation refuse aussi la nuit", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const u = users[0];
    await subscribed([u]);
    await giveFlame(u.id, at(20));
    const day2 = (h: number, m = 0) => new Date(Date.UTC(2027, 2, 10, h, m)).toISOString();
    expect((await plan(at(21, 59))).some((p) => p.userId === u.id)).toBe(true);
    for (const now of [at(22), at(23, 30), day2(0), day2(3), day2(6, 59)]) {
      expect(await plan(now), now).toEqual([]);
      expect(await reserve(u.id, "new_kudo", "kudo:night", now), now).toBe(false);
    }
    // rien n'a été consommé par les tentatives de nuit : ni journal, ni Kudo marqué notifié
    const [{ n }] = await t.q<{ n: string }>("select count(*)::text n from push_log where user_id=$1", [u.id]);
    expect(Number(n)).toBe(0);
    const [{ k }] = await t.q<{ k: string }>("select count(*)::text k from flames where recipient_id=$1 and kind='vote' and notified_at is null", [u.id]);
    expect(Number(k)).toBe(1);
    // 07:00 : le Kudo de 20:00 (11 h plus tôt, donc encore frais) part en un seul message
    const morning = (await plan(day2(7))).filter((p) => p.userId === u.id);
    expect(morning).toHaveLength(1);
    expect(morning[0]).toMatchObject({ kind: "new_kudo", count: 1 });
    expect(await reserve(u.id, morning[0].kind, morning[0].tag, day2(7))).toBe(true);
  });

  it("le fuseau de la session SQL est sans effet : les heures calmes sont toujours celles d'Africa/Abidjan", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const u = users[0];
    await subscribed([u]);
    await giveFlame(u.id, at(9));
    await t.q("set timezone to 'Asia/Tokyo'"); // 12:00 UTC = 21:00 à Tokyo, 23:00 UTC = 08:00 à Tokyo
    try {
      expect((await plan(at(12))).some((p) => p.userId === u.id)).toBe(true);
      expect(await plan(at(23))).toEqual([]);
      expect(await reserve(u.id, "new_kudo", "kudo:tz", at(23))).toBe(false);
    } finally {
      await t.q("set timezone to 'UTC'");
    }
  });

  it("les heures calmes sont réglables (admin) et appliquées au plan comme à la réservation", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const u = users[0];
    await subscribed([u]);
    await giveFlame(u.id, at(12));
    await t.rpc("fl_admin_settings_update", { p_patch: { pushQuietStartHour: 14, pushQuietEndHour: 16 } });
    try {
      expect((await plan(at(13))).some((p) => p.userId === u.id)).toBe(true);
      expect(await plan(at(14, 30))).toEqual([]);
      expect(await reserve(u.id, "new_kudo", "kudo:cfg", at(15))).toBe(false);
      expect((await plan(at(16))).some((p) => p.userId === u.id)).toBe(true);
    } finally {
      await t.rpc("fl_admin_settings_update", { p_patch: { pushQuietStartHour: 22, pushQuietEndHour: 7 } });
    }
  });
});

describe("matrice 13 : plafond quotidien de 2 notifications, toutes catégories, jour civil Africa/Abidjan", () => {
  it("2 envois de catégories différentes remplissent la journée ; un 3e est refusé quelle que soit sa catégorie ; le lendemain repart", async () => {
    const { promo, users } = await makeCrowd(t, 5, 5);
    const u = users[0];
    await subscribed([u]);
    expect(await reserve(u.id, "new_kudo", "kudo:1", at(8))).toBe(true);
    expect(await reserve(u.id, "session_ready", "session:1", at(12))).toBe(true);
    for (const [kind, tag] of [["new_kudo", "kudo:2"], ["welcome", "welcome"], ["promo_new_members", "members:1"], ["session_ready", "session:2"]]) {
      expect(await reserve(u.id, kind, tag, at(18)), kind).toBe(false);
    }
    // à 16:00 UTC il est déjà le lendemain à Tokyo : le jour civil reste celui d'Abidjan
    await t.q("set timezone to 'Asia/Tokyo'");
    try {
      expect(await reserve(u.id, "new_kudo", "kudo:3", at(16))).toBe(false);
    } finally {
      await t.q("set timezone to 'UTC'");
    }
    // le plan est cohérent avec la réservation : un joueur au plafond n'apparaît plus
    await giveFlame(u.id, at(17));
    expect((await plan(at(19))).find((p) => p.userId === u.id)).toBeUndefined();
    // lendemain (07:00 UTC = après les heures calmes) : le compteur repart à zéro
    const next = new Date(Date.UTC(2027, 2, 10, 7, 0)).toISOString();
    expect(await reserve(u.id, "new_kudo", "kudo:4", next)).toBe(true);
    expect(promo.id).toBeTruthy();
  });

  it("aucune boucle de dispatcher toutes les 15 min pendant 48 h ne dépasse 2 messages par jour civil et par joueur", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    await subscribed(users);
    for (const u of users) {
      for (const h of [1, 7, 9, 13, 20]) await giveFlame(u.id, at(h));
      await giveFlame(u.id, new Date(Date.UTC(2027, 2, 10, 9)).toISOString());
    }
    const perDay = new Map<string, number>();
    for (let q = 0; q < 48 * 4; q++) {
      const now = new Date(Date.UTC(2027, 2, 9, 0, q * 15)).toISOString();
      for (const p of await plan(now)) {
        if (await reserve(p.userId, p.kind, p.tag, now)) {
          const key = `${p.userId}:${now.slice(0, 10)}`;
          perDay.set(key, (perDay.get(key) ?? 0) + 1);
        }
      }
    }
    expect(perDay.size).toBeGreaterThan(0);
    for (const [key, n] of perDay) expect(n, key).toBeLessThanOrEqual(2);
  });
});

describe("« Nouveau Kudo » : opt-in, un envoi par lot, aucun indice dans le message", () => {
  it("un lot de 3 Kudos = un seul élément de plan ; le même lot ne repart jamais ; un nouveau Kudo = un nouveau lot", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const u = users[0];
    await subscribed([u]);
    for (const h of [8, 9, 10]) await giveFlame(u.id, at(h));
    const items = (await plan(at(11))).filter((p) => p.userId === u.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "new_kudo", count: 3 });
    expect(items[0].tag).toMatch(/^kudo:\d+$/);
    expect(await reserve(u.id, items[0].kind, items[0].tag, at(11))).toBe(true);
    expect(await reserve(u.id, items[0].kind, items[0].tag, at(11, 30))).toBe(false); // même lot
    expect((await plan(at(15))).find((p) => p.userId === u.id)).toBeUndefined();
    await giveFlame(u.id, at(14));
    const next = (await plan(at(15))).find((p) => p.userId === u.id)!;
    expect(next).toMatchObject({ kind: "new_kudo", count: 1 });
    expect(next.tag).not.toBe(items[0].tag);
  });

  it("le plan ne porte que { userId, kind, tag, count } : ni question, ni prénom, ni identité ou indice sur le votant", async () => {
    const { users } = await makeCrowd(t, 4, 4);
    const u = users[0];
    await subscribed([u]);
    await giveFlame(u.id, at(9));
    const [it0] = (await plan(at(10))).filter((p) => p.userId === u.id);
    expect(Object.keys(it0).sort()).toEqual(["count", "kind", "tag", "userId"]);
    const voterRows = await t.q<{ voter_id: string }>("select v.voter_id from votes v join flames f on f.vote_id = v.id where f.recipient_id=$1", [u.id]);
    const json = JSON.stringify(await plan(at(10)));
    for (const v of voterRows) expect(json).not.toContain(v.voter_id);
    expect(json).not.toMatch(/hint|indice|voter|question|garçon|fille/i);
  });

  it("opt-in : abonnement sans notifications activées, ou membre en quarantaine / retiré : ni plan, ni réservation", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const [off, quarantined, removed, ok] = users;
    await subscribed([off, quarantined, removed, ok]);
    for (const u of [off, quarantined, removed, ok]) await giveFlame(u.id, at(9));
    await t.q("update profiles set notifications_enabled=false where id=$1", [off.id]);
    await t.q("update memberships set status='quarantined', quarantined_until = $2 where user_id=$1", [quarantined.id, at(23)]);
    await t.q("update memberships set status='removed', removed_reason='moderator' where user_id=$1", [removed.id]);
    const ids = (await plan(at(10))).map((p) => p.userId);
    expect(ids).toContain(ok.id);
    for (const u of [off, quarantined, removed]) {
      expect(ids).not.toContain(u.id);
      expect(await reserve(u.id, "new_kudo", `kudo:${u.id}`, at(10))).toBe(false);
    }
  });
});

describe("entretien : fin des quarantaines", () => {
  it("fl_housekeeping lève les quarantaines échues, une seule fois, avec trace dans le journal", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const target = users[0];
    for (const i of [1, 2, 3]) await t.rpc("fl_report", { p_user: users[i].id, p_kind: "not_in_promo", p_target: target.id });
    const [{ until }] = await t.q<{ until: string }>("select quarantined_until until from memberships where user_id=$1", [target.id]);
    const early = await t.rpc<{ quarantinesLifted: number }>("fl_housekeeping", { p_now: new Date(new Date(until).getTime() - 60_000).toISOString() });
    expect(early.quarantinesLifted).toBe(0);
    const late = await t.rpc<{ quarantinesLifted: number }>("fl_housekeeping", { p_now: new Date(new Date(until).getTime() + 60_000).toISOString() });
    expect(late.quarantinesLifted).toBeGreaterThanOrEqual(1);
    const [m] = await t.q<{ status: string; quarantined_until: string | null }>("select status, quarantined_until from memberships where user_id=$1", [target.id]);
    expect(m).toEqual({ status: "active", quarantined_until: null });
    const again = await t.rpc<{ quarantinesLifted: number }>("fl_housekeeping", { p_now: new Date(new Date(until).getTime() + 120_000).toISOString() });
    expect(again.quarantinesLifted).toBe(0);
    const a = await t.q<{ n: string }>("select count(*)::text n from admin_audit_log where action='quarantine_expired' and target_user_id=$1", [target.id]);
    expect(Number(a[0].n)).toBe(1);
  });
});
