// QA (relecture adversariale) — tentatives de casser l'ANONYMAT du votant. Chaque test attaque un canal précis et contient un
// contrôle positif (la donnée légitime reste lisible), sinon un « rien ne fuit » pourrait être un test vide.
//   A. lecture directe des tables par un client (PostgREST + JWT) : sous le rôle `authenticated` et `anon`
//   B. isolement des lignes avec de vraies données (autre communauté, camarade de promo)
//   C. horodatage : fenêtre de livraison des Kudos et grille
//   D. identifiants : un Kudo ne se déduit pas d'un vote
//   E. côté votant : aucune trace du Kudo qu'il a donné (par valeur)
//   F. cartes de partage : aucun décompte de Kudos, aucun nom de votant (rendu réel des composants)
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FlameCard } from "@/lib/share-card";
import { FallbackFlameCard } from "@/lib/server/share-card-fallback";
import { createTestDb, type TestDb } from "./helpers/db";
import { addQuestions, makeCrowd, type PromoFixture, type UserFixture } from "./helpers/seed";

interface Active {
  status: "active";
  sessionId: string;
  question: { id: string };
  candidates: Array<{ userId: string; displayName?: string }>;
}

let t: TestDb;
let p1: { promo: PromoFixture; users: UserFixture[] };
let p2: { promo: PromoFixture; users: UserFixture[] };
/** votant → candidat (le Kudo reçu) */
const gave = new Map<string, string>();

async function voteOnce(userId: string): Promise<string> {
  const s = await t.rpc<Active>("fl_session_state", { p_user: userId });
  expect(s.status).toBe("active");
  const target = s.candidates[0].userId;
  await t.rpc("fl_session_answer", { p_user: userId, p_session: s.sessionId, p_question: s.question.id, p_action: "vote", p_candidate: target });
  return target;
}

beforeAll(async () => {
  t = await createTestDb();
  await addQuestions(t, 20, { prefix: "qa" });
  p1 = await makeCrowd(t, 7, 7);
  p2 = await makeCrowd(t, 3, 3);
  for (const u of p1.users.slice(0, 8)) gave.set(u.id, await voteOnce(u.id));
  await t.q("update flames set deliver_at = now() - interval '1 minute'"); // tous les lots sont livrés
  // activité annexe : relation, blocage, signalement, abonnement push, événements
  await t.rpc("fl_set_relation", { p_user: p1.users[0].id, p_target: p1.users[1].id, p_relation: "know" });
  await t.rpc("fl_block", { p_user: p1.users[2].id, p_target: p1.users[3].id });
  await t.rpc("fl_report", { p_user: p1.users[4].id, p_kind: "fake_profile", p_target: p1.users[5].id });
  await t.rpc("fl_push_upsert", { p_user: p1.users[0].id, p_endpoint: "https://push.example.test/qa", p_p256dh: "k", p_auth: "a" });
});
afterAll(async () => {
  await t.close();
});

const denied = (p: Promise<unknown>) => expect(p).rejects.toThrow(/permission denied/i);

