import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";
import { makeCrowd } from "./helpers/seed";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

const draw = (voter: string, audience = "all", need = 4, opts: { forbid?: string[]; soft?: string[]; now?: string } = {}) =>
  t.rpc<string[]>("fl_draw", {
    p_voter: voter,
    p_audience: audience,
    p_need: need,
    p_forbid: `{${(opts.forbid ?? []).join(",")}}`,
    p_soft: `{${(opts.soft ?? []).join(",")}}`,
    p_now: opts.now,
  });
const arr = (ids: string[]) => `{${ids.join(",")}}`;

describe("tirage : exclusions", () => {
  it("4 prénoms distincts, jamais le votant", async () => {
    const { users } = await makeCrowd(t, 8, 8);
    const me = users[0];
    for (let i = 0; i < 25; i++) {
      const r = await draw(me.id);
      expect(r).toHaveLength(4);
      expect(new Set(r).size).toBe(4);
      expect(r).not.toContain(me.id);
    }
  });

  it("exclut « je ne connais pas », les blocages dans les deux sens et ceux qui ne veulent plus apparaître", async () => {
    const { users } = await makeCrowd(t, 7, 3);
    const me = users[0];
    const unknown = users[1];
    const blockedByMe = users[2];
    const blockedMe = users[3];
    const hidden = users[4];
    await t.rpc("fl_set_relation", { p_user: me.id, p_target: unknown.id, p_relation: "unknown" });
    await t.rpc("fl_block", { p_user: me.id, p_target: blockedByMe.id });
    await t.rpc("fl_block", { p_user: blockedMe.id, p_target: me.id });
    await t.q("update profiles set hidden_from_polls = true where id=$1", [hidden.id]);
    const banned = new Set([me.id, unknown.id, blockedByMe.id, blockedMe.id, hidden.id]);
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) for (const id of await draw(me.id)) seen.add(id);
    for (const id of seen) expect(banned.has(id)).toBe(false);
    // les 5 restants (10 - 5) sont bien tous servis au bout de 40 tirages
    expect(seen.size).toBe(5);
  });

  it("le blocage est symétrique : la personne bloquante ne voit jamais le bloqué non plus", async () => {
    const { users } = await makeCrowd(t, 6, 4);
    const [a, b] = users;
    await t.rpc("fl_block", { p_user: a.id, p_target: b.id });
    for (let i = 0; i < 20; i++) {
      expect(await draw(a.id)).not.toContain(b.id);
      expect(await draw(b.id)).not.toContain(a.id);
    }
  });

  // ADAPTATION (F3 : plus de ciblage par genre) : p_audience reste dans la signature (compatibilité) mais est ignoré.
  it("l'audience est ignorée : « girls » et « boys » tirent des deux genres, sans erreur", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const genders = new Map(users.map((u) => [u.id, u.gender]));
    const seen = { girls: new Set<string>(), boys: new Set<string>() };
    for (let i = 0; i < 30; i++) {
      for (const g of (await draw(users[0].id, "girls")).map((id) => genders.get(id)!)) seen.girls.add(g);
      for (const g of (await draw(users[0].id, "boys")).map((id) => genders.get(id)!)) seen.boys.add(g);
    }
    expect([...seen.girls].sort()).toEqual(["boy", "girl"]);
    expect([...seen.boys].sort()).toEqual(["boy", "girl"]);
  });

  it("respecte les prénoms écartés d'office (« forbid »)", async () => {
    const { users } = await makeCrowd(t, 5, 5);
    const forbid = users.slice(1, 4).map((u) => u.id);
    for (let i = 0; i < 15; i++) {
      const r = await draw(users[0].id, "all", 4, { forbid });
      expect(r.filter((id) => forbid.includes(id))).toEqual([]);
    }
  });

  it("pas assez de candidats : tirage incomplet (l'appelant refuse) et aucun compteur d'exposition modifié", async () => {
    const { users } = await makeCrowd(t, 2, 2);
    const before = await t.q<{ n: string }>("select coalesce(sum(shown),0)::text n from draw_counts");
    expect((await draw(users[0].id)).length).toBeLessThan(4);
    const after = await t.q<{ n: string }>("select coalesce(sum(shown),0)::text n from draw_counts");
    expect(after[0].n).toBe(before[0].n);
  });

  it("périmètre élargi : le pool n'est partagé que si les DEUX promos ont accepté (symétrie)", async () => {
    const { makePromo, joinUser } = await import("./helpers/seed");
    const etab = `Univ-${crypto.randomUUID().slice(0, 5)}`;
    const a = await makePromo(t, { etablissement: etab, filiere: "Droit", niveau: "L3", openThreshold: 2 });
    const b = await makePromo(t, { etablissement: etab, filiere: "Droit", niveau: "M1", openThreshold: 2 });
    const ua: string[] = [];
    const ub: string[] = [];
    for (let i = 0; i < 4; i++) ua.push((await joinUser(t, a.code)).id);
    for (let i = 0; i < 4; i++) ub.push((await joinUser(t, b.code)).id);
    const pool = async (u: string) => Number((await t.q<{ n: string }>("select count(*)::text n from fl_eligible($1, 'all')", [u]))[0].n);
    expect(await pool(ua[0])).toBe(3); // sa promo seulement
    await t.rpc("fl_admin_promo_update", { p_id: a.id, p_patch: { scope: "filiere" } });
    expect(await pool(ua[0])).toBe(3); // b n'a pas accepté : toujours séparé
    expect(await pool(ub[0])).toBe(3);
    await t.rpc("fl_admin_promo_update", { p_id: b.id, p_patch: { scope: "filiere" } });
    expect(await pool(ua[0])).toBe(7); // les deux ont accepté : pool commun
    expect(await pool(ub[0])).toBe(7);
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) for (const id of await draw(ua[0])) seen.add(id);
    expect([...seen].some((id) => ub.includes(id))).toBe(true);
    // une autre filière du même établissement reste exclue
    const c = await makePromo(t, { etablissement: etab, filiere: "Médecine", niveau: "L3", openThreshold: 2 });
    await t.rpc("fl_admin_promo_update", { p_id: c.id, p_patch: { scope: "filiere" } });
    for (let i = 0; i < 4; i++) await joinUser(t, c.code);
    expect(await pool(ua[0])).toBe(7);
  });
});

