import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildMarkdown, buildSql, loadQuestions, THEMES } from "../../supabase/seed/build-questions.mjs";
import { createTestDb, type TestDb } from "./helpers/db";

const ROOT = path.resolve(__dirname, "../..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8").replaceAll("\r\n", "\n");
const questions = loadQuestions(path.join(ROOT, "supabase/seed")) as Array<{ theme: string; audience: string; text: string }>;

// Sujets exclus par la spec : drague / amour, physique.
const BANNED = /\b(amour|amoureu\w*|couple|copain|copine|chéri\w*|crush|draguer?|séduc\w*|embrass\w*|sexy|sexe|corps|minc\w*|gros(se)?|maigr\w*|muscl\w*|poids|fesses?|poitrine|seins?|beau|belle|beauté|laid\w*|moche|canon|mignon\w*)\b/i;

describe("100 questions candidates", () => {
  it("100 questions, 20 par thème, textes uniques, toutes en audience « tous »", () => {
    expect(questions).toHaveLength(100);
    for (const theme of THEMES) expect(questions.filter((q) => q.theme === theme)).toHaveLength(20);
    expect(new Set(questions.map((q) => q.text.toLowerCase())).size).toBe(100);
    for (const q of questions) {
      expect(["all", "boys", "girls"]).toContain(q.audience);
      expect(THEMES).toContain(q.theme);
      expect(q.text.trim()).toBe(q.text);
      expect(q.text.endsWith("?")).toBe(true);
      expect(q.text.length).toBeGreaterThanOrEqual(10);
      expect(q.text.length).toBeLessThanOrEqual(120);
    }
    // Plus de question réservée à un genre (KUDO-PLAN §2) : les 100 sont ouvertes à tous.
    expect(questions.filter((q) => q.audience !== "all")).toEqual([]);
  });

  it("aucune question amoureuse ni sur le physique, aucune formulation négative", () => {
    for (const q of questions) {
      expect(q.text, q.text).not.toMatch(BANNED);
      expect(q.text, q.text).not.toMatch(/\b(le|la|les) (pire|moins|plus (nul|bête|bete|lent))\b|\bpire\b/i);
    }
  });

  it("garde la touche de nouchi demandée sans excès", () => {
    const nouchi = /(enjaill|sapé|grin\b|boss|maquis|garba|coupé-décalé|ambianceu)/i;
    const n = questions.filter((q) => nouchi.test(q.text)).length;
    expect(n).toBeGreaterThanOrEqual(8);
    expect(n).toBeLessThanOrEqual(40);
  });

  it("les fichiers générés (SQL et liste à valider) correspondent à la source JSON", () => {
    expect(read("supabase/seed/questions-candidates.sql")).toBe(buildSql(questions));
    expect(read("docs/QUESTIONS-A-VALIDER.md")).toBe(buildMarkdown(questions));
  });
});