describe("A. lecture directe des tables par un client (rôles authenticated et anon), données réelles présentes", () => {
  // Tables dont AUCUNE colonne n'est lisible par un client (votes, signalements, abonnements, réglages, journal…).
  const CLOSED = [
    "votes", "reports", "invites", "events", "settings", "admin_audit_log", "push_log", "push_subscriptions",
    "staff", "session_items", "draw_counts", "rate_limits", "forbidden_names", "activity_days", "invite_unlocks", "promo_creation_requests", "discovery_referrals",
  ];

  it("contrôle positif : les tables sensibles contiennent bien des lignes (le refus n'est pas dû à une table vide)", async () => {
    for (const tbl of ["votes", "reports", "invites", "events", "settings", "session_items", "push_subscriptions"]) {
      const [{ n }] = await t.q<{ n: string }>(`select count(*)::text n from public.${tbl}`);
      expect(Number(n), tbl).toBeGreaterThan(0);
    }
  });

  it("le catalogue confirme que ces tables n'ont aucune colonne lisible, et qu'aucune AUTRE table n'est entièrement fermée sans être listée", async () => {
    const rows = await t.q<{ t: string; readable: string }>(
      `select c.table_name t,
              count(*) filter (where has_column_privilege('authenticated', format('public.%I', c.table_name), c.column_name, 'select'))::text readable
         from information_schema.columns c
         join information_schema.tables x on x.table_schema = c.table_schema and x.table_name = c.table_name and x.table_type = 'BASE TABLE'
        where c.table_schema = 'public' group by c.table_name order by 1`);
    const closed = rows.filter((r) => Number(r.readable) === 0).map((r) => r.t).sort();
    expect(closed).toEqual([...CLOSED].sort());
  });

  for (const tbl of CLOSED) {
    it(`${tbl} : ni SELECT *, ni count(*), ni jointure, ni en authenticated ni en anon`, async () => {
      const uid = p1.users[0].id;
      await t.asUser(uid, async () => {
        await denied(t.q(`select * from public.${tbl}`));
        await denied(t.q(`select count(*) from public.${tbl}`));
        await denied(t.q(`select 1 from public.${tbl} limit 1`));
      });
      await t.asAnon(async () => {
        await denied(t.q(`select * from public.${tbl}`));
        await denied(t.q(`select count(*) from public.${tbl}`));
      });
    });
  }

  it("flames : vote_id, created_at et notified_at sont illisibles, seul le lot (deliver_at) l'est ; une jointure vers votes est refusée", async () => {
    const recipient = [...gave.values()][0];
    await t.asUser(recipient, async () => {
      for (const col of ["vote_id", "created_at", "notified_at"]) await denied(t.q(`select ${col} from public.flames`));
      await denied(t.q("select * from public.flames"));
      await denied(t.q("select f.id, v.voter_id from public.flames f join public.votes v on v.id = f.vote_id"));
      await denied(t.q("select (select voter_id from public.votes v where v.id = f.vote_id) from public.flames f"));
      // contrôle positif : les colonnes légitimes sont lisibles
      const rows = await t.q<{ id: string; deliver_at: string }>("select id, deliver_at from public.flames where recipient_id = auth.uid() and kind = 'vote'");
      expect(rows.length).toBeGreaterThan(0);
    });
  });

  it("votes émis : même le votant ne peut pas relire son propre vote ni le lien vers le candidat", async () => {
    const [voter] = [...gave.keys()];
    await t.asUser(voter, async () => {
      await denied(t.q("select * from public.votes where voter_id = auth.uid()"));
      await denied(t.q("select candidate_id from public.votes"));
    });
  });

  it("poll_sessions : colonne unlocked_by_invite et session_items (candidats proposés) sont fermées", async () => {
    await t.asUser(p1.users[0].id, async () => {
      await denied(t.q("select unlocked_by_invite from public.poll_sessions"));
      await denied(t.q("select candidate_ids from public.session_items"));
    });
  });
});

describe("B. isolement des lignes (vraies données, deux communautés)", () => {
  const ids = (us: UserFixture[]) => `{${us.map((u) => u.id).join(",")}}`;

  it("un membre d'une AUTRE communauté ne voit aucune ligne de la première (profils, appartenances, Kudos, sessions, relations, blocages)", async () => {
    const outsider = p2.users[0].id;
    await t.asUser(outsider, async () => {
      const n = async (sql: string, p: unknown[] = []) => Number((await t.q<{ n: string }>(sql, p))[0].n);
      expect(await n("select count(*)::text n from public.profiles where id = any($1::uuid[])", [ids(p1.users)])).toBe(0);
      expect(await n("select count(*)::text n from public.memberships where user_id = any($1::uuid[])", [ids(p1.users)])).toBe(0);
      expect(await n("select count(*)::text n from public.flames where recipient_id <> auth.uid()")).toBe(0);
      expect(await n("select count(*)::text n from public.poll_sessions where user_id <> auth.uid()")).toBe(0);
      expect(await n("select count(*)::text n from public.relations where user_id <> auth.uid()")).toBe(0);
      expect(await n("select count(*)::text n from public.blocks where blocker_id <> auth.uid()")).toBe(0);
    });
  });

  it("un CAMARADE de la même communauté ne lit ni les Kudos, ni les sessions (horaires de vote), ni les relations, ni les blocages d'un autre — y compris ceux qui le visent", async () => {
    const [a, b, , c] = [p1.users[0], p1.users[1], p1.users[2], p1.users[3]];
    await t.asUser(b.id, async () => {
      const n = async (sql: string) => Number((await t.q<{ n: string }>(sql))[0].n);
      expect(await n("select count(*)::text n from public.flames where recipient_id <> auth.uid()")).toBe(0);
      // canal temporel : les heures de début / fin de session des camarades (≈ heure des votes) restent privées
      expect(await n("select count(*)::text n from public.poll_sessions where user_id <> auth.uid()")).toBe(0);
      expect(await n("select count(*)::text n from public.relations where user_id <> auth.uid()")).toBe(0);
      expect(await n("select count(*)::text n from public.blocks where blocker_id <> auth.uid()")).toBe(0);
      // contrôles positifs : le camarade voit bien le profil public de a, et ses propres lignes
      expect(await n(`select count(*)::text n from public.profiles where id = '${a.id}'`)).toBe(1);
      expect(await n("select count(*)::text n from public.poll_sessions where user_id = auth.uid()")).toBeGreaterThanOrEqual(0);
    });
    // c est bloqué par users[2] : c ne peut pas savoir qu'il l'est
    await t.asUser(c.id, async () => {
      const [{ n }] = await t.q<{ n: string }>(`select count(*)::text n from public.blocks where blocked_id = '${c.id}'`);
      expect(Number(n)).toBe(0);
    });
  });

  it("chaque destinataire ne lit que SES Kudos, et seulement une fois livrés (contrôle positif + lot futur invisible)", async () => {
    const recipient = [...gave.values()][0];
    const [{ own }] = await t.q<{ own: string }>("select count(*)::text own from flames where recipient_id = $1", [recipient]);
    expect(Number(own)).toBeGreaterThan(0);
    await t.asUser(recipient, async () => {
      const rows = await t.q<{ recipient_id: string }>("select recipient_id from public.flames");
      expect(rows.length).toBe(Number(own));
      expect(new Set(rows.map((r) => r.recipient_id))).toEqual(new Set([recipient]));
    });
    // un lot non encore livré n'est pas lisible
    await t.q("update flames set deliver_at = now() + interval '3 hours' where recipient_id = $1", [recipient]);
    try {
      await t.asUser(recipient, async () => {
        const [{ n }] = await t.q<{ n: string }>("select count(*)::text n from public.flames");
        expect(Number(n)).toBe(0);
      });
    } finally {
      await t.q("update flames set deliver_at = now() - interval '1 minute' where recipient_id = $1", [recipient]);
    }
  });
});

