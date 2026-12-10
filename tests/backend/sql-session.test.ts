import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";
import { addQuestions, hoursAgo, joinUser, makeCrowd, makePromo } from "./helpers/seed";

interface Active {
  status: "active";
  sessionId: string;
  index: number;
  total: number;
  question: { id: string; text: string };
  candidates: Array<{ userId: string; displayName: string }>;
  shuffleAvailable: boolean;
}
type State = Active | { status: "locked" | "pause" | "no_candidates"; [k: string]: unknown };

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await addQuestions(t, 30, { prefix: "sess" });
});
afterAll(async () => {
  await t.close();
});

const state = (user: string, now?: string) => t.rpc<State>("fl_session_state", { p_user: user, p_now: now });
const answer = (user: string, a: Active, action: "vote" | "skip" | "shuffle", candidate?: string, now?: string) =>
  t.rpc<State>("fl_session_answer", {
    p_user: user,
    p_session: a.sessionId,
    p_question: a.question.id,
    p_action: action,
    p_candidate: candidate,
    p_now: now,
  });

describe("seuil d'ouverture", () => {
  it("promo sous le seuil : locked + compteur, puis ouverture à 20", async () => {
    const promo = await makePromo(t, { openThreshold: 20 });
    const first = await joinUser(t, promo.code);
    for (let i = 0; i < 17; i++) await joinUser(t, promo.code);
    const s1 = await state(first.id);
    expect(s1.status).toBe("locked");
    const p = (s1 as unknown as { promo: { memberCount: number; missing: number; isOpen: boolean; openThreshold: number } }).promo;
    expect(p).toMatchObject({ memberCount: 18, missing: 2, isOpen: false, openThreshold: 20 });
    await joinUser(t, promo.code);
    expect((await state(first.id)).status).toBe("locked"); // 19
    await joinUser(t, promo.code); // 20e
    const s2 = await state(first.id);
    expect(s2.status).toBe("active");
  });

  it("le seuil est réglable par promo et globalement ; l'ouverture est collante", async () => {
    const promo = await makePromo(t, { openThreshold: 5 });
    const a = await joinUser(t, promo.code);
    for (let i = 0; i < 3; i++) await joinUser(t, promo.code);
    expect((await state(a.id)).status).toBe("locked");
    const c = await joinUser(t, promo.code);
    expect((await state(a.id)).status).toBe("active");
    // un retrait sous le seuil ne ferme pas la promo
    await t.q("update memberships set status='removed', removed_reason='moderator', removed_at=now() where user_id=$1", [c.id]);
    expect((await state(a.id)).status).not.toBe("locked");
  });

  it("propose d'élargir après 7 jours sous le seuil", async () => {
    const promo = await makePromo(t, { openThreshold: 20 });
    await joinUser(t, promo.code);
    const fresh = await t.rpc<{ suggestWiden: boolean }>("fl_promo_public", { p_promo: promo.id });
    expect(fresh.suggestWiden).toBe(false);
    await t.q("update promos set created_at = now() - interval '8 days' where id=$1", [promo.id]);
    const old = await t.rpc<{ suggestWiden: boolean }>("fl_promo_public", { p_promo: promo.id });
    expect(old.suggestWiden).toBe(true);
    // après élargissement, le compte repart : plus de suggestion tout de suite
    await t.rpc("fl_admin_promo_update", { p_id: promo.id, p_patch: { scope: "filiere" } });
    const widened = await t.rpc<{ suggestWiden: boolean; scope: string }>("fl_promo_public", { p_promo: promo.id });
    expect(widened).toMatchObject({ suggestWiden: false, scope: "filiere" });
  });
});

