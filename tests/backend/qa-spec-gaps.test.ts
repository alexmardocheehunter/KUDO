// QA — trous de la matrice du plan §6 et défauts trouvés à la relecture adversariale.
//   9  : une VRAIE ligne de crédit d'invitation (l'ancien test l'insérait avec une requête qui échouait en silence)
//   c  : TOUTES les routes /api/admin/** refusent un visiteur, un joueur, un compte anonyme portant l'e-mail admin, et
//        (hors liste blanche documentée) un ambassadeur — parcours exhaustif des fichiers route.ts, donc une nouvelle route
//        oubliée est détectée
//   f  : limites de fréquence et communauté derrière une même IP (plan §2 « Renforcement »)
//   x  : garde-fous du dépôt (secrets en clair, variables NEXT_PUBLIC_*)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as byInvite } from "@/app/api/promos/by-invite/[code]/route";
import { POST as joinRoute } from "@/app/api/join/route";
import { POST as answerRoute } from "@/app/api/session/answer/route";
import { GET as getKpis } from "@/app/api/admin/kpis/route";
import { ADMIN_EMAIL, call, createApp, type TestApp } from "./helpers/app";
import { createTestDb, type TestDb } from "./helpers/db";
import { addQuestions, makeCrowd, makePromo } from "./helpers/seed";

const ROOT = path.resolve(__dirname, "../..");

// ─── 9 ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("matrice 9 (renforcée) : le parrainage ne contourne jamais la pause de 60 minutes, même avec de VRAIES lignes de crédit", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    await addQuestions(t, 15, { prefix: "qa9" });
  });
  afterAll(async () => {
    await t.close();
  });

  type St = { status: string; sessionId?: string; question?: { id: string }; resumeAt?: string };
  const state = (u: string, now?: string) => t.rpc<St>("fl_session_state", { p_user: u, p_now: now });
  async function finish(u: string): Promise<St> {
    let s = await state(u);
    while (s.status === "active") {
      s = await t.rpc<St>("fl_session_answer", { p_user: u, p_session: s.sessionId, p_question: s.question!.id, p_action: "skip" });
    }
    return s;
  }

  it("6 crédits non consommés (referrer_id, joined_user_id) bien insérés : la pause tient, aucun crédit consommé, aucune session « débloquée »", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const me = users[0];
    expect((await finish(me.id)).status).toBe("pause");

    // la table historique `invite_unlocks` est conservée : on y met réellement 6 crédits (l'ancien test les perdait en silence)
    for (const friend of users.slice(1, 7)) {
      await t.q("insert into invite_unlocks (referrer_id, joined_user_id) values ($1, $2)", [me.id, friend.id]);
    }
    const [{ n }] = await t.q<{ n: string }>("select count(*)::text n from invite_unlocks where referrer_id = $1 and consumed_at is null", [me.id]);
    expect(Number(n)).toBe(6); // contrôle positif : les crédits existent vraiment

    for (let i = 0; i < 3; i++) expect((await state(me.id)).status).toBe("pause");
    const [{ left }] = await t.q<{ left: string }>("select count(*)::text left from invite_unlocks where referrer_id = $1 and consumed_at is null", [me.id]);
    expect(Number(left)).toBe(6); // rien n'a été consommé
    const [{ u }] = await t.q<{ u: string }>("select count(*) filter (where unlocked_by_invite)::text u from poll_sessions where user_id = $1", [me.id]);
    expect(Number(u)).toBe(0);
  });

  it("la pause dure EXACTEMENT le réglage (60 min) : 59 min 59 s = pause, 60 min = reprise ; le réglage par défaut est 60", async () => {
    const { users } = await makeCrowd(t, 6, 6);
    const me = users[0];
    const [{ pm }] = await t.q<{ pm: number }>("select pause_minutes pm from settings");
    expect(pm).toBe(60);
    const paused = await finish(me.id);
    const [{ f }] = await t.q<{ f: string }>("select extract(epoch from max(finished_at))::bigint::text f from poll_sessions where user_id = $1", [me.id]);
    const finished = Number(f) * 1000;
    expect(new Date(paused.resumeAt!).getTime() - finished).toBeLessThanOrEqual(60 * 60_000 + 1000);
    expect(new Date(paused.resumeAt!).getTime() - finished).toBeGreaterThanOrEqual(60 * 60_000 - 1000);
    expect((await state(me.id, new Date(finished + 59 * 60_000 + 59_000).toISOString())).status).toBe("pause");
    expect((await state(me.id, new Date(finished + 60 * 60_000 + 2_000).toISOString())).status).toBe("active");
  });

  it("aucune fonction ne lit ni n'écrit plus `invite_unlocks` (code actif des fonctions, hors commentaires)", async () => {
    const rows = await t.q<{ name: string }>(
      `select p.proname name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public','app_private') and p.prosrc ~* 'invite_unlocks'`);
    // fl_get_flames etc. n'y touchent pas ; l'unique référence tolérée est un commentaire
    for (const { name } of rows) {
      const [{ src }] = await t.q<{ src: string }>("select prosrc src from pg_proc where proname = $1 limit 1", [name]);
      const code = src.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
      expect(code, `fonction ${name}`).not.toMatch(/invite_unlocks/i);
    }
  });
});