describe("chargement des questions et seed de développement", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
  });
  let d: TestDb;
  afterAll(async () => {
    await t.close();
    if (d) await d.close();
  });

  it("le SQL insère 100 questions INACTIVES et peut être rejoué", async () => {
    await t.pg.exec(read("supabase/seed/questions-candidates.sql"));
    const rows = await t.q<{ n: string; active: string }>(
      "select count(*)::text n, count(*) filter (where active)::text active from questions where not is_system");
    expect(rows[0]).toEqual({ n: "100", active: "0" });
    await t.pg.exec(read("supabase/seed/questions-candidates.sql"));
    const again = await t.q<{ n: string }>("select count(*)::text n from questions where not is_system");
    expect(again[0].n).toBe("100");
    const byTheme = await t.q<{ theme: string; n: string }>("select theme, count(*)::text n from questions where not is_system group by theme");
    expect(Object.fromEntries(byTheme.map((r) => [r.theme, r.n]))).toEqual({ style: "20", humour: "20", ambiance: "20", ambition: "20", entraide: "20" });
  });

  it("aucune question inactive n'est jamais servie", async () => {
    const { users } = await (await import("./helpers/seed")).makeCrowd(t, 6, 6);
    const picked = await t.rpc<string[]>("fl_pick_questions", { p_voter: users[0].id, p_n: 12 });
    expect(picked).toEqual([]);
    expect((await t.rpc<{ status: string }>("fl_session_state", { p_user: users[0].id })).status).toBe("no_candidates");
  });

  // GARDE (Kudo) : dev.sql échoue hors base locale. PGlite n'a pas le secret JWT de la pile locale : on donne
  // l'accord explicite, comme le ferait un développeur sur une base jetable.
  const LOCAL_JWT = "super-secret-jwt-token-with-at-least-32-characters-long";

  it("GARDE : dev.sql échoue sans secret JWT local ni accord explicite, et n'écrit rien", async () => {
    await expect(t.pg.exec(read("supabase/seed/dev.sql"))).rejects.toThrow(/pas une base locale/);
    await t.pg.exec("set app.settings.jwt_secret = 'un-vrai-secret-de-production-xxxxxxxxxxxxxxxxxxxxxxxx'");
    try {
      await expect(t.pg.exec(read("supabase/seed/dev.sql"))).rejects.toThrow(/pas une base locale/);
    } finally {
      await t.pg.exec("reset app.settings.jwt_secret");
    }
    const [{ n }] = await t.q<{ n: string }>("select count(*)::text n from promos where etablissement = 'Université Démo'");
    expect(n).toBe("0");
  });

  it("GARDE : le secret JWT public de la pile locale suffit (sans accord explicite)", async () => {
    const t2 = await createTestDb();
    try {
      await t2.pg.exec(`set app.settings.jwt_secret = '${LOCAL_JWT}'`);
      await t2.pg.exec(read("supabase/seed/dev.sql"));
      const [{ n }] = await t2.q<{ n: string }>("select count(*)::text n from promos where etablissement = 'Université Démo'");
      expect(n).toBe("1");
    } finally {
      await t2.close();
    }
  });

  it("GARDE : même avec l'accord explicite, une base contenant de vraies données est refusée (compte non anonyme, promo réelle)", async () => {
    const real = await createTestDb();
    try {
      await real.pg.exec("set kudo.allow_demo_seed = 'on'");
      await real.q("insert into auth.users (id, email, is_anonymous) values (gen_random_uuid(), 'vrai.admin@example.test', false)");
      await expect(real.pg.exec(read("supabase/seed/dev.sql"))).rejects.toThrow(/vraies données/);
    } finally {
      await real.close();
    }
    const real2 = await createTestDb();
    try {
      await real2.pg.exec("set kudo.allow_demo_seed = 'on'");
      await real2.rpc("fl_admin_promo_create", { p_data: { etablissement: "Université Réelle", filiere: "Droit", niveau: "L3", annee: "2026-2027" } });
      await expect(real2.pg.exec(read("supabase/seed/dev.sql"))).rejects.toThrow(/vraies données/);
    } finally {
      await real2.close();
    }
  });

  it("dev.sql : promo de démonstration ouverte de 25 membres, 15 questions actives issues des candidates, flammes livrées", async () => {
    // base vierge (la base partagée ci-dessus contient des promos de test) + accord explicite de développement
    d = await createTestDb();
    await d.pg.exec("set kudo.allow_demo_seed = 'on'");
    await d.pg.exec(read("supabase/seed/questions-candidates.sql")); // même ordre que config.toml : candidates puis dev.sql
    await d.pg.exec(read("supabase/seed/dev.sql"));
    const [promo] = await d.q<{ id: string; opened_at: Date | null }>("select id, opened_at from promos where etablissement = 'Université Démo'");
    expect(promo.opened_at).not.toBeNull();
    const [{ n }] = await d.q<{ n: string }>("select count(*)::text n from memberships where promo_id=$1 and status='active'", [promo.id]);
    expect(Number(n)).toBe(25);
    const [amb] = await d.q<{ display_name: string }>(
      "select p.display_name from memberships m join profiles p on p.id = m.user_id where m.promo_id=$1 and m.role='ambassador'", [promo.id]);
    expect(amb.display_name).toBe("Awa K.");
    const [{ code }] = await d.q<{ code: string }>("select code from invites where promo_id=$1 and owner_user_id is null and revoked_at is null", [promo.id]);
    expect(code).toBe("demo2026");

    const active = await d.q<{ text: string }>("select text from questions where active and not is_system");
    expect(active).toHaveLength(15);
    const candidateTexts = new Set(questions.map((q) => q.text));
    for (const a of active) expect(candidateTexts.has(a.text), a.text).toBe(true);
    const [{ inactive }] = await d.q<{ inactive: string }>("select count(*)::text inactive from questions where not active and not is_system");
    expect(Number(inactive)).toBe(85 + 0); // les 100 candidates, dont 15 maintenant actives

    const [first] = await d.q<{ id: string }>("select id from profiles where display_name = 'Awa K.'");
    const flames = await d.rpc<{ items: unknown[] }>("fl_get_flames", { p_user: first.id });
    expect(flames.items.length).toBeGreaterThanOrEqual(6);
    const state = await d.rpc<{ status: string; total: number }>("fl_session_state", { p_user: first.id });
    expect(state.status).toBe("active");
    expect(state.total).toBe(12);
    const refs = await d.q<{ n: string }>("select count(*)::text n from memberships where referrer_id=$1 and via_player_link", [first.id]);
    expect(Number(refs[0].n)).toBeGreaterThan(5);
  });

  it("dev.sql est rejouable sans effet", async () => {
    await d.pg.exec(read("supabase/seed/dev.sql"));
    const [{ n }] = await d.q<{ n: string }>("select count(*)::text n from promos where etablissement = 'Université Démo'");
    expect(n).toBe("1");
  });
});
