import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PushPayload } from "@/lib/contracts/types";
import { DELETE as deleteSub, PUT as putSub } from "@/app/api/me/push-subscription/route";
import { GET as cronGet, POST as cronPost } from "@/app/api/cron/dispatch/route";
import { setDepsForTests } from "@/lib/server/deps";
import { runDispatch } from "@/lib/server/dispatch";
import { buildPushPayload, normalizePushKind, PUSH_KINDS } from "@/lib/server/push-messages";
import { isAllowedPushEndpoint } from "@/lib/server/push";
import { CRON_SECRET, call, createApp, type TestApp } from "./helpers/app";
import { addQuestions, makeCrowd, type UserFixture } from "./helpers/seed";

// Mardi 9 mars 2027, 12:00 UTC : hors heures calmes, pas dimanche.
const at = (h: number, min = 0) => new Date(Date.UTC(2027, 2, 9, h, min));

let app: TestApp;
let qid: string;
beforeAll(async () => {
  app = await createApp();
  [qid] = await addQuestions(app.t, 1, { prefix: "api-push" });
});
afterAll(async () => {
  await app.close();
});

const sub = (endpoint: string) => ({ endpoint, keys: { p256dh: "BPk-fake-p256dh-key-0123", auth: "fake-auth-0123" } });
const subscribe = (userId: string, endpoint: string) => call(putSub, "PUT", "/api/me/push-subscription", { user: { id: userId }, body: sub(endpoint) });

async function giveFlame(to: string, deliverAt: Date) {
  const [vote] = await app.t.q<{ id: string }>(
    `insert into votes (voter_id, candidate_id, question_id, promo_id, ranked, created_at)
     select (select user_id from memberships o where o.promo_id = m.promo_id and o.user_id <> m.user_id limit 1),
            m.user_id, $2, m.promo_id, true, $3
     from memberships m where m.user_id = $1
     returning id`,
    [to, qid, deliverAt.toISOString()],
  );
  await app.t.q("insert into flames (recipient_id, question_id, vote_id, kind, deliver_at, created_at) values ($1,$2,$3,'vote',$4,$4)", [
    to, qid, vote.id, deliverAt.toISOString(),
  ]);
}

describe("PUT/DELETE /api/me/push-subscription", () => {
  it("accepte les services push des navigateurs, refuse tout autre hôte (anti-SSRF), valide le corps", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const u = users[0].id;
    expect((await call(putSub, "PUT", "/api/me/push-subscription", { body: sub("https://fcm.googleapis.com/fcm/send/abc") })).status).toBe(401);
    expect((await subscribe(u, "https://fcm.googleapis.com/fcm/send/abc")).status).toBe(204);
    expect((await subscribe(u, "https://updates.push.services.mozilla.com/wpush/v2/abc")).status).toBe(204);
    expect((await subscribe(u, "https://web.push.apple.com/abc")).status).toBe(204);

    for (const evil of [
      "https://evil.example.com/push",
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com.evil.com/x",
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/x",
      "https://user:pw@fcm.googleapis.com/x",
    ]) {
      const r = await subscribe(u, evil);
      expect(r.status, evil).toBe(422);
    }
    const noKeys = await call(putSub, "PUT", "/api/me/push-subscription", { user: { id: u }, body: { endpoint: "https://fcm.googleapis.com/fcm/send/z" } });
    expect(noKeys.status).toBe(422);

    const [{ n }] = await app.t.q<{ n: string }>("select count(*)::text n from push_subscriptions where user_id=$1", [u]);
    expect(Number(n)).toBe(3);
    const [{ notifications_enabled }] = await app.t.q<{ notifications_enabled: boolean }>("select notifications_enabled from profiles where id=$1", [u]);
    expect(notifications_enabled).toBe(true);
  });

  it("DELETE avec endpoint retire un appareil, sans corps les retire tous et désactive les notifications", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const u = users[0].id;
    await subscribe(u, "https://fcm.googleapis.com/fcm/send/one");
    await subscribe(u, "https://fcm.googleapis.com/fcm/send/two");
    const one = await call(deleteSub, "DELETE", "/api/me/push-subscription", { user: { id: u }, body: { endpoint: "https://fcm.googleapis.com/fcm/send/one" } });
    expect(one.status).toBe(204);
    expect((await app.t.q("select 1 from push_subscriptions where user_id=$1", [u])).length).toBe(1);
    expect((await call(deleteSub, "DELETE", "/api/me/push-subscription", { user: { id: u } })).status).toBe(204);
    expect((await app.t.q("select 1 from push_subscriptions where user_id=$1", [u])).length).toBe(0);
  });

  it("l'autorisation des adresses : liste blanche + hôtes additionnels explicites", () => {
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
    expect(isAllowedPushEndpoint("https://wns2-par02p.notify.windows.com/w/?token=x")).toBe(true);
    expect(isAllowedPushEndpoint("https://push.example.org/x")).toBe(false);
    expect(isAllowedPushEndpoint("https://push.example.org/x", ["push.example.org"])).toBe(true);
    expect(isAllowedPushEndpoint("not a url")).toBe(false);
  });
});