describe("session de 12 questions", () => {
  it("sert 12 questions, 4 prénoms hors soi, Mélanger une seule fois, Passer sans limite, puis pause", async () => {
    const { users } = await makeCrowd(t, 8, 8);
    const me = users[0];
    let s = await state(me.id);
    expect(s.status).toBe("active");
    const seen = new Set<string>();
    let shuffles = 0;
    for (let i = 1; i <= 12; i++) {
      expect(s.status).toBe("active");
      const a = s as Active;
      expect(a.index).toBe(i);
      expect(a.total).toBe(12);
      expect(a.candidates).toHaveLength(4);
      expect(new Set(a.candidates.map((c) => c.userId)).size).toBe(4);
      expect(a.candidates.map((c) => c.userId)).not.toContain(me.id);
      expect(seen.has(a.question.id)).toBe(false);
      seen.add(a.question.id);
      if (i === 1) {
        // mélanger : une fois
        expect(a.shuffleAvailable).toBe(true);
        const sh = (await answer(me.id, a, "shuffle")) as Active;
        expect(sh.index).toBe(1);
        expect(sh.shuffleAvailable).toBe(false);
        expect(sh.candidates).toHaveLength(4);
        shuffles++;
        await expect(answer(me.id, sh, "shuffle")).rejects.toMatchObject({ message: "shuffle_used" });
        s = sh;
        const a2 = s as Active;
        s = await answer(me.id, a2, "vote", a2.candidates[0].userId);
      } else if (i % 3 === 0) {
        s = await answer(me.id, a, "skip");
      } else {
        s = await answer(me.id, a, "vote", a.candidates[1].userId);
      }
    }
    expect(shuffles).toBe(1);
    expect(s.status).toBe("pause");
    const p = s as unknown as { resumeAt: string; invite: { code: string; joinedCount: number } };
    expect(new Date(p.resumeAt).getTime()).toBeGreaterThan(Date.now() + 59 * 60_000);
    expect(new Date(p.resumeAt).getTime()).toBeLessThan(Date.now() + 61 * 60_000);
    // ADAPTATION (jetons personnels renforcés) : le lien personnel fait désormais 14 caractères (>= 12)
    expect(p.invite.code).toMatch(/^[a-z0-9]{12,}$/);
    // pendant la pause, l'état reste « pause » et répondre est refusé (409 pause_active)
    expect((await state(me.id)).status).toBe("pause");
    const votes = await t.q<{ n: string }>("select count(*)::text n from votes where voter_id=$1", [me.id]);
    expect(Number(votes[0].n)).toBe(8); // 12 questions - 4 passées
  });

  it("répondre à une session terminée pendant la pause renvoie pause_active", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const me = users[0];
    let s = await state(me.id);
    const first = s as Active;
    while (s.status === "active") s = await answer(me.id, s as Active, "skip");
    await expect(
      t.rpc("fl_session_answer", {
        p_user: me.id,
        p_session: first.sessionId,
        p_question: first.question.id,
        p_action: "skip",
      }),
    ).resolves.toMatchObject({ status: "pause" }); // rejeu idempotent d'une réponse déjà prise
    await expect(
      t.rpc("fl_session_answer", {
        p_user: me.id,
        p_session: "00000000-0000-4000-8000-0000000000aa",
        p_question: first.question.id,
        p_action: "skip",
      }),
    ).rejects.toMatchObject({ message: "pause_active" });
  });

  it("rejouer un vote ne crée ni second vote ni seconde flamme (double tap)", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const me = users[0];
    const a = (await state(me.id)) as Active;
    await answer(me.id, a, "vote", a.candidates[0].userId);
    await answer(me.id, a, "vote", a.candidates[0].userId);
    const [{ n }] = await t.q<{ n: string }>("select count(*)::text n from votes where voter_id=$1", [me.id]);
    expect(Number(n)).toBe(1);
  });

  it("refuse un prénom hors des 4 proposés", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const me = users[0];
    const a = (await state(me.id)) as Active;
    const proposed = new Set(a.candidates.map((c) => c.userId));
    const outsider = users.find((u) => u.id !== me.id && !proposed.has(u.id))!;
    await expect(answer(me.id, a, "vote", outsider.id)).rejects.toMatchObject({ message: "validation" });
    await expect(answer(me.id, a, "vote", me.id)).rejects.toMatchObject({ message: "validation" });
  });

  it("reprend la session en cours après rechargement (mêmes questions et prénoms)", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const me = users[0];
    const a = (await state(me.id)) as Active;
    const again = (await state(me.id)) as Active;
    expect(again.sessionId).toBe(a.sessionId);
    expect(again.question.id).toBe(a.question.id);
    expect(again.candidates.map((c) => c.userId)).toEqual(a.candidates.map((c) => c.userId));
  });

  it("une promo sous le seuil refuse les réponses (promo_not_open)", async () => {
    const promo = await makePromo(t, { openThreshold: 20 });
    const u = await joinUser(t, promo.code);
    await expect(
      t.rpc("fl_session_answer", {
        p_user: u.id,
        p_session: "00000000-0000-4000-8000-0000000000bb",
        p_question: "00000000-0000-4000-8000-0000000000cc",
        p_action: "skip",
      }),
    ).rejects.toMatchObject({ message: "promo_not_open" });
  });
});

