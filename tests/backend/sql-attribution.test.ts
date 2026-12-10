// Matrice du plan §6, points 9, 14, 16 : parrainage sans contournement de la pause, attribution correcte des deux
// types de liens (personnel / communauté), sessions sans invitation. + jetons personnels, événements d'attribution
// réservés à la base, KPI de croissance et de rétention (jours civils Africa/Abidjan).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";
import { addQuestions, hoursAgo, joinUser, makeCrowd, makePromo, type UserFixture } from "./helpers/seed";

interface Active {
  status: "active";
  sessionId: string;
  question: { id: string };
  candidates: Array<{ userId: string }>;
}
type State = Active | { status: string; resumeAt?: string; invite?: { code: string } };

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await addQuestions(t, 15, { prefix: "at" });
});
afterAll(async () => {
  await t.close();
});

const visitor = () => `vis-${randomUUID()}`;
const errOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};
const state = (db: TestDb, user: string, now?: string) => db.rpc<State>("fl_session_state", { p_user: user, p_now: now });
async function finishSession(db: TestDb, user: string, now?: string) {
  let s = await state(db, user, now);
  while (s.status === "active") {
    const a = s as Active;
    s = await db.rpc<State>("fl_session_answer", {
      p_user: user, p_session: a.sessionId, p_question: a.question.id, p_action: "skip", p_now: now,
    });
  }
  return s;
}
const personalCode = async (db: TestDb, user: string) =>
  (await db.q<{ code: string }>("select code from invites where owner_user_id=$1 and revoked_at is null", [user]))[0].code;
const communityCode = async (db: TestDb, promoId: string) =>
  (await db.q<{ code: string }>("select code from invites where promo_id=$1 and owner_user_id is null and revoked_at is null", [promoId]))[0].code;
const events = (db: TestDb, event: string, user?: string) =>
  db.q<{ user_id: string | null; visitor_id: string | null; link_kind: string | null; referrer_id: string | null; invite_id: string | null }>(
    "select user_id, visitor_id, link_kind, referrer_id, invite_id from events where event=$1 and ($2::uuid is null or user_id=$2) order by created_at",
    [event, user ?? null]);

describe("jetons d'invitation personnels", () => {
  it("14 caractères d'un alphabet sans ambiguïté, uniques ; le lien de communauté garde 7 caractères", async () => {
    const { promo, users } = await makeCrowd(t, 3, 3);
    const codes = new Set<string>();
    for (const u of users) codes.add(await personalCode(t, u.id));
    expect(codes.size).toBe(6);
    for (const c of codes) expect(c).toMatch(/^[abcdefghjkmnpqrstuvwxyz23456789]{14}$/);
    expect(await communityCode(t, promo.id)).toMatch(/^[a-z0-9]{7}$/);
    // tirage direct : 300 jetons, aucun doublon, jamais de caractère ambigu (0 o 1 l i)
    const tokens = new Set<string>();
    for (let i = 0; i < 300; i++) tokens.add(await t.rpc<string>("fl_new_token"));
    expect(tokens.size).toBe(300);
    for (const tk of tokens) {
      expect(tk.length).toBeGreaterThanOrEqual(12);
      expect(tk).not.toMatch(/[01lio]/);
    }
  });

  it("un ancien code de 7 caractères reste valable (aperçu et inscription), majuscules tolérées", async () => {
    const { users } = await makeCrowd(t, 3, 3);
    const owner = users[0];
    // jeton hérité : l'ancien format (7 caractères) est simulé en réécrivant le code de l'invitation du joueur
    await t.q("update invites set code='legacy7' where owner_user_id=$1", [owner.id]);
    const v = visitor();
    const pub = await t.rpc<{ linkKind: string }>("fl_promo_by_invite", { p_code: "LEGACY7", p_visitor: v });
    expect(pub.linkKind).toBe("personal");
    const friend = await joinUser(t, "Legacy7", { visitor: v });
    const [m] = await t.q<{ referrer_id: string; via_player_link: boolean }>("select referrer_id, via_player_link from memberships where user_id=$1", [friend.id]);
    expect(m).toEqual({ referrer_id: owner.id, via_player_link: true });
  });
});