describe("tirage : équité", () => {
  it("avec le plancher hebdomadaire, tout le monde est montré au moins N fois", async () => {
    const { users } = await makeCrowd(t, 12, 12);
    const [{ min_draws_per_week: floor }] = await t.q<{ min_draws_per_week: number }>("select min_draws_per_week from settings");
    // 24 votants tirent chacun plusieurs fois
    const rounds = 7;
    for (let r = 0; r < rounds; r++) for (const u of users) await draw(u.id);
    const counts = await t.q<{ user_id: string; shown: number }>(
      "select user_id, shown from draw_counts where user_id = any($1::uuid[])", [arr(users.map((u) => u.id))]);
    const byUser = new Map(counts.map((c) => [c.user_id, c.shown]));
    for (const u of users) expect(byUser.get(u.id) ?? 0).toBeGreaterThanOrEqual(floor);
    expect(counts.reduce((s, c) => s + c.shown, 0)).toBe(rounds * users.length * 4);
  });

  it("sans plancher, l'équité ne s'applique plus ; avec, un membre jamais montré est servi en priorité", async () => {
    const { users } = await makeCrowd(t, 8, 8);
    const loner = users[15];
    // tout le monde a déjà atteint le plancher sauf `loner`
    await t.q(
      `insert into draw_counts (week_start, user_id, shown)
       select fl_week_start(now()), u, 99 from unnest($1::uuid[]) u`,
      [arr(users.filter((u) => u.id !== loner.id).map((u) => u.id))],
    );
    const [{ min_draws_per_week: floor }] = await t.q<{ min_draws_per_week: number }>("select min_draws_per_week from settings");
    for (let i = 0; i < floor - 1; i++) {
      const r = await draw(users[i % 14].id);
      expect(r).toContain(loner.id); // une place réservée à qui est sous le plancher
    }
  });

  it("les prénoms déjà vus ne sont pas réservés et passent après (soft)", async () => {
    const { users } = await makeCrowd(t, 8, 8);
    const me = users[0];
    const soft = users.slice(1, 9).map((u) => u.id);
    let softHits = 0;
    let total = 0;
    for (let i = 0; i < 40; i++) {
      const r = await draw(me.id, "all", 4, { soft });
      total += r.length;
      softHits += r.filter((id) => soft.includes(id)).length;
    }
    // 8 « déjà vus » (poids 0,05) contre 7 neufs (poids 1) : très rare
    expect(softHits / total).toBeLessThan(0.35);
  });
});

describe("tirage : pondération", () => {
  it("« je connais » et le lien du votant sont plus souvent servis", async () => {
    await t.rpc("fl_admin_settings_update", { p_patch: { minDrawsPerWeek: 0 } });
    try {
      const { users } = await makeCrowd(t, 10, 0);
      const me = users[0];
      const known = users[1];
      const mine = users[2];
      await t.rpc("fl_set_relation", { p_user: me.id, p_target: known.id, p_relation: "know" });
      await t.q("update memberships set referrer_id=$1, via_player_link=true where user_id=$2", [me.id, mine.id]);
      const hits = new Map<string, number>();
      for (let i = 0; i < 120; i++) for (const id of await draw(me.id, "all", 1)) hits.set(id, (hits.get(id) ?? 0) + 1);
      const others = users.slice(3).map((u) => hits.get(u.id) ?? 0);
      const avg = others.reduce((a, b) => a + b, 0) / others.length;
      expect(hits.get(known.id) ?? 0).toBeGreaterThan(avg * 1.8); // ×4
      expect(hits.get(mine.id) ?? 0).toBeGreaterThan(avg * 1.4); // ×3
    } finally {
      await t.rpc("fl_admin_settings_update", { p_patch: { minDrawsPerWeek: 8 } });
    }
  });
});
