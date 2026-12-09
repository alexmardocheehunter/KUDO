import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";
import { hoursAgo, joinUser, makePromo, type UserFixture } from "./helpers/seed";

interface Kpis {
  windowDays: number;
  promosOpen: number;
  sharersRate: number;
  newViaSharedLinkRate: number;
  d7Retention: number;
  viralCoefficient: number;
  medianSecondsClickToFirstVote: number;
  funnel: Record<string, number>;
  sampleSizes: Record<string, number>;
}

const DAY = 24;
let t: TestDb;
let promoCode: string;
let promoId: string;
const joined: Record<string, UserFixture> = {};

const kpis = (days = 28) => t.rpc<Kpis>("fl_admin_kpis", { p_days: days });
const record = (user: string | null, visitor: string | null, event: string, at: string) =>
  t.rpc("fl_record_event", { p_user: user, p_visitor: visitor, p_event: event, p_now: at });

beforeAll(async () => {
  t = await createTestDb();
  const promo = await makePromo(t, { openThreshold: 2 });
  promoCode = promo.code;
  promoId = promo.id;

  // 3 anciens (hors fenêtre de 28 jours) et 5 joueurs entrés par le lien de la promo, il y a ~10 jours
  for (const k of ["old1", "old2", "old3"]) joined[k] = await joinUser(t, promoCode, { name: `${k} Z.`, ageHours: 40 * DAY });
  for (const [i, k] of ["a", "b", "c", "d", "e"].entries()) {
    joined[k] = await joinUser(t, promoCode, { name: `Joueur${k} P.`, ageHours: 10 * DAY - i, visitor: `visitor-${k}` });
  }
  // 2 joueurs entrés par le lien PERSONNEL de « b », il y a ~9 jours
  const inv = await t.rpc<{ code: string }>("fl_get_invite", { p_user: joined.b.id });
  for (const k of ["f", "g"]) joined[k] = await joinUser(t, inv.code, { name: `Joueur${k} Q.`, ageHours: 9 * DAY, visitor: `visitor-${k}` });
});
afterAll(async () => {
  await t.close();
});