// ─── c ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const adminModules = import.meta.glob("../../src/app/api/admin/**/route.ts", { eager: true }) as Record<string, Record<string, unknown>>;

/**
 * Routes gardées par `requireModerator` (admin OU ambassadeur de la communauté visée) : liste « Ma communauté », membres,
 * élargissement de portée, lecture / création du lien de SA communauté. Liste relevée dans le code ; tout le reste est `requireAdmin`.
 */
const AMBASSADOR_MAY = new Set([
  "GET /api/admin/promos", "GET /api/admin/promos/[id]/members", "PATCH /api/admin/promos/[id]", "POST /api/admin/promos/[id]/invite-link",
]);

describe("c. /api/admin/** : refus systématique d'un visiteur, d'un joueur, d'un compte anonyme à e-mail admin, et d'un ambassadeur hors périmètre", () => {
  let app: TestApp;
  let player = "";
  let ambassador = "";
  let ownPromo = "";
  let otherPromo = "";
  beforeAll(async () => {
    app = await createApp();
    await addQuestions(app.t, 15, { prefix: "qac" });
    const { promo, users } = await makeCrowd(app.t, 4, 4);
    player = users[0].id;
    ambassador = users[1].id;
    ownPromo = promo.id;
    otherPromo = (await makeCrowd(app.t, 3, 3)).promo.id;
    await app.t.q("update memberships set role = 'ambassador' where user_id = $1 and promo_id = $2", [ambassador, promo.id]);
  });
  afterAll(async () => {
    await app.close();
  });

  const endpoints = Object.entries(adminModules).flatMap(([file, mod]) => {
    const route = "/" + file.replace(/^\.\.\/\.\.\/src\/app\//, "").replace(/\/route\.tsx?$/, "");
    return ["GET", "POST", "PATCH", "PUT", "DELETE"].filter((m) => typeof mod[m] === "function").map((m) => ({ method: m, route, handler: mod[m] }));
  });

  it("le parcours trouve bien toutes les routes admin (garde contre un glob vide)", () => {
    expect(endpoints.length).toBeGreaterThanOrEqual(20);
    expect(endpoints.map((e) => `${e.method} ${e.route}`)).toEqual(expect.arrayContaining(["GET /api/admin/reports", "GET /api/admin/audit", "POST /api/admin/reports/[id]/resolve"]));
  });

  const isPhoto = (route: string) => route.startsWith("/api/admin/photos");
  const url = (route: string) => route.replace(/\[[A-Za-z]+\]/g, () => randomUUID());
  const params = { id: randomUUID(), userId: randomUUID() };

  it("visiteur sans session : 401 partout (410 pour les routes photo, désactivées avant toute authentification)", async () => {
    for (const e of endpoints) {
      const r = await call(e.handler, e.method, url(e.route), { params, body: ["GET", "DELETE"].includes(e.method) ? undefined : {} });
      expect(r.status, `${e.method} ${e.route}`).toBe(isPhoto(e.route) ? 410 : 401);
    }
  });

  it("joueur ordinaire : 403 partout (410 pour les routes photo)", async () => {
    for (const e of endpoints) {
      const r = await call(e.handler, e.method, url(e.route), { user: { id: player }, params, body: ["GET", "DELETE"].includes(e.method) ? undefined : {} });
      expect(r.status, `${e.method} ${e.route}`).toBe(isPhoto(e.route) ? 410 : 403);
    }
  });

  it("compte ANONYME portant l'e-mail de l'admin : 403 partout (l'e-mail n'est pas une preuve sans fournisseur Google vérifié)", async () => {
    const spoof = await app.newAuthUser();
    for (const e of endpoints) {
      const r = await call(e.handler, e.method, url(e.route), { user: { id: spoof.id, anonymous: true, email: ADMIN_EMAIL }, params, body: ["GET", "DELETE"].includes(e.method) ? undefined : {} });
      expect(r.status, `${e.method} ${e.route}`).toBe(isPhoto(e.route) ? 410 : 403);
    }
  });

  it("ambassadeur : 403 sur TOUT ce qui n'est pas dans sa liste blanche — signalements, journal, KPI, réglages, questions, mots interdits, création de communauté, rotation de lien, nomination", async () => {
    const closed = endpoints.filter((e) => !AMBASSADOR_MAY.has(`${e.method} ${e.route}`) && !isPhoto(e.route));
    expect(closed.length).toBeGreaterThanOrEqual(12);
    for (const e of closed) {
      const r = await call(e.handler, e.method, url(e.route), { user: { id: ambassador }, params, body: ["GET", "DELETE"].includes(e.method) ? undefined : {} });
      expect(r.status, `${e.method} ${e.route}`).toBe(403);
    }
  });

  it("ambassadeur : étanchéité entre communautés — rien sur une AUTRE communauté, et pas de rotation du lien sur la sienne", async () => {
    const amb = { id: ambassador };
    const run = (handler: unknown, method: string, route: string, id: string, body?: unknown) =>
      call(handler, method, url(route).replace(/[0-9a-f-]{36}/, id), { user: amb, params: { id }, body });
    const by = (m: string, r: string) => endpoints.find((e) => e.method === m && e.route === r)!.handler;
    // sa communauté : autorisé (contrôle positif)
    expect((await run(by("GET", "/api/admin/promos/[id]/members"), "GET", "/api/admin/promos/[id]/members", ownPromo)).status).toBe(200);
    expect((await run(by("POST", "/api/admin/promos/[id]/invite-link"), "POST", "/api/admin/promos/[id]/invite-link", ownPromo, {})).status).toBe(200);
    // rotation du lien : réservée à l'admin
    expect((await run(by("POST", "/api/admin/promos/[id]/invite-link"), "POST", "/api/admin/promos/[id]/invite-link", ownPromo, { rotate: true })).status).toBe(403);
    // une autre communauté : tout est refusé
    expect((await run(by("GET", "/api/admin/promos/[id]/members"), "GET", "/api/admin/promos/[id]/members", otherPromo)).status).toBe(403);
    expect((await run(by("POST", "/api/admin/promos/[id]/invite-link"), "POST", "/api/admin/promos/[id]/invite-link", otherPromo, {})).status).toBe(403);
    expect((await run(by("PATCH", "/api/admin/promos/[id]"), "PATCH", "/api/admin/promos/[id]", otherPromo, { scope: "etablissement" })).status).toBe(403);
    // la liste ne contient que SA communauté
    const list = await call<Array<{ id: string }>>(by("GET", "/api/admin/promos"), "GET", "/api/admin/promos", { user: amb });
    expect(list.status).toBe(200);
    expect(list.body.map((p) => p.id)).toEqual([ownPromo]);
  });

  it("contrôle positif : l'admin (Google vérifié) passe, sinon les refus ci-dessus ne prouveraient rien", async () => {
    const r = await call(getKpis, "GET", "/api/admin/kpis", { user: { id: (await app.newAuthUser()).id, googleEmail: ADMIN_EMAIL } });
    expect(r.status).toBe(200);
  });
});

// ─── f ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("f. limites de fréquence : une communauté derrière une même IP (Wi-Fi de campus, CGNAT d'opérateur mobile)", () => {
  let app: TestApp;
  let promoCode = "";
  const IP = "41.202.10.5";
  beforeAll(async () => {
    app = await createApp();
    await addQuestions(app.t, 15, { prefix: "qaf" });
    promoCode = (await makePromo(app.t, { openThreshold: 2 })).code;
  });
  afterAll(async () => {
    await app.close();
  });
  const fromIp = { "x-forwarded-for": IP };

  it("les limites par COMPTE restent indépendantes : un joueur qui épuise sa limite n'en bloque pas un autre sur la même IP", async () => {
    const [a, b] = [await app.newAuthUser(), await app.newAuthUser()];
    let last = 0;
    for (let i = 0; i < 95; i++) last = (await call(answerRoute, "POST", "/api/session/answer", { user: { id: a.id }, headers: fromIp, body: {} })).status;
    expect(last).toBe(429); // a a épuisé les 90 réponses par minute
    const other = await call(answerRoute, "POST", "/api/session/answer", { user: { id: b.id }, headers: fromIp, body: {} });
    expect(other.status).not.toBe(429); // b, même IP : jamais bloqué par a
  });

  it("30 joueurs distincts derrière la même IP s'inscrivent sans aucun 429", async () => {
    for (let i = 0; i < 30; i++) {
      const u = await app.newAuthUser();
      const r = await call(joinRoute, "POST", "/api/join", {
        user: { id: u.id }, headers: fromIp,
        body: { inviteCode: promoCode, displayName: `Camarade${String.fromCharCode(97 + (i % 26))}${i} Q.`, isAdult: true },
      });
      expect(r.status, `inscription ${i + 1}`).not.toBe(429);
    }
  });

  // DÉFAUT OUVERT Q-4 (voir docs/KUDO-HANDOFF.md, section QA). `it.fails` : le test passe tant que le défaut existe et DEVIENT ROUGE
  // dès qu'il est corrigé — il faut alors retirer `.fails` pour en faire une protection permanente.
  it.fails("DÉFAUT Q-4 : 320 visiteurs différents derrière la même IP ouvrent le lien d'invitation en 10 minutes, aucun ne devrait être bloqué (limite par IP SEULE, 300 / 10 min)", async () => {
    let blocked = 0;
    for (let i = 0; i < 320; i++) {
      const r = await call(byInvite, "GET", `/api/promos/by-invite/${promoCode}`, {
        params: { code: promoCode }, headers: { ...fromIp, cookie: `fl_vid=${randomUUID()}` },
      });
      if (r.status === 429) blocked++;
    }
    expect(blocked).toBe(0);
  }, 120_000);

  it.fails("DÉFAUT Q-5 : le 201e nouvel inscrit de la même IP dans l'heure ne devrait pas être refusé (plafond `join-ip` 200 / h pour toute la communauté)", async () => {
    for (let i = 0; i < 200; i++) {
      // le plafond par IP est compté avant la validation du corps : un corps vide suffit à consommer le quota
      await call(joinRoute, "POST", "/api/join", { user: { id: randomUUID() }, headers: { "x-forwarded-for": "41.202.99.9" }, body: {} });
    }
    const u = await app.newAuthUser();
    const r = await call(joinRoute, "POST", "/api/join", {
      user: { id: u.id }, headers: { "x-forwarded-for": "41.202.99.9" },
      body: { inviteCode: promoCode, displayName: "Dernier Arrivé Z.", isAdult: true },
    });
    expect(r.status).not.toBe(429);
  }, 120_000);
});