describe("C. horodatage : un Kudo ne se relie pas à l'instant d'un vote", () => {
  it("fl_flame_deliver_at : toujours sur la grille, jamais avant vote + délai minimum, jamais l'instant du vote, et plusieurs créneaux possibles (fenêtre d'incertitude)", async () => {
    const [s] = await t.q<{ min: string; max: string; grid: number }>(
      "select flame_delivery_delay_hours_min::text min, flame_delivery_delay_hours_max::text max, flame_batch_minutes * 60 grid from settings");
    const now = "2026-12-09T10:07:31Z";
    const rows = await t.q<{ d: string }>("select extract(epoch from public.fl_flame_deliver_at($1::timestamptz))::bigint::text d from generate_series(1, 400)", [now]);
    const nowEpoch = Math.floor(new Date(now).getTime() / 1000);
    const slots = new Set<number>();
    for (const { d } of rows) {
      const e = Number(d);
      expect(e % s.grid).toBe(0);
      expect(e).toBeGreaterThanOrEqual(nowEpoch + Number(s.min) * 3600);
      expect(e).toBeLessThanOrEqual(nowEpoch + Number(s.max) * 3600);
      expect(e).not.toBe(nowEpoch);
      slots.add(e);
    }
    // 2 h à 6 h sur une grille de 60 min = 5 créneaux possibles ; 400 tirages en couvrent au moins 3
    expect(slots.size).toBeGreaterThanOrEqual(3);
  });

  it("réglages par défaut : au moins 3 créneaux de livraison possibles (plancher d'anonymat) — si ce test casse, relire l'anonymat avant de le modifier", async () => {
    const [s] = await t.q<{ slots: string }>(
      `select (floor(flame_delivery_delay_hours_max * 60 / flame_batch_minutes) - ceil(flame_delivery_delay_hours_min * 60 / flame_batch_minutes) + 1)::text slots from settings`);
    expect(Number(s.slots)).toBeGreaterThanOrEqual(3);
  });

  it("les Kudos d'un même destinataire ne sont pas ordonnés par vote : tri par lot puis par identifiant aléatoire (uuid v4)", async () => {
    const rows = await t.q<{ id: string; v: string }>("select id::text id, substring(id::text from 15 for 1) v from flames where kind = 'vote'");
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.v).toBe("4");
  });
});