describe("GET/POST /api/cron/dispatch", () => {
  const auth = (secret: string) => ({ headers: { authorization: `Bearer ${secret}`, origin: "" } });

  it("401 sans secret, avec un mauvais secret ou sans schéma Bearer", async () => {
    const bad: Array<Record<string, string>> = [{}, { authorization: "Bearer mauvais-secret" }, { authorization: CRON_SECRET }, { authorization: `Basic ${CRON_SECRET}` }];
    for (const headers of bad) {
      expect((await call(cronGet, "GET", "/api/cron/dispatch", { headers })).status).toBe(401);
      expect((await call(cronPost, "POST", "/api/cron/dispatch", { headers })).status).toBe(401);
    }
  });

  it("avec le bon secret : GET (Vercel) et POST (pg_cron) répondent avec le résumé, sans contrôle d'origine", async () => {
    const get = await call<Record<string, unknown>>(cronGet, "GET", "/api/cron/dispatch", auth(CRON_SECRET));
    expect(get.status).toBe(200);
    expect(get.body).toMatchObject({ pushEnabled: true, planned: expect.any(Number), sent: expect.any(Number), skipped: expect.any(Number), failed: expect.any(Number) });
    const post = await call(cronPost, "POST", "/api/cron/dispatch", auth(CRON_SECRET));
    expect(post.status).toBe(200);
  });

  it("CRON_SECRET non configuré : refuse tout, même avec un en-tête", async () => {
    const bare = await createApp({ CRON_SECRET: undefined });
    try {
      const r = await call(cronGet, "GET", "/api/cron/dispatch", { headers: { authorization: "Bearer " } });
      expect(r.status).toBe(401);
      const r2 = await call(cronGet, "GET", "/api/cron/dispatch", { headers: { authorization: "Bearer undefined" } });
      expect(r2.status).toBe(401);
    } finally {
      await bare.close();
      setDepsForTests(app.deps); // bare.close() a retiré les dépendances globales
    }
  });
});