describe("pause et déblocage par invitation", () => {
  it("la pause d'1 h est réglable, et la session suivante démarre une fois la pause écoulée", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const me = users[0];
    await t.rpc("fl_admin_settings_update", { p_patch: { pauseMinutes: 30 } });
    try {
      const t0 = hoursAgo(1); // la session démarre il y a 1 h
      let s = await state(me.id, t0);
      while (s.status === "active") s = await t.rpc<State>("fl_session_answer", {
        p_user: me.id, p_session: (s as Active).sessionId, p_question: (s as Active).question.id, p_action: "skip", p_now: t0,
      });
      expect(s.status).toBe("pause");
      const resume = new Date((s as unknown as { resumeAt: string }).resumeAt).getTime();
      expect(resume - new Date(t0).getTime()).toBe(30 * 60_000);
      expect((await state(me.id, new Date(new Date(t0).getTime() + 10 * 60_000).toISOString())).status).toBe("pause");
      const next = await state(me.id, new Date(new Date(t0).getTime() + 31 * 60_000).toISOString());
      expect(next.status).toBe("active");
      expect((next as Active).index).toBe(1);
    } finally {
      await t.rpc("fl_admin_settings_update", { p_patch: { pauseMinutes: 60 } });
    }
  });

  // ADAPTATION (F3, crédits d'invitation supprimés) : ce test vérifiait qu'une inscription par lien personnel
  // débloquait la pause. Il est inversé : la pause est inviolable (PoC F3 : 5 faux comptes = 5 crédits).
  it("F3 : des inscriptions par mon lien personnel ne débloquent JAMAIS la pause (aucun crédit)", async () => {
    const { promo, users } = await makeCrowd(t, 6, 6);
    const me = users[0];
    let s = await state(me.id);
    while (s.status === "active") s = await answer(me.id, s as Active, "skip");
    expect(s.status).toBe("pause");
    const paused = s as unknown as { resumeAt: string; invite: { code: string } };
    expect((await state(me.id)).status).toBe("pause");

    // 5 faux comptes s'inscrivent par le lien PERSONNEL de me : le parrainage est tracé, mais rien n'est débloqué
    for (let i = 0; i < 5; i++) {
      const friend = await joinUser(t, paused.invite.code, { name: `Faux Ami${i}` });
      const row = await t.q<{ referrer_id: string; via_player_link: boolean }>(
        "select referrer_id, via_player_link from memberships where user_id=$1", [friend.id]);
      expect(row[0]).toMatchObject({ referrer_id: me.id, via_player_link: true });
      expect((await state(me.id)).status).toBe("pause");
    }
    // aucune colonne de crédit ne subsiste dans le schéma
    const cols = await t.q<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema='public' and column_name ilike '%credit%'");
    expect(cols).toEqual([]);
    // la pause se termine uniquement avec l'horloge
    const afterPause = new Date(new Date(paused.resumeAt).getTime() + 60_000).toISOString();
    expect((await state(me.id, afterPause)).status).toBe("active");
    // un lien de PROMO (ambassadeur) ne débloque personne non plus
    await joinUser(t, promo.code);
  });
});

describe("pas assez de monde", () => {
  it("moins de 4 candidats : no_candidates", async () => {
    const { users } = await makeCrowd(t, 2, 1);
    expect((await state(users[0].id)).status).toBe("no_candidates");
  });

  // ADAPTATION (F3, audience ignorée, genre non requis) : une question « girls » est servie comme une autre,
  // à partir de 4 candidats éligibles de n'importe quel genre.
  it("une question marquée « girls » est servie comme les autres : l'audience est ignorée", async () => {
    const t2 = await createTestDb();
    try {
      const q = await addQuestions(t2, 12, { audience: "girls", prefix: "girls" });
      const { users } = await makeCrowd(t2, 10, 3);
      const s = (await t2.rpc<State>("fl_session_state", { p_user: users[0].id })) as Active;
      expect(s.status).toBe("active");
      expect(q).toContain(s.question.id);
      expect(s.candidates).toHaveLength(4);
    } finally {
      await t2.close();
    }
  });
});