// ─── x ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("x. garde-fous du dépôt", () => {
  const tracked = (() => {
    try {
      return execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
    } catch {
      return null; // pas de dépôt git (archive) : les tests ci-dessous sont ignorés
    }
  })();
  const TEXT = /\.(ts|tsx|js|mjs|json|md|sql|toml|html|webmanifest|css|yml|yaml|example|txt)$/;

  it.skipIf(!tracked)("aucun secret en clair dans les fichiers suivis par git (clés, jetons, JWT, clés privées) ; les valeurs factices sont tolérées", () => {
    const PATTERNS: Array<[string, RegExp]> = [
      ["clé privée", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
      ["JWT", /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/],
      ["clé Stripe", /\bsk_(live|test)_[A-Za-z0-9]{10,}/],
      ["clé AWS", /\bAKIA[0-9A-Z]{16}\b/],
      ["clé Google API", /\bAIza[0-9A-Za-z_-]{35}\b/],
      ["jeton GitHub", /\bgh[pousr]_[A-Za-z0-9]{30,}/],
      ["jeton Slack", /\bxox[bpas]-[A-Za-z0-9-]{10,}/],
    ];
    const ASSIGN = /^\s*(SUPABASE_SERVICE_ROLE_KEY|VAPID_PRIVATE_KEY|CRON_SECRET|RATE_LIMIT_SALT|TURNSTILE_SECRET[A-Z_]*)\s*=\s*(\S+)/;
    const FAKE = /placeholder|example|changeme|change-me|xxx|\.\.\.|^["']?$|test|dummy|<.*>/i;
    const hits: string[] = [];
    for (const f of tracked!.filter((x) => TEXT.test(x) && !x.endsWith("package-lock.json") && !x.startsWith("docs/screenshots"))) {
      let content: string;
      try {
        content = readFileSync(path.join(ROOT, f), "utf8");
      } catch {
        continue;
      }
      for (const [name, re] of PATTERNS) if (re.test(content)) hits.push(`${f}: ${name}`);
      for (const line of content.split("\n")) {
        const m = ASSIGN.exec(line);
        if (m && !FAKE.test(m[2])) hits.push(`${f}: ${m[1]} renseigné en clair`);
      }
    }
    expect(hits).toEqual([]);
  });

  it.skipIf(!tracked)("aucun fichier .env réel n'est suivi (seul .env.example)", () => {
    expect(tracked!.filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith(".env.example"))).toEqual([]);
  });

  it("variables NEXT_PUBLIC_* : uniquement des valeurs publiques par nature ; toute nouvelle variable doit être relue ici (jamais de clé service, secret VAPID ou secret Turnstile)", () => {
    const PUBLIC_OK = new Set([
      "NEXT_PUBLIC_API_MOCKS", "NEXT_PUBLIC_SITE_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "NEXT_PUBLIC_TURNSTILE_SITE_KEY", "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
    ]);
    const files = (tracked ?? []).filter((f) => /^(src|scripts|public)\//.test(f) && TEXT.test(f) || f === "next.config.ts" || f === ".env.example");
    const used = new Set<string>();
    for (const f of files) {
      let c = "";
      try { c = readFileSync(path.join(ROOT, f), "utf8"); } catch { continue; }
      for (const m of c.matchAll(/NEXT_PUBLIC_[A-Z0-9_]+/g)) if (!m[0].endsWith("_")) used.add(m[0]);
    }
    expect([...used].filter((v) => !PUBLIC_OK.has(v))).toEqual([]);
    for (const v of used) expect(v, v).not.toMatch(/SERVICE|PRIVATE|SECRET|PASSWORD/i);
  });
});