describe("dispatcher", () => {
  async function subscribedUsers(n: number): Promise<UserFixture[]> {
    const { users } = await makeCrowd(app.t, n, n);
    for (const u of users) await subscribe(u.id, `https://fcm.googleapis.com/fcm/send/${u.id}`);
    return users;
  }
  const sentTo = (u: UserFixture) => app.push.sent.filter((s) => s.target.endpoint.endsWith(u.id));

  it("ADAPTÉ (v2) : un Kudo livré -> une notification « Kudo » générique vers /flammes, étiquette de lot ; pas de répétition", async () => {
    const users = await subscribedUsers(4);
    const u = users[0];
    await giveFlame(u.id, at(10));
    const s1 = await runDispatch(app.deps, { now: at(12) });
    expect(s1).toMatchObject({ pushEnabled: true, truncated: false });
    expect(s1.sent).toBeGreaterThanOrEqual(1);
    const mine = sentTo(u);
    expect(mine).toHaveLength(1);
    expect(mine[0].payload).toEqual({ title: "Kudo", body: "Nouveau Kudo", url: "/flammes", tag: expect.stringMatching(/^[a-z]+:\d+$/) });
    // aucun indice : ni question, ni prénom, ni nombre
    const raw = `${mine[0].payload.title} ${mine[0].payload.body}`;
    expect(raw).not.toMatch(/Question|flamme|indice/i);
    for (const other of users) expect(raw).not.toContain(other.name);
    // 30 minutes plus tard, rien de neuf : pas de second message
    await runDispatch(app.deps, { now: at(12, 30) });
    expect(sentTo(u)).toHaveLength(1);
  });

  it("un seul envoi par lot : trois Kudos livrés dans la même grille horaire = une notification", async () => {
    const users = await subscribedUsers(3);
    const u = users[0];
    await giveFlame(u.id, at(10, 5));
    await giveFlame(u.id, at(10, 20));
    await giveFlame(u.id, at(10, 40));
    await runDispatch(app.deps, { now: at(12) });
    await runDispatch(app.deps, { now: at(12, 15) });
    await runDispatch(app.deps, { now: at(13) });
    expect(sentTo(u)).toHaveLength(1);
  });

  it("opt-in : aucune notification sans abonnement actif ni après désactivation ; jamais à un membre en quarantaine", async () => {
    const { users } = await makeCrowd(app.t, 5, 5);
    const [none, optedOut, quarantined, ok] = users;
    await subscribe(optedOut.id, `https://fcm.googleapis.com/fcm/send/${optedOut.id}`);
    await call(deleteSub, "DELETE", "/api/me/push-subscription", { user: { id: optedOut.id }, body: {} });
    await subscribe(quarantined.id, `https://fcm.googleapis.com/fcm/send/${quarantined.id}`);
    await subscribe(ok.id, `https://fcm.googleapis.com/fcm/send/${ok.id}`);
    await app.t.q("update memberships set status = 'quarantined', quarantined_until = $2 where user_id = $1", [quarantined.id, at(23).toISOString()]);
    for (const u of [none, optedOut, quarantined, ok]) await giveFlame(u.id, at(10));
    app.push.sent.length = 0;
    await runDispatch(app.deps, { now: at(12) });
    expect(sentTo(none)).toHaveLength(0);
    expect(sentTo(optedOut)).toHaveLength(0);
    expect(sentTo(quarantined)).toHaveLength(0);
    expect(sentTo(ok)).toHaveLength(1);
  });

  it("matrice 12 : aucune notification en heures calmes (22 h – 7 h, Africa/Abidjan) ; envoyée dès la fin du silence ; la réservation refuse aussi", async () => {
    const users = await subscribedUsers(2);
    const u = users[0];
    await giveFlame(u.id, at(21, 30));
    app.push.sent.length = 0;
    // 22:00 (début, inclus), nuit, 06:45 : rien
    for (const [h, m] of [[22, 0], [22, 30], [23, 45], [0, 0], [3, 0], [6, 45]] as const) {
      await runDispatch(app.deps, { now: new Date(Date.UTC(2027, 2, h >= 22 ? 9 : 10, h, m)) });
    }
    expect(sentTo(u)).toHaveLength(0);
    // 07:00 (fin, exclue du silence) : le message part, une seule fois
    await runDispatch(app.deps, { now: new Date(Date.UTC(2027, 2, 10, 7, 0)) });
    await runDispatch(app.deps, { now: new Date(Date.UTC(2027, 2, 10, 7, 15)) });
    expect(sentTo(u)).toHaveLength(1);
  });

  // Dépend du bloc « push new_kudo » de l'agent DB (docs/DB-CONTRACT.md §4) : tant qu'il n'est pas livré, ce test échoue et dit pourquoi.
  it("contrat DB §4 : fl_push_reserve refuse en heures calmes ; le plan « new_kudo » porte une étiquette de lot « kudo:<epoch> » ; un seul lot notifié", async () => {
    const users = await subscribedUsers(2);
    const u = users[0];
    await giveFlame(u.id, at(21, 30));
    const reserve = (h: number, m: number, tag: string) =>
      app.t.rpc<boolean>("fl_push_reserve", { p_user: u.id, p_kind: "new_kudo", p_tag: tag, p_now: new Date(Date.UTC(2027, 2, 9, h, m)).toISOString() });
    expect(await reserve(23, 0, "kudo:1")).toBe(false); // silence 22 h – 7 h
    const plan = await app.t.rpc<Array<{ userId: string; kind: string; tag: string; count: number }>>("fl_push_plan", { p_now: new Date(Date.UTC(2027, 2, 10, 8, 0)).toISOString(), p_limit: 100 });
    const mine = plan.find((p) => p.userId === u.id);
    expect(mine?.kind).toBe("new_kudo");
    expect(mine?.tag).toMatch(/^kudo:\d+$/);
  });

  it("matrice 13 : plafond de 2 par jour (jour civil Africa/Abidjan) sur des passages toutes les 15 minutes ; le compteur repart le lendemain", async () => {
    const users = await subscribedUsers(3);
    app.push.sent.length = 0;
    for (const u of users) {
      await giveFlame(u.id, at(8));
      await giveFlame(u.id, at(12));
      await giveFlame(u.id, at(16));
    }
    for (let q = 0; q < 24 * 4; q++) await runDispatch(app.deps, { now: new Date(Date.UTC(2027, 2, 9, 0, q * 15)) });
    for (const u of users) expect(sentTo(u), u.name).toHaveLength(2);
    // le 3e lot attend le lendemain (jour civil suivant)
    for (let q = 0; q < 24 * 4; q++) await runDispatch(app.deps, { now: new Date(Date.UTC(2027, 2, 10, 0, q * 15)) });
    for (const u of users) expect(sentTo(u), u.name).toHaveLength(3);
    const perDay = await app.t.q<{ user_id: string; n: string }>(
      "select user_id, count(*)::text n from push_log where user_id::text = any($1::text[]) group by user_id, (sent_at at time zone 'Africa/Abidjan')::date",
      [`{${users.map((u) => u.id).join(",")}}`],
    );
    expect(perDay.every((r) => Number(r.n) <= 2)).toBe(true);
  });

  it("ADAPTÉ (v2) : jamais plus de 2 par jour et par joueur, même avec des Kudos à toute heure", async () => {
    const users = await subscribedUsers(3);
    app.push.sent.length = 0;
    for (const u of users) {
      await giveFlame(u.id, at(1));
      await giveFlame(u.id, at(9));
      await giveFlame(u.id, at(15));
    }
    for (let q = 0; q < 24 * 4; q++) await runDispatch(app.deps, { now: new Date(Date.UTC(2027, 2, 9, 0, q * 15)) });
    for (const u of users) {
      const n = sentTo(u).length;
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(2);
    }
  });

  it("ADAPTÉ (v2) : tous les messages possibles sont signés « Kudo », courts, sans texte libre ni nom de camarade ; plus de classement", () => {
    const allowed = [
      /^Nouveau Kudo$/,
      /^Un Kudo de bienvenue de l'équipe t'attend$/,
      /^Nouvelle session disponible$/,
      /^Ta communauté a \d+ nouveaux inscrits$/,
      /^Ta promotion est ouverte\. À toi de jouer !$/,
    ];
    expect([...PUSH_KINDS].sort()).toEqual(["new_kudo", "promo_new_members", "promo_opened", "session_ready", "welcome"]);
    for (const kind of PUSH_KINDS) {
      for (const count of [1, 3]) {
        const p: PushPayload = buildPushPayload(kind, count);
        expect(p.title).toBe("Kudo");
        expect(p.url.startsWith("/")).toBe(true);
        expect(allowed.some((re) => re.test(p.body)), p.body).toBe(true);
        expect(Object.keys(p).sort()).toEqual(["body", "tag", "title", "url"]);
        expect(p.body.length).toBeLessThanOrEqual(60);
      }
    }
    // anciennes catégories du plan : flame_delivered devient new_kudo ; weekly_leaderboard n'envoie plus rien ; inconnue = rien
    expect(normalizePushKind("flame_delivered")).toBe("new_kudo");
    expect(normalizePushKind("weekly_leaderboard")).toBeNull();
    expect(normalizePushKind("n'importe quoi")).toBeNull();
    // étiquette de lot : acceptée si sûre, remplacée sinon (jamais de contenu libre dans la notification)
    expect(buildPushPayload("new_kudo", 1, "kudo:1700000000").tag).toBe("kudo:1700000000");
    expect(buildPushPayload("new_kudo", 1, "<script>alert(1)</script>").tag).toBe("kudo-new_kudo");
  });

  it("abonnement expiré (gone) : retiré ; échec d'envoi : le message compte quand même dans le plafond", async () => {
    const users = await subscribedUsers(2);
    const [gone, flaky] = users;
    await giveFlame(gone.id, at(10));
    app.push.outcome = "gone";
    await runDispatch(app.deps, { now: at(12) });
    expect(await app.t.q("select 1 from push_subscriptions where user_id=$1", [gone.id])).toHaveLength(0);
    app.push.outcome = "error";
    await giveFlame(flaky.id, at(10));
    const s = await runDispatch(app.deps, { now: at(12, 5) });
    expect(s.failed).toBeGreaterThanOrEqual(1);
    expect(await app.t.q("select 1 from push_log where user_id=$1", [flaky.id])).toHaveLength(1);
    app.push.outcome = "ok";
  });

  it("sans clés VAPID : entretien seulement, aucun message planifié ni consommé", async () => {
    const bare = await createApp({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: undefined, VAPID_PRIVATE_KEY: undefined });
    try {
      const { users } = await makeCrowd(bare.t, 4, 4);
      await bare.t.rpc("fl_push_upsert", { p_user: users[0].id, p_endpoint: `https://fcm.googleapis.com/fcm/send/${users[0].id}`, p_p256dh: "k", p_auth: "a" });
      const s = await runDispatch(bare.deps, { now: at(12) });
      expect(s).toMatchObject({ pushEnabled: false, planned: 0, sent: 0 });
      expect(bare.push.sent).toHaveLength(0);
      expect(await bare.t.q("select 1 from push_log")).toHaveLength(0);
    } finally {
      await bare.close();
      setDepsForTests(app.deps); // bare.close() a retiré les dépendances globales
    }
  });
});