describe("indicateurs du pilote (fl_admin_kpis)", () => {
  it("part des inscriptions venues par un lien de joueur, et coefficient viral (sur tous les joueurs)", async () => {
    const k = await kpis();
    // fenêtre de 28 jours : 7 inscriptions (a..e par le lien de promo, f et g par un lien de joueur)
    expect(k.sampleSizes).toMatchObject({ playersInWindow: 7, playersTotal: 10, joinsInWindow: 7 });
    expect(k.newViaSharedLinkRate).toBeCloseTo(2 / 7, 5);
    expect(k.viralCoefficient).toBeCloseTo(2 / 10, 5);
    expect(k.windowDays).toBe(28);
  });

  it("promos ouvertes : comptées à l'instant T", async () => {
    const [{ n }] = await t.q<{ n: string }>("select count(*)::text n from promos where opened_at is not null");
    expect((await kpis()).promosOpen).toBe(Number(n));
    expect(Number(n)).toBeGreaterThanOrEqual(1);
    await makePromo(t); // une promo vide n'est pas ouverte
    expect((await kpis()).promosOpen).toBe(Number(n));
  });

  it("joueurs qui partagent : seuls comptent les joueurs inscrits dans la fenêtre, une seule fois chacun", async () => {
    await record(joined.a.id, null, "share_completed", hoursAgo(2 * DAY));
    await record(joined.a.id, null, "share_completed", hoursAgo(1 * DAY)); // même joueur : compté une fois
    await record(joined.b.id, null, "share_completed", hoursAgo(3 * DAY));
    await record(joined.old1.id, null, "share_completed", hoursAgo(1 * DAY)); // inscrit hors fenêtre : ignoré
    const k = await kpis();
    expect(k.sharersRate).toBeCloseTo(2 / 7, 5);
  });

  it("rétention à 7 jours : calculée côté serveur à la première activité à partir du 7e jour, et une seule fois", async () => {
    const before = await kpis();
    expect(before.d7Retention).toBe(0);
    expect(before.sampleSizes.d7Cohort).toBe(7);
    // c et d reviennent trop tôt (jour 2) : pas de retour J7
    for (const u of [joined.c, joined.d]) {
      const [{ created_at }] = await t.q<{ created_at: string }>("select created_at from profiles where id=$1", [u.id]);
      await t.rpc("fl_touch", { p_user: u.id, p_now: new Date(new Date(created_at).getTime() + 2 * 86_400_000).toISOString() });
    }
    expect((await kpis()).d7Retention).toBe(0);
    // a, b et f reviennent aujourd'hui (plus de 7 jours après leur inscription) ; deux passages = un seul retour
    for (const u of [joined.a, joined.b, joined.f]) {
      await t.rpc("fl_touch", { p_user: u.id });
      await t.rpc("fl_touch", { p_user: u.id });
    }
    const k = await kpis();
    expect(k.d7Retention).toBeCloseTo(3 / 7, 5);
    expect(k.funnel.return_d7).toBe(3);
  });

  it("médiane du temps entre le clic sur le lien et le premier vote", async () => {
    // a : 40 s, b : 90 s, c : 200 s -> médiane 90 s (clic = événement lié au visiteur du navigateur)
    const clicks: Array<[UserFixture, string, number]> = [[joined.a, "a", 40], [joined.b, "b", 90], [joined.c, "c", 200]];
    for (const [u, k, secs] of clicks) {
      const [{ created_at }] = await t.q<{ created_at: string }>("select created_at from profiles where id=$1", [u.id]);
      const click = new Date(new Date(created_at).getTime() - 20_000);
      await record(null, `visitor-${k}`, "invite_click", click.toISOString());
      await record(u.id, null, "first_vote", new Date(click.getTime() + secs * 1000).toISOString());
    }
    const k = await kpis();
    expect(k.medianSecondsClickToFirstVote).toBe(90);
    expect(k.sampleSizes.clickToFirstVote).toBe(3);
  });

  it("entonnoir : toutes les étapes sont présentes, chaque personne n'est comptée qu'une fois par étape", async () => {
    await record(joined.a.id, null, "install_prompt_shown", hoursAgo(DAY));
    await record(joined.a.id, null, "install_prompt_shown", hoursAgo(DAY / 2));
    await record(joined.b.id, null, "install_prompt_shown", hoursAgo(DAY));
    await record(joined.b.id, null, "install_accepted", hoursAgo(DAY));
    const k = await kpis();
    // ADAPTATION (événements d'attribution v2) : le tunnel ventile aussi les 5 nouveaux événements
    expect(Object.keys(k.funnel).sort()).toEqual([
      "account_secured", "first_vote", "install_accepted", "install_prompt_shown", "invite_click", "join",
      "notif_accepted", "notif_prompt_shown", "referral_qualified", "referral_visit", "return_d7", "session_completed",
      "share_clicked", "share_completed", "share_intent", "signup_attributed",
    ]);
    expect(k.funnel.install_prompt_shown).toBe(2);
    expect(k.funnel.install_accepted).toBe(1);
    expect(k.funnel.invite_click).toBe(3);
    expect(k.funnel.first_vote).toBe(3);
    expect(k.funnel.join).toBe(7); // les 3 anciens (hors fenêtre) ne comptent pas
  });

  it("fenêtre : 1 jour ne compte que la dernière journée ; 400 jours englobe tout le monde", async () => {
    const short = await kpis(1);
    expect(short.sampleSizes.playersInWindow).toBe(0);
    expect(short.newViaSharedLinkRate).toBe(0);
    const long = await kpis(400);
    expect(long.sampleSizes.playersInWindow).toBe(10);
  });

  it("aucun joueur : tous les indicateurs valent 0 (pas de division par zéro)", async () => {
    const empty = await createTestDb();
    try {
      const k = await empty.rpc<Kpis>("fl_admin_kpis", {});
      expect(k).toMatchObject({ promosOpen: 0, sharersRate: 0, newViaSharedLinkRate: 0, d7Retention: 0, viralCoefficient: 0, medianSecondsClickToFirstVote: 0 });
    } finally {
      await empty.close();
    }
  });

  it("référence du lien : la promo d'origine reste identifiable pour le coefficient viral", async () => {
    const [{ n }] = await t.q<{ n: string }>("select count(*)::text n from memberships where promo_id=$1 and referrer_id=$2", [promoId, joined.b.id]);
    expect(Number(n)).toBe(2);
  });
});
