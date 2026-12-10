import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Kpis } from "@/lib/contracts/types";
import { GET as getKpis } from "@/app/api/admin/kpis/route";
import { ADMIN_EMAIL, call, createApp, type TestApp } from "./helpers/app";
import { makeCrowd } from "./helpers/seed";

/**
 * Garde-fous qui relient le code à des phrases précises de `docs/SPEC.md` (audit de conformité,
 * voir « Audit SPEC » dans docs/BACKEND.md). Les comportements détaillés sont testés ailleurs
 * (sql-*.test.ts, api-*.test.ts) ; ici : les valeurs chiffrées de la SPEC et ce qui ne doit PAS exister.
 */

const ROOT = path.resolve(__dirname, "../..");
const SPEC = readFileSync(path.join(ROOT, "docs/SPEC.md"), "utf8");

function section(title: string): string {
  const start = SPEC.indexOf(`## ${title}`);
  expect(start, `section « ${title} » introuvable dans la SPEC`).toBeGreaterThanOrEqual(0);
  const rest = SPEC.slice(start + 3);
  const end = rest.search(/\n## /);
  return end === -1 ? rest : rest.slice(0, end);
}

/** « 20 % » → 0,2 ; « Moins d'1 minute » → 60 ; « 0,5 et plus » → 0,5 ; « Moins de 3 » → 3. */
function parseNumber(cell: string): number {
  const m = cell.match(/(\d+(?:[.,]\d+)?)/);
  if (!m) throw new Error(`Aucun nombre dans « ${cell} »`);
  const v = Number(m[1].replace(",", "."));
  if (cell.includes("%")) return v / 100;
  if (/minute/i.test(cell)) return v * 60;
  return v;
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

let app: TestApp;
beforeAll(async () => {
  app = await createApp();
});
afterAll(async () => {
  await app.close();
});

describe("SPEC § Indicateurs du pilote : cibles et seuils d'arrêt", () => {
  it("le tableau de la SPEC et les cibles renvoyées par GET /api/admin/kpis disent la même chose", async () => {
    const rows = section("Indicateurs du pilote")
      .split("\n")
      .filter((l) => l.startsWith("|") && !/^\|\s*(Indicateur|-)/.test(l))
      .map((l) => l.split("|").map((c) => c.trim()).filter(Boolean));
    expect(rows).toHaveLength(6);
    const admin = { id: (await app.newAuthUser()).id, googleEmail: ADMIN_EMAIL };
    const { body } = await call<Kpis>(getKpis, "GET", "/api/admin/kpis", { user: admin });
    const order = ["promosOpen", "sharersRate", "newViaSharedLinkRate", "d7Retention", "viralCoefficient", "medianSecondsClickToFirstVote"] as const;
    order.forEach((key, i) => {
      const [, target, stop] = rows[i];
      const k = body[key] as { target: number; stopBelow?: number; stopAbove?: number };
      expect(k.target, `${key} : cible`).toBe(parseNumber(target));
      expect(k.stopBelow ?? k.stopAbove, `${key} : seuil d'arrêt`).toBe(parseNumber(stop));
    });
    // « Moins de » = seuil bas, « Plus de » = seuil haut (le temps jusqu'au premier vote)
    expect(body.medianSecondsClickToFirstVote).toHaveProperty("stopAbove");
    expect(body.promosOpen).toHaveProperty("stopBelow");
  });
});

describe("SPEC § Mécanique et limites : valeurs par défaut", () => {
  it("20 inscrits, 12 questions, pause d'1 h, 7 jours, indice à 10, retrait à 3 signalements, 48 h", async () => {
    const [s] = await app.t.q<Record<string, number>>("select * from settings");
    expect(s).toMatchObject({
      open_threshold: 20, // « une promo s'ouvre à 20 inscrits (réglable) »
      questions_per_session: 12, // « Chaque session propose 12 questions »
      pause_minutes: 60, // « une pause d'1 heure (réglable) »
      widen_after_days: 7, // « Après 7 jours sous le seuil »
      min_hint_group_size: 10, // « au moins 10 inscrits de ce genre »
      reports_before_removal: 3, // « 3 signalements = retrait »
      new_account_vote_delay_hours: 48, // « un compte de moins de 48 h ne compte pas »
    });
  });

  it("un seul ambassadeur par promo : en nommer un autre remplace le premier", async () => {
    const { promo, users } = await makeCrowd(app.t, 3, 3);
    await app.t.rpc("fl_admin_set_ambassador", { p_promo: promo.id, p_user: users[0].id });
    await app.t.rpc("fl_admin_set_ambassador", { p_promo: promo.id, p_user: users[1].id });
    const roles = await app.t.q<{ user_id: string; role: string }>("select user_id, role from memberships where promo_id=$1 and role='ambassador'", [promo.id]);
    expect(roles.map((r) => r.user_id)).toEqual([users[1].id]);
  });
});

describe("SPEC § Sécurité et données personnelles : ce qui ne doit pas exister", () => {
  it("données minimales : pas de téléphone, d'adresse ni de localisation ; le profil ne contient que les champs de la SPEC", async () => {
    const cols = await app.t.q<{ table_name: string; column_name: string }>(
      "select table_name, column_name from information_schema.columns where table_schema = 'public'",
    );
    const personal = /phone|tel$|telephone|mobile|msisdn|whatsapp|e?mail|address|adresse|birth|naissance|latitude|longitude|geo/i;
    // `staff.email` : l'e-mail Google des admins (ADMIN_EMAILS), pas une donnée de joueur.
    // ADAPTATION (journal admin) : `admin_audit_log.actor_email` est l'e-mail de l'ADMIN auteur d'une action
    // (jamais celui d'un joueur) ; c'est la seule autre colonne d'e-mail autorisée.
    expect(
      cols.filter((c) => c.table_name !== "staff" && !(c.table_name === "admin_audit_log" && c.column_name === "actor_email") && personal.test(c.column_name)),
    ).toEqual([]);
    expect(cols.filter((c) => c.table_name === "profiles").map((c) => c.column_name).sort()).toEqual(
      [
        "id", "display_name", "class_nickname", "gender", "adult_confirmed_at", "photo_path", "photo_status", "photo_updated_at",
        "hidden_from_polls", "notifications_enabled", "app_installed", "visitor_id", "secured_at", "last_seen_at", "created_at",
      ].sort(),
    );
  });

  it("pas de texte libre entre joueurs : ni les votes, ni les flammes, ni les signalements n'ont de colonne de texte", async () => {
    const cols = await app.t.q<{ table_name: string; column_name: string; data_type: string }>(
      `select table_name, column_name, data_type from information_schema.columns
       where table_schema = 'public' and table_name in ('votes', 'flames', 'reports', 'relations', 'blocks')`,
    );
    const free = cols.filter((c) => /message|comment|body|note|content|description|details?$/i.test(c.column_name));
    expect(free).toEqual([]);
  });

  it("aucune route pour révéler le votant, payer, importer une liste de classe ou lire les contacts", () => {
    const routes = walk(path.join(ROOT, "src/app/api"))
      .filter((f) => f.endsWith("route.ts"))
      .map((f) => path.relative(path.join(ROOT, "src/app/api"), f).replaceAll(path.sep, "/"));
    expect(routes.length).toBeGreaterThan(20);
    expect(routes.filter((r) => /reveal|unmask|who-?voted|voter|premium|paid|payment|checkout|billing|purchase|buy|import|roster|csv|contacts/i.test(r))).toEqual([]);
  });

  it("aucune dépendance de paiement ni d'IA tierce (SPEC : gratuit, aucune IA dans le jeu en V1)", () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    const banned = /stripe|paypal|flutterwave|cinetpay|paystack|fedapay|kkiapay|paydunya|lemonsqueezy|openai|anthropic|rekognition|cloud\/vision|sightengine|clarifai|generative-ai|^ai$|^@ai-sdk\//i;
    expect(names.filter((n) => banned.test(n))).toEqual([]);
  });
});

describe("Déploiement Vercel (plan Hobby)", () => {
  it("une seule région de fonctions (Paris) et des crons Vercel au plus quotidiens", () => {
    const cfg = JSON.parse(readFileSync(path.join(ROOT, "vercel.json"), "utf8")) as { regions?: string[]; crons?: Array<{ path: string; schedule: string }> };
    expect(cfg.regions).toEqual(["cdg1"]); // Hobby : une seule région ; cdg1 = Paris, proche de Supabase eu-west-3
    expect(cfg.crons?.map((c) => c.path)).toEqual(["/api/cron/dispatch"]);
    for (const c of cfg.crons ?? []) {
      const [minute, hour, dom, month, dow] = c.schedule.split(/\s+/);
      // Hobby : « une fois par jour au plus » ; le rythme fin (15 min) est assuré par pg_cron (supabase/cron/dispatch.sql)
      expect(minute, c.schedule).toMatch(/^\d+$/);
      expect(hour, c.schedule).toMatch(/^\d+$/);
      expect([dom, month, dow], c.schedule).toEqual(["*", "*", "*"]);
    }
  });

  it("les routes lourdes (cartes PNG, dispatcher) déclarent une durée maximale compatible avec le plan Hobby (≤ 60 s)", () => {
    const apiDir = path.join(ROOT, "src/app/api");
    const durations = new Map<string, number>();
    for (const f of walk(apiDir).filter((p) => /route\.tsx?$/.test(p))) {
      const m = /export const maxDuration = (\d+)/.exec(readFileSync(f, "utf8"));
      if (m) durations.set(path.relative(apiDir, f).replaceAll(path.sep, "/"), Number(m[1]));
    }
    expect([...durations.keys()].sort()).toEqual(["cron/dispatch/route.ts", "share/flame/[id]/route.tsx", "share/promo-counter/route.tsx"]);
    for (const [file, seconds] of durations) expect(seconds, file).toBeLessThanOrEqual(60);
  });
});

describe("configuration Supabase locale (supabase/config.toml) : anti-abus et secrets", () => {
  const CONFIG = readFileSync(path.join(ROOT, "supabase/config.toml"), "utf8");
  /** Lignes `clé = valeur` d'une section `[nom]` (commentaires exclus). */
  function sectionOf(name: string): Record<string, string> {
    const lines = CONFIG.split("\n");
    const start = lines.findIndex((l) => l.trim() === `[${name}]`);
    expect(start, `section [${name}] absente de config.toml`).toBeGreaterThanOrEqual(0);
    const out: Record<string, string> = {};
    for (const raw of lines.slice(start + 1)) {
      const line = raw.trim();
      if (line.startsWith("[")) break;
      const m = line.match(/^([A-Za-z0-9_]+)\s*=\s*(.+)$/);
      if (m) out[m[1]] = m[2].trim();
    }
    return out;
  }

  it("captcha Turnstile déclaré, secret lu depuis une variable d'environnement (jamais en clair)", () => {
    const c = sectionOf("auth.captcha");
    expect(c.provider).toBe('"turnstile"');
    expect(c.secret).toBe('"env(SUPABASE_AUTH_CAPTCHA_SECRET)"');
  });

  it("aucun secret en dur : toute clé « secret / password / token / key » du fichier pointe vers env(...)", () => {
    const offenders = CONFIG.split("\n")
      .filter((l) => !l.trim().startsWith("#"))
      .map((l) => l.match(/^\s*([A-Za-z0-9_]*(?:secret|password|token|key|client_id)[A-Za-z0-9_]*)\s*=\s*"([^"]*)"/i))
      .filter((m): m is RegExpMatchArray => m !== null && !m[2].startsWith("env(") && m[2] !== "")
      .map((m) => `${m[1]} = "${m[2]}"`);
    expect(offenders).toEqual([]);
  });

  it("limite de connexions anonymes par IP relevée pour les NAT de campus, et documentée", () => {
    const r = sectionOf("auth.rate_limit");
    expect(Number(r.anonymous_users)).toBeGreaterThanOrEqual(100);
    expect(CONFIG).toMatch(/NAT de campus/);
    expect(CONFIG).toMatch(/captcha/i);
  });

  it("connexion anonyme active, bucket des photos privé, e-mail + mot de passe désactivé", () => {
    expect(sectionOf("auth").enable_anonymous_sign_ins).toBe("true");
    expect(sectionOf("storage.buckets.avatars").public).toBe("false");
    expect(sectionOf("auth.email").enable_signup).toBe("false");
  });
});