describe("matrice 14 : attribution correcte des deux liens", () => {
  it("visite : lien de communauté ou lien personnel, un seul événement par visiteur et par lien, jamais pour un robot", async () => {
    const { promo, users } = await makeCrowd(t, 3, 3);
    const owner = users[0];
    const comm = await communityCode(t, promo.id);
    const pers = await personalCode(t, owner.id);
    const v1 = visitor();
    const v2 = visitor();
    expect((await t.rpc<{ linkKind: string }>("fl_promo_by_invite", { p_code: comm, p_visitor: v1 })).linkKind).toBe("community");
    expect((await t.rpc<{ linkKind: string }>("fl_promo_by_invite", { p_code: pers, p_visitor: v2 })).linkKind).toBe("personal");
    for (let i = 0; i < 3; i++) await t.rpc("fl_promo_by_invite", { p_code: pers, p_visitor: v2 }); // rechargements
    await t.rpc("fl_promo_by_invite", { p_code: pers, p_visitor: visitor(), p_is_bot: true });
    const visits = await t.q<{ visitor_id: string; link_kind: string; referrer_id: string | null }>(
      "select visitor_id, link_kind, referrer_id from events where event='referral_visit' and promo_id=$1 order by link_kind", [promo.id]);
    expect(visits).toEqual([
      { visitor_id: v1, link_kind: "community", referrer_id: null },
      { visitor_id: v2, link_kind: "personal", referrer_id: owner.id },
    ]);
    // l'aperçu public ne divulgue ni l'identité du parrain ni son identifiant
    const pub = await t.rpc<Record<string, unknown>>("fl_promo_by_invite", { p_code: pers });
    expect(JSON.stringify(pub)).not.toContain(owner.id);
    expect(JSON.stringify(pub)).not.toContain(owner.name);
  });

  it("inscription : `signup_attributed` porte le type de lien et le parrain (personnel) ou rien (communauté)", async () => {
    const { promo, users } = await makeCrowd(t, 3, 3);
    const owner = users[0];
    const a = await joinUser(t, await communityCode(t, promo.id), { visitor: visitor() });
    const b = await joinUser(t, await personalCode(t, owner.id), { visitor: visitor() });
    expect((await events(t, "signup_attributed", a.id))[0]).toMatchObject({ link_kind: "community", referrer_id: null });
    expect((await events(t, "signup_attributed", b.id))[0]).toMatchObject({ link_kind: "personal", referrer_id: owner.id });
    const rows = await t.q<{ user_id: string; referrer_id: string | null; via_player_link: boolean }>(
      "select user_id, referrer_id, via_player_link from memberships where user_id = any($1::uuid[]) order by via_player_link", [`{${a.id},${b.id}}`]);
    expect(rows.find((r) => r.user_id === a.id)).toMatchObject({ referrer_id: null, via_player_link: false });
    expect(rows.find((r) => r.user_id === b.id)).toMatchObject({ referrer_id: owner.id, via_player_link: true });
  });

  it("`signup_attributed`, `session_completed` et `referral_qualified` ne s'écrivent pas depuis un client", async () => {
    const { users } = await makeCrowd(t, 3, 3);
    for (const ev of ["signup_attributed", "session_completed", "referral_qualified"]) {
      expect(await errOf(t.rpc("fl_record_event", { p_user: users[0].id, p_visitor: null, p_event: ev, p_link_kind: "personal", p_referrer: users[1].id })), ev).toBe("validation");
    }
    expect(await errOf(t.rpc("fl_record_event", { p_user: users[0].id, p_visitor: null, p_event: "share_intent", p_link_kind: "mauvais" }))).toBe("validation");
    await t.rpc("fl_record_event", { p_user: users[0].id, p_visitor: null, p_event: "share_intent", p_link_kind: "personal", p_referrer: users[0].id });
    expect((await events(t, "share_intent", users[0].id))[0]).toMatchObject({ link_kind: "personal", referrer_id: users[0].id });
  });

  it("parrainage qualifié = le filleul termine sa première session ; rien avant, une seule fois, rattaché au bon lien", async () => {
    const { promo, users } = await makeCrowd(t, 4, 4);
    const owner = users[0];
    const fPers = await joinUser(t, await personalCode(t, owner.id), { visitor: visitor() });
    const fComm = await joinUser(t, await communityCode(t, promo.id), { visitor: visitor() });
    expect(await events(t, "referral_qualified")).toEqual(expect.not.arrayContaining([expect.objectContaining({ user_id: fPers.id })]));
    expect((await events(t, "referral_qualified", fPers.id))).toHaveLength(0);
    await finishSession(t, fPers.id);
    await finishSession(t, fComm.id);
    expect((await events(t, "referral_qualified", fPers.id))).toEqual([
      expect.objectContaining({ user_id: fPers.id, link_kind: "personal", referrer_id: owner.id }),
    ]);
    expect((await events(t, "referral_qualified", fComm.id))).toEqual([
      expect.objectContaining({ user_id: fComm.id, link_kind: "community", referrer_id: null }),
    ]);
    // une seconde session ne requalifie pas
    await state(t, fPers.id, new Date(Date.now() + 3 * 3_600_000).toISOString());
    expect((await events(t, "referral_qualified", fPers.id))).toHaveLength(1);
    expect((await events(t, "session_completed", fPers.id))).toHaveLength(1);
  });

  it("la fin de la 1re session, jouée en VOTANT, écrit `session_completed` (une seule fois par joueur) et en fait découler `referral_qualified`", async () => {
    const { promo } = await makeCrowd(t, 5, 5);
    const friend = await joinUser(t, await communityCode(t, promo.id), { visitor: visitor() });
    const answerAll = async (now?: string, stopBefore = 0) => {
      let s = await state(t, friend.id, now);
      const left = stopBefore;
      while (s.status === "active") {
        const a = s as Active;
        if (left > 0 && (await t.q<{ n: string }>("select count(*)::text n from session_items where session_id=$1 and outcome is null", [a.sessionId]))[0].n === String(left)) return s;
        s = await t.rpc<State>("fl_session_answer", {
          p_user: friend.id, p_session: a.sessionId, p_question: a.question.id, p_action: "vote", p_candidate: a.candidates[0].userId, p_now: now,
        });
      }
      return s;
    };
    // session non terminée (il reste une question) : aucun événement
    const open = await answerAll(undefined, 1);
    expect(open.status).toBe("active");
    expect(await events(t, "session_completed", friend.id)).toHaveLength(0);
    expect(await events(t, "referral_qualified", friend.id)).toHaveLength(0);
    // dernière réponse : la session se termine
    const done = await answerAll();
    expect(done.status).toBe("pause");
    expect(await events(t, "session_completed", friend.id)).toHaveLength(1);
    expect(await events(t, "referral_qualified", friend.id)).toEqual([expect.objectContaining({ link_kind: "community", referrer_id: null })]);
    const votes = await t.q<{ n: string }>("select count(*)::text n from votes where voter_id=$1", [friend.id]);
    expect(Number(votes[0].n)).toBe(12);
    // une 2e session terminée plus tard n'ajoute aucun événement (unique par joueur)
    const later = new Date(Date.now() + 3 * 3_600_000).toISOString();
    await answerAll(later);
    expect(await events(t, "session_completed", friend.id)).toHaveLength(1);
    expect(await events(t, "referral_qualified", friend.id)).toHaveLength(1);
    expect((await t.q<{ n: string }>("select count(*)::text n from poll_sessions where user_id=$1 and finished_at is not null", [friend.id]))[0].n).toBe("2");
  });

  it("anti-fraude : pas de qualification sans visiteur, ni si le parrain est en quarantaine, ni pour un doublon d'appareil", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const owner = users[0];
    const code = await personalCode(t, owner.id);
    // 1. aucun identifiant de visiteur : tracé mais jamais qualifié
    const noVisitor = await joinUser(t, code);
    await finishSession(t, noVisitor.id);
    expect((await events(t, "session_completed", noVisitor.id))).toHaveLength(1);
    expect((await events(t, "referral_qualified", noVisitor.id))).toHaveLength(0);
    // 2. parrain en quarantaine au moment où le filleul termine sa session
    const late = await joinUser(t, code, { visitor: visitor() });
    for (const i of [1, 2, 3]) await t.rpc("fl_report", { p_user: users[i].id, p_kind: "fake_profile", p_target: owner.id });
    expect((await t.q<{ status: string }>("select status from memberships where user_id=$1", [owner.id]))[0].status).toBe("quarantined");
    await finishSession(t, late.id);
    expect((await events(t, "referral_qualified", late.id))).toHaveLength(0);
    // 3. un même appareil ne peut pas créer un second compte, donc ne peut pas se parrainer lui-même
    const v = visitor();
    await joinUser(t, await personalCode(t, users[4].id), { visitor: v });
    expect(await errOf(joinUser(t, await personalCode(t, users[5].id), { visitor: v }))).toBe("conflict");
    await t.q("update profiles set visitor_id='vis-owner-device' where id=$1", [users[5].id]);
    expect(await errOf(joinUser(t, await personalCode(t, users[5].id), { visitor: "vis-owner-device" }))).toBe("conflict");
    // 4. l'index unique rend impossible deux qualifications pour un même visiteur
    await expect(
      t.q("insert into events (event, user_id, visitor_id, link_kind) values ('referral_qualified', $1, $2, 'community'), ('referral_qualified', $3, $2, 'community')",
        [users[2].id, "vis-dup", users[3].id]),
    ).rejects.toThrow(/duplicate|unique/i);
  });

  it("un membre retiré ou un lien révoqué : pas de parrain (l'inscription reste possible via le lien de communauté)", async () => {
    const { promo, users } = await makeCrowd(t, 4, 4);
    const gone = users[0];
    await t.q("update memberships set status='removed', removed_reason='moderator' where user_id=$1", [gone.id]);
    const friend = await joinUser(t, await personalCode(t, gone.id), { visitor: visitor() });
    const [m] = await t.q<{ referrer_id: string | null; via_player_link: boolean }>("select referrer_id, via_player_link from memberships where user_id=$1", [friend.id]);
    expect(m).toEqual({ referrer_id: null, via_player_link: false });
    await finishSession(t, friend.id);
    expect((await events(t, "referral_qualified", friend.id))).toEqual([
      expect.objectContaining({ link_kind: "community", referrer_id: null }),
    ]);
    expect(promo.id).toBeTruthy();
  });
});