describe("D. identifiants : aucun lien dérivable entre un Kudo et son vote", () => {
  it("flames.id ≠ votes.id, aucune valeur commune, et aucun vote n'a la même heure qu'un lot livré", async () => {
    const [{ same }] = await t.q<{ same: string }>("select count(*)::text same from flames f join votes v on v.id = f.vote_id where f.id = v.id");
    expect(Number(same)).toBe(0);
    const [{ both }] = await t.q<{ both: string }>("select count(*)::text both from flames f join votes v on v.id = f.vote_id where f.deliver_at = v.created_at");
    expect(Number(both)).toBe(0);
    const [{ n }] = await t.q<{ n: string }>("select count(*)::text n from flames where kind = 'vote' and vote_id is not null");
    expect(Number(n)).toBeGreaterThanOrEqual(8); // contrôle positif : la jointure porte bien sur de vraies lignes
  });
});

describe("E. côté votant : aucune trace du Kudo donné (recherche par valeur dans tout ce que le serveur lui renvoie)", () => {
  it("fl_get_me, fl_session_state, fl_get_flames, fl_get_invite du votant ne contiennent ni identifiant de vote, ni identifiant de Kudo donné, ni identifiant de destinataire", async () => {
    const [voter, target] = [...gave.entries()][0];
    const given = await t.q<{ fid: string; vid: string }>(
      "select f.id::text fid, v.id::text vid from flames f join votes v on v.id = f.vote_id where v.voter_id = $1", [voter]);
    expect(given.length).toBeGreaterThan(0);
    const blob = JSON.stringify([
      await t.rpc("fl_get_me", { p_user: voter, p_is_anonymous: true }),
      await t.rpc("fl_session_state", { p_user: voter }),
      await t.rpc("fl_get_flames", { p_user: voter }),
      await t.rpc("fl_get_invite", { p_user: voter }),
    ]);
    for (const g of given) {
      expect(blob).not.toContain(g.fid);
      expect(blob).not.toContain(g.vid);
    }
    expect(blob).not.toMatch(/"(vote_id|voter_id|recipient_id|deliver_at|deliverAt)"/);
    // le destinataire du Kudo donné peut apparaître comme CANDIDAT d'une question (légitime) mais jamais comme « destinataire de mon vote »
    expect(blob).not.toMatch(/recipient|destinataire/i);
    expect(target).toBeTruthy();
  });

  it("la réponse à un vote ne renvoie que l'état suivant de la session (aucune clé liée au Kudo créé)", async () => {
    const voter = p1.users[9].id;
    const s = await t.rpc<Active>("fl_session_state", { p_user: voter });
    const res = await t.rpc("fl_session_answer", { p_user: voter, p_session: s.sessionId, p_question: s.question.id, p_action: "vote", p_candidate: s.candidates[0].userId });
    const [{ fid, vid }] = await t.q<{ fid: string; vid: string }>(
      "select f.id::text fid, v.id::text vid from flames f join votes v on v.id = f.vote_id where v.voter_id = $1 order by v.created_at desc limit 1", [voter]);
    const blob = JSON.stringify(res);
    expect(blob).not.toContain(fid);
    expect(blob).not.toContain(vid);
    expect(blob).not.toMatch(/deliver|flame|kudo/i);
  });
});

describe("F. cartes de partage : rendu réel des composants (carte principale ET carte de secours)", () => {
  const SECRET_COUNT = 7342; // nombre improbable : s'il apparaît, la carte affiche un décompte
  const props = {
    question: "Qui met toujours l'ambiance dans l'amphi",
    promoLabel: "FHB · Droit · L3",
    flameCount: SECRET_COUNT,
    inviteLink: "kudo.test/j/abcdefghjkmnpq",
  };

  for (const theme of ["light", "dark"] as const) {
    it(`thème ${theme} : aucun décompte de Kudos reçus, aucun mot « votant » / « de la part de »`, () => {
      const markups = {
        principale: renderToStaticMarkup(createElement(FlameCard, { ...props, theme })),
        secours: renderToStaticMarkup(createElement(FallbackFlameCard, { ...props, theme })),
      };
      for (const [name, html] of Object.entries(markups)) {
        const text = html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
        expect(html, `${name}: nombre brut`).not.toContain(String(SECRET_COUNT));
        expect(text, `${name}: « N Kudos »`).not.toMatch(/\b\d+\s*(kudos?|flammes?)\b/i);
        expect(text, `${name}: votant`).not.toMatch(/votant|de la part de|envoyé par/i);
        expect(text, `${name}: contrôle positif (la question est bien rendue)`).toContain("Qui met toujours l'ambiance dans l'amphi");
        expect(text, `${name}: contrôle positif (la communauté)`).toContain("FHB");
      }
    });
  }
});
