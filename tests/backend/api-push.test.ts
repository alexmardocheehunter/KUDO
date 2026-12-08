import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PushPayload } from "@/lib/contracts/types";
import { DELETE as deleteSub, PUT as putSub } from "@/app/api/me/push-subscription/route";
import { GET as cronGet, POST as cronPost } from "@/app/api/cron/dispatch/route";
import { setDepsForTests } from "@/lib/server/deps";
import { runDispatch } from "@/lib/server/dispatch";
import { buildPushPayload, PUSH_KINDS } from "@/lib/server/push-messages";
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

  it("une flamme livrée -> une notification signée « Flamme », vers /flammes, texte exact ; pas de répétition", async () => {
    const users = await subscribedUsers(4);
    const u = users[0];
    await giveFlame(u.id, at(10));
    const s1 = await runDispatch(app.deps, { now: at(12) });
    expect(s1).toMatchObject({ pushEnabled: true, truncated: false });
    expect(s1.sent).toBeGreaterThanOrEqual(1);
    const mine = sentTo(u);
    expect(mine).toHaveLength(1);
    expect(mine[0].payload).toEqual({ title: "Flamme", body: "Tu as reçu une nouvelle flamme", url: "/flammes", tag: "flamme-flame_delivered" });
    // 30 minutes plus tard, rien de neuf : pas de second message
    await runDispatch(app.deps, { now: at(12, 30) });
    expect(sentTo(u)).toHaveLength(1);
  });

  it("jamais plus de 2 par jour et par joueur sur une journée entière de passages toutes les 15 minutes", async () => {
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

  it("tous les messages possibles sont signés Flamme, courts, sans texte libre et sans nom de camarade", () => {
    const allowed = [
      /^Tu as reçu (une nouvelle flamme|\d+ nouvelles flammes)$/,
      /^Flamme de bienvenue de l'équipe Flamme/,
      /^Nouvelle session disponible$/,
      /^Ta promo a \d+ nouveaux inscrits$/,
      /^Le classement de la semaine est sorti$/,
    ];
    for (const kind of PUSH_KINDS) {
      for (const count of [1, 3]) {
        const p: PushPayload = buildPushPayload(kind, count);
        expect(p.title).toBe("Flamme");
        expect(p.url.startsWith("/")).toBe(true);
        expect(allowed.some((re) => re.test(p.body)), p.body).toBe(true);
        expect(Object.keys(p).sort()).toEqual(["body", "tag", "title", "url"]);
      }
    }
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