describe("matrice 9 : parrainage multiplié sans contournement de la pause", () => {
  it("10 filleuls, dont des parrainages qualifiés, une ancienne ligne de crédit en base : la pause tient jusqu'à l'horloge", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const me = users[0];
    const s = await finishSession(t, me.id);
    expect(s.status).toBe("pause");
    const code = await personalCode(t, me.id);
    for (let i = 0; i < 10; i++) {
      const f = await joinUser(t, code, { visitor: visitor() });
      if (i < 4) await finishSession(t, f.id); // qualifiés : ils valident leur première session
    }
    expect((await events(t, "referral_qualified")).filter((e) => e.referrer_id === me.id)).toHaveLength(4);
    // l'ancienne table de crédits (jamais supprimée) ne pilote plus rien : une ligne non consommée ne débloque pas
    const [{ promo_id }] = await t.q<{ promo_id: string }>("select promo_id from memberships where user_id=$1", [me.id]);
    const cols = await t.q<{ column_name: string }>("select column_name from information_schema.columns where table_schema='public' and table_name='invite_unlocks'");
    if (cols.length > 0) {
      const names = cols.map((c) => c.column_name);
      const friend = (await t.q<{ user_id: string }>("select user_id from memberships where referrer_id=$1 limit 1", [me.id]))[0].user_id;
      const row: Record<string, unknown> = {};
      if (names.includes("owner_id")) row.owner_id = me.id;
      if (names.includes("referrer_id")) row.referrer_id = me.id;
      if (names.includes("user_id")) row.user_id = me.id;
      if (names.includes("referee_id")) row.referee_id = friend;
      if (names.includes("invitee_id")) row.invitee_id = friend;
      if (names.includes("promo_id")) row.promo_id = promo_id;
      const keys = Object.keys(row);
      await t.q(`insert into invite_unlocks (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) on conflict do nothing`, keys.map((k) => row[k]))
        .catch(() => undefined);
    }
    for (let i = 0; i < 3; i++) expect((await state(t, me.id)).status).toBe("pause");
    // répondre sans session valide : refusé, la pause n'est pas contournable par l'API de réponse
    expect(await errOf(t.rpc("fl_session_answer", {
      p_user: me.id, p_session: randomUUID(), p_question: randomUUID(), p_action: "skip" }))).not.toBeNull();
    const resume = (await state(t, me.id)) as { resumeAt: string };
    const before = new Date(new Date(resume.resumeAt).getTime() - 60_000).toISOString();
    const after = new Date(new Date(resume.resumeAt).getTime() + 60_000).toISOString();
    expect((await state(t, me.id, before)).status).toBe("pause");
    expect((await state(t, me.id, after)).status).toBe("active");
  });
});

describe("matrice 16 : les sessions n'exigent aucune invitation", () => {
  it("un joueur sans aucun filleul enchaîne les sessions au rythme de la pause ; aucune session « débloquée par invitation »", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const me = users[0];
    const t0 = hoursAgo(6);
    let now = new Date(t0).getTime();
    for (let round = 0; round < 3; round++) {
      const s = await finishSession(t, me.id, new Date(now).toISOString());
      expect(s.status).toBe("pause");
      const resume = new Date((s as { resumeAt: string }).resumeAt).getTime();
      expect(resume).toBeGreaterThan(now);
      now = resume + 60_000;
      const next = await state(t, me.id, new Date(now).toISOString());
      expect(next.status).toBe("active");
      // on termine cette session au tour suivant : on la laisse ouverte pour le tour d'après via skip
      const a = next as Active;
      await t.rpc("fl_session_answer", { p_user: me.id, p_session: a.sessionId, p_question: a.question.id, p_action: "skip", p_now: new Date(now).toISOString() });
      // finir le reste
      await finishSession(t, me.id, new Date(now).toISOString());
      const lst = await t.q<{ finished_at: string }>("select finished_at from poll_sessions where user_id=$1 order by finished_at desc limit 1", [me.id]);
      now = new Date(lst[0].finished_at).getTime() + 61 * 60_000;
    }
    const sess = await t.q<{ n: string; u: string }>(
      "select count(*)::text n, count(*) filter (where unlocked_by_invite)::text u from poll_sessions where user_id=$1", [me.id]);
    expect(Number(sess[0].n)).toBeGreaterThanOrEqual(4);
    expect(sess[0].u).toBe("0");
    expect((await t.q("select 1 from memberships where referrer_id=$1", [me.id])).length).toBe(0);
  });
});

describe("KPI de croissance : parrainages activés / utilisateurs actifs", () => {
  let k: TestDb;
  beforeAll(async () => {
    k = await createTestDb();
    await addQuestions(k, 15, { prefix: "kg" });
  });
  afterAll(async () => {
    await k.close();
  });

  it("aucune donnée : tous les compteurs à 0, pas de division par zéro", async () => {
    const g = (await k.rpc<{ growth: Record<string, unknown> }>("fl_admin_kpis")).growth;
    expect(g).toMatchObject({ activeUsers: 0, activatedReferrals: 0, activationRate: 0, shareIntents: 0 });
  });

  it("scénario complet : visites, inscriptions et parrainages activés ventilés par type de lien", async () => {
    const { promo, users } = await makeCrowd(k, 4, 4); // 8 inscriptions via le lien de communauté
    const comm = await communityCode(k, promo.id);
    const pers = await personalCode(k, users[0].id);
    // visites (dont un rechargement et un robot : ignorés)
    for (const v of ["vis-1", "vis-2", "vis-3"]) await k.rpc("fl_promo_by_invite", { p_code: comm, p_visitor: v });
    for (const v of ["vis-4", "vis-5"]) await k.rpc("fl_promo_by_invite", { p_code: pers, p_visitor: v });
    await k.rpc("fl_promo_by_invite", { p_code: comm, p_visitor: "vis-1" });
    await k.rpc("fl_promo_by_invite", { p_code: comm, p_visitor: "vis-bot", p_is_bot: true });
    // inscriptions et activations
    const r1 = await joinUser(k, pers, { visitor: "vis-4" });
    const r2 = await joinUser(k, comm, { visitor: "vis-1" });
    await joinUser(k, pers); // sans visiteur : inscrit mais jamais qualifié
    await joinUser(k, pers, { visitor: "vis-5" }); // n'a rien fait
    await finishSession(k, r1.id);
    await finishSession(k, r2.id);
    // intentions de partage
    for (let i = 0; i < 3; i++) await k.rpc("fl_record_event", { p_user: users[0].id, p_visitor: null, p_event: "share_intent", p_link_kind: "personal", p_referrer: users[0].id });
    // actions significatives de membres déjà là : un vote, un Kudo consulté
    const s = (await state(k, users[1].id)) as Active;
    await k.rpc("fl_session_answer", { p_user: users[1].id, p_session: s.sessionId, p_question: s.question.id, p_action: "vote", p_candidate: s.candidates[0].userId });
    const [welcome] = await k.q<{ id: string }>("select id from flames where recipient_id=$1 and kind='welcome'", [users[2].id]);
    await k.rpc("fl_flame_seen", { p_user: users[2].id, p_flame: welcome.id });

    const g = (await k.rpc<{ growth: Record<string, unknown> }>("fl_admin_kpis")).growth;
    const full = await k.rpc<{ funnel: Record<string, number> }>("fl_admin_kpis");
    // le tunnel ventile les 5 événements v2 (nombre de personnes / visiteurs distincts dans la fenêtre)
    expect(full.funnel).toMatchObject({
      share_intent: 1, // 3 clics d'une même personne
      referral_visit: 5, // vis-1 à vis-5 (un rechargement et un robot ignorés)
      signup_attributed: 12, // 8 membres + 4 filleuls
      session_completed: 2, // les deux filleuls qui ont fini leur session
      referral_qualified: 2,
    });
    expect(g).toEqual({
      activeUsers: 4, // r1 et r2 (sessions terminées), users[1] (vote), users[2] (Kudo consulté)
      activatedReferrals: 2,
      activationRate: 0.5,
      shareIntents: 3,
      personal: { visits: 2, signupsAttributed: 3, activated: 1 },
      community: { visits: 3, signupsAttributed: 9, activated: 1 },
    });
  });
});

describe("KPI de rétention : D7 strict et D7 à D13, jours civils Africa/Abidjan", () => {
  it("action significative = vote, session terminée ou Kudo consulté ; cohortes aux périodes écoulées seulement", async () => {
    const r = await createTestDb();
    try {
      await addQuestions(r, 3, { prefix: "rt" });
      const [qid] = await r.q<{ id: string }>("select id from questions limit 1");
      const promo = await makePromo(r, { openThreshold: 2 });
      const target = await joinUser(r, promo.code, { ageHours: 30 * 24 });
      const midnight = (d: Date, plus = 0) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + plus);
      const at = (ms: number) => new Date(ms).toISOString();

      // cohorte principale : inscrits il y a 20 jours ; D7 = (jour d'inscription + 7)
      const cohortAge = 20 * 24;
      const sd = new Date(Date.now() - cohortAge * 3_600_000);
      const mk = () => joinUser(r, promo.code, { ageHours: cohortAge });
      const vote = (u: UserFixture, ms: number) =>
        r.q("insert into votes (voter_id, candidate_id, question_id, promo_id, ranked, created_at) values ($1,$2,$3,$4,true,$5)", [u.id, target.id, qid.id, promo.id, at(ms)]);
      const finished = (u: UserFixture, ms: number) =>
        r.q("insert into poll_sessions (user_id, promo_id, total, started_at, finished_at) values ($1,$2,12,$3,$3)", [u.id, promo.id, at(ms)]);
      const seen = (u: UserFixture, ms: number) =>
        r.q("update flames set seen_at=$2 where recipient_id=$1 and kind='welcome'", [u.id, at(ms)]);
      const H = 3_600_000;

      const ks: UserFixture[] = [];
      for (let i = 0; i < 9; i++) ks.push(await mk()); // séquentiel : une seule connexion PGlite
      const [k1, k2, k3, k4, k5, k6, k7, k8, k9] = ks;
      await vote(k1, midnight(sd, 7) + 5 * H); // J7 exact (vote)            -> strict + plage
      await finished(k2, midnight(sd, 9) + 5 * H); // J9 (session terminée)  -> plage seulement
      await seen(k3, midnight(sd, 7) + 9 * H); // J7 (Kudo consulté)         -> strict + plage
      // k4 : aucune activité
      await vote(k5, midnight(sd, 3) + 5 * H); // J3 seulement               -> aucun
      await vote(k6, midnight(sd, 14) + 5 * H); // J14, hors plage 7-13      -> aucun
      await vote(k7, midnight(sd, 13) + 23 * H + 59 * 60_000); // J13 23:59   -> plage seulement
      await vote(k8, midnight(sd, 7) - 1000); // J6 23:59:59 : la veille     -> aucun
      await vote(k9, midnight(sd, 7)); // J7 00:00:00 pile                   -> strict + plage
      expect([k4.id, k5.id, k6.id, k7.id, k8.id].length).toBe(5);

      // cohorte dont J7 est écoulé mais pas J13 : inscrite il y a 8 jours, sans activité
      await joinUser(r, promo.code, { ageHours: 8 * 24 });
      // cohorte trop récente (période non écoulée) : ne compte nulle part
      await joinUser(r, promo.code, { ageHours: 5 * 24 });

      const kp = await r.rpc<{ retention: { timezone: string; d7Strict: Record<string, number>; d7to13: Record<string, number> } }>("fl_admin_kpis", { p_days: 28 });
      expect(kp.retention.timezone).toBe("Africa/Abidjan");
      // strict : 9 (cohorte J-20) + 1 (J-8) = 10 inscrits dont J7 écoulé ; retenus k1, k3, k9
      expect(kp.retention.d7Strict).toEqual({ cohort: 10, retained: 3, rate: 0.3 });
      // plage : 9 inscrits dont J13 écoulé ; retenus k1, k2, k3, k7, k9
      expect(kp.retention.d7to13).toEqual({ cohort: 9, retained: 5, rate: 0.5556 });
    } finally {
      await r.close();
    }
  });
});
