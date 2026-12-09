#!/usr/bin/env node
/**
 * Test de fumée de KUDO : rejoue le parcours d'un nouveau joueur sur un site DÉPLOYÉ
 * (Vercel + Supabase) et dit, étape par étape, ce qui marche (OK) ou non (KO).
 *
 *   SMOKE_BASE_URL=https://<domaine> SMOKE_INVITE_CODE=<code> npm run smoke
 *
 * Variables :
 *   SMOKE_BASE_URL               adresse du site, sans slash final (obligatoire)
 *   SMOKE_INVITE_CODE            lien d'invitation d'une promo DE TEST, déjà ouverte (obligatoire)
 *   NEXT_PUBLIC_SUPABASE_URL     } ceux du projet visé ; lus aussi dans .env.local / .env
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY}   (clé publique « anon » : le script n'a besoin d'aucun secret)
 *   SMOKE_VOTES                  nombre de VRAIS votes émis (défaut 1 ; 0 = aucun, on se contente de passer)
 *   SMOKE_NO_CLICK=1             consulte le lien avec ?preview=1 : pas de clic compté dans l'entonnoir
 *                                (mais le cookie visiteur `fl_vid` n'est alors pas vérifié)
 *   SMOKE_TIMEOUT_MS             délai par requête (défaut 30000 : démarrage à froid inclus)
 *   SMOKE_EXPECT_PHOTOS=1        le déploiement visé a PHOTOS_ENABLED=true : saute la vérification « photos désactivées (410) »
 *
 * Étapes : en-têtes de sécurité de la page d'accueil, session anonyme Supabase, lecture du lien, inscription (sans genre),
 * profil (sans genre), séance (4 prénoms), « Mélanger » (une seule fois), un vote, « Passer », Kudos reçus (sans indice),
 * classement supprimé (404), photos désactivées (410), carte de partage PNG, suppression du compte de test
 * (toujours tentée, même si une étape a échoué).
 * Code de sortie : 0 si tout est OK, 1 si au moins une étape est KO, 2 si la configuration est incomplète.
 *
 * ATTENTION : le script crée un VRAI compte (« Smoke Test ») dans la promo visée et y émet de vrais votes :
 * un vote donne un Kudo à un vrai membre de cette promo. Utilisez une promo de test réservée à l'équipe,
 * jamais la promo d'un vrai groupe. Le compte est supprimé à la fin ; le Kudo émis reste chez son destinataire.
 * Chaque exécution compte aussi un clic de plus dans l'entonnoir (sauf SMOKE_NO_CLICK=1).
 */
import { existsSync } from "node:fs";
import { createServerClient } from "@supabase/ssr";

for (const file of [".env.local", ".env"]) {
  // ne remplace jamais une variable déjà définie dans le shell
  if (!existsSync(file) || typeof process.loadEnvFile !== "function") continue;
  try {
    process.loadEnvFile(file);
  } catch (e) {
    console.error(`Avertissement : ${file} illisible (${e.message}) ; seules les variables du shell sont utilisées.`);
  }
}

const env = process.env;
const missing = ["SMOKE_BASE_URL", "SMOKE_INVITE_CODE", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"].filter((k) => !env[k]);
if (missing.length > 0) {
  console.error(`Configuration incomplète : il manque ${missing.join(", ")}.`);
  console.error("Exemple : SMOKE_BASE_URL=https://kudo.example SMOKE_INVITE_CODE=ab12cd npm run smoke");
  console.error("Voir l'en-tête de scripts/smoke.mjs et la section « Test de fumée » de docs/BACKEND.md.");
  process.exit(2);
}

const BASE = env.SMOKE_BASE_URL.replace(/\/+$/, "");
const CODE = env.SMOKE_INVITE_CODE.trim();
const VOTES = Math.max(0, Number.parseInt(env.SMOKE_VOTES ?? "1", 10) || 0);
const TIMEOUT = Number.parseInt(env.SMOKE_TIMEOUT_MS ?? "30000", 10) || 30000;
const EXPECT_PHOTOS = env.SMOKE_EXPECT_PHOTOS === "1";
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
// un user agent de navigateur : les robots d'aperçu (curl, node, undici…) ne reçoivent pas de cookie visiteur
const USER_AGENT = "Mozilla/5.0 (Linux; Android 13; smoke) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";

const color = process.stdout.isTTY && !env.NO_COLOR;
const paint = (code, text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);

// ─── Cookies : une seule « jarre » pour Supabase (sb-…) et le site (fl_vid) ───────────
const jar = new Map();
const cookieHeader = () => [...jar].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("; ");

function absorbSetCookies(headers) {
  for (const line of headers.getSetCookie()) {
    const [pair, ...attrs] = line.split(";");
    const eq = pair.indexOf("=");
    if (eq < 1) continue;
    const name = pair.slice(0, eq).trim();
    const value = decodeURIComponent(pair.slice(eq + 1).trim());
    const expired = attrs.some((a) => /^\s*max-age\s*=\s*(0|-\d+)\s*$/i.test(a)) || value === "";
    if (expired) jar.delete(name);
    else jar.set(name, value);
  }
}

async function http(method, path, { body, bytes = false, timeout = TIMEOUT } = {}) {
  const res = await fetch(BASE + path, {
    method,
    redirect: "manual",
    signal: AbortSignal.timeout(timeout),
    headers: {
      "user-agent": USER_AGENT,
      origin: BASE,
      accept: bytes ? "image/png,*/*" : "application/json",
      ...(jar.size > 0 ? { cookie: cookieHeader() } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  absorbSetCookies(res.headers);
  if (bytes) return { status: res.status, headers: res.headers, bytes: new Uint8Array(await res.arrayBuffer()), data: null, text: "" };
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* page HTML d'erreur : on garde `text` */
  }
  return { status: res.status, headers: res.headers, data, text };
}

// ─── Mini-exécuteur d'étapes ──────────────────────────────────────────────────────────
const ok = (cond, message) => {
  if (!cond) throw new Error(message);
};
const describeError = (r) =>
  r.data?.error ? `${r.status} ${r.data.error.code} : ${r.data.error.message}` : `${r.status} ${(r.text ?? "").slice(0, 120).replace(/\s+/g, " ")}`;
function expectStatus(r, expected, hint = "") {
  if (r.status === expected) return;
  throw new Error(`attendu ${expected}, reçu ${describeError(r)}${hint ? ` — ${hint}` : ""}`);
}

const results = [];
let stop = false;
async function step(name, fn, { critical = false, always = false } = {}) {
  if (stop && !always) {
    results.push("skipped");
    console.log(`${paint(33, "--")}  ${name}  ${paint(2, "(non exécuté : une étape indispensable a échoué)")}`);
    return undefined;
  }
  const t0 = performance.now();
  try {
    const detail = await fn();
    results.push("ok");
    const ms = Math.round(performance.now() - t0);
    console.log(`${paint(32, "OK")}  ${name}  ${paint(2, `${ms} ms${detail ? ` · ${detail}` : ""}`)}`);
    return true;
  } catch (e) {
    results.push("ko");
    const reason = e?.name === "TimeoutError" ? `délai dépassé (${TIMEOUT} ms)` : e?.cause?.code ? `${e.message} (${e.cause.code})` : (e?.message ?? String(e));
    console.log(`${paint(31, "KO")}  ${name}\n      ${reason}`);
    if (critical) stop = true;
    return false;
  }
}

// ─── Parcours ─────────────────────────────────────────────────────────────────────────
console.log(`Test de fumée KUDO\n  site      ${BASE}\n  supabase  ${new URL(env.NEXT_PUBLIC_SUPABASE_URL).host}\n  promo     ${CODE}\n  votes     ${VOTES}\n`);

let userId = null;
let joined = false;
let deleted = false;
let promoId = null;
let state = null;

// Les mêmes règles que next.config.ts (buildSecurityHeaders) : si l'une manque, c'est que le déploiement n'applique pas headers().
await step("GET / : en-têtes de sécurité présents", async () => {
  const r = await http("GET", "/", { bytes: true });
  ok(r.status < 500, `la page d'accueil répond ${r.status}`);
  const h = (name) => r.headers.get(name) ?? "";
  const csp = h("content-security-policy");
  ok(csp !== "", "Content-Security-Policy absente");
  ok(/frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp) && /base-uri 'self'/.test(csp), "Content-Security-Policy incomplète (frame-ancestors / object-src / base-uri)");
  ok(h("x-content-type-options").toLowerCase() === "nosniff", "X-Content-Type-Options: nosniff absent");
  ok(h("x-frame-options").toUpperCase() === "DENY", "X-Frame-Options: DENY absent");
  ok(h("referrer-policy") !== "", "Referrer-Policy absent");
  ok(h("permissions-policy") !== "", "Permissions-Policy absent");
  if (new URL(BASE).protocol === "https:") ok(/max-age=\d+/.test(h("strict-transport-security")), "Strict-Transport-Security absent en HTTPS");
  return "CSP, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy";
});

await step(
  "Supabase : session anonyme",
  async () => {
    const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
      cookies: {
        getAll: () => [...jar].map(([name, value]) => ({ name, value })),
        setAll: (list) => {
          for (const { name, value, options } of list) {
            if (!value || options?.maxAge === 0) jar.delete(name);
            else jar.set(name, value);
          }
        },
      },
    });
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) throw new Error(`${error.message} — vérifie « Anonymous sign-ins » (Authentication > Sign In / Providers) et la clé anon`);
    ok(data.user?.is_anonymous === true, "le compte créé n'est pas anonyme");
    ok([...jar.keys()].some((k) => k.startsWith("sb-")), "aucun cookie de session Supabase produit");
    userId = data.user.id;
    return `compte ${userId.slice(0, 8)}…`;
  },
  { critical: true },
);

await step(
  "GET /api/promos/by-invite/{code} : lien de la promo",
  async () => {
    const r = await http("GET", `/api/promos/by-invite/${encodeURIComponent(CODE)}${env.SMOKE_NO_CLICK === "1" ? "?preview=1" : ""}`);
    expectStatus(r, 200, r.status === 404 ? "code inconnu ou lien révoqué (SMOKE_INVITE_CODE)" : "");
    const p = r.data;
    ok(p && typeof p.id === "string" && typeof p.label === "string" && typeof p.memberCount === "number", "PromoPublic incomplet");
    if (env.SMOKE_NO_CLICK !== "1") ok(jar.has("fl_vid"), "le cookie visiteur fl_vid n'a pas été posé");
    promoId = p.id;
    return `${p.label} · ${p.memberCount}/${p.openThreshold} inscrits${p.isOpen ? "" : " · NON ouverte"}`;
  },
  { critical: true },
);

await step(
  "POST /api/join : inscription",
  async () => {
    const r = await http("POST", "/api/join", { body: { inviteCode: CODE, displayName: "Smoke Test", isAdult: true } });
    // 401 = le serveur ne reconnaît pas la session Supabase : mauvais projet Supabase côté Vercel, ou cookies refusés
    expectStatus(r, 201, r.status === 401 ? "session non reconnue : NEXT_PUBLIC_SUPABASE_* de Vercel = ceux du projet testé ?" : "");
    joined = true;
    const me = r.data?.me;
    ok(me && me.id === userId, "le profil créé ne correspond pas au compte anonyme");
    ok(me.promo?.id === promoId, "inscrit dans une autre promo que celle du lien");
    ok(!("gender" in me), "le profil ne doit plus exposer de genre");
    return `${me.displayName} · rôle ${me.role}`;
  },
  { critical: true },
);

await step("GET /api/me : profil", async () => {
  const r = await http("GET", "/api/me");
  expectStatus(r, 200);
  const me = r.data;
  ok(me.id === userId && me.displayName === "Smoke Test", "profil inattendu");
  ok(!("gender" in me) && !("hint" in me), "le profil ne doit plus exposer de genre");
  ok(me.membershipStatus === undefined || me.membershipStatus === "active", `statut de membre inattendu : ${me.membershipStatus}`);
  ok(me.isAnonymous === true && me.isAdmin === false, "un compte de test ne doit être ni lié à Google ni admin");
  ok(typeof me.flamesUnread === "number" && typeof me.flamesTotal === "number", "compteurs de Kudos absents");
  return `Kudos ${me.flamesTotal}`;
});

await step("GET /api/session : séance (12 questions, 4 prénoms)", async () => {
  const r = await http("GET", "/api/session");
  expectStatus(r, 200);
  state = r.data;
  if (state.status === "locked") throw new Error(`promo non ouverte (${state.promo.memberCount}/${state.promo.openThreshold}) : utilise une promo de test déjà ouverte`);
  if (state.status === "no_candidates") throw new Error("moins de 5 membres actifs dans la promo : impossible de tirer 4 prénoms (inscris d'autres comptes de l'équipe)");
  ok(state.status === "active", `état inattendu « ${state.status} » pour un nouveau compte`);
  ok(state.index === 1 && state.total >= 1, `question ${state.index}/${state.total} au départ`);
  ok(Array.isArray(state.candidates) && state.candidates.length === 4, `${state.candidates?.length} prénoms proposés au lieu de 4`);
  ok(new Set(state.candidates.map((c) => c.userId)).size === 4 && !state.candidates.some((c) => c.userId === userId), "prénoms en double, ou le votant se voit proposé");
  ok(state.candidates.every((c) => typeof c.displayName === "string"), "prénom manquant");
  ok(state.shuffleAvailable === true, "« Mélanger » devrait être disponible");
  return `question 1/${state.total} · « ${state.question.text} »`;
});

const answer = (action, extra = {}) =>
  http("POST", "/api/session/answer", { body: { sessionId: state.sessionId, questionId: state.question.id, action, ...extra } });
const canAnswer = () => state?.status === "active";

await step("POST /api/session/answer : Mélanger (une seule fois par question)", async () => {
  ok(canAnswer(), "pas de question en cours");
  const before = state.candidates.map((c) => c.userId).join();
  const r = await answer("shuffle");
  expectStatus(r, 200);
  ok(r.data.status === "active" && r.data.question.id === state.question.id, "la question a changé après Mélanger");
  ok(r.data.shuffleAvailable === false, "Mélanger devrait être épuisé");
  ok(r.data.candidates.length === 4, "il faut 4 prénoms après Mélanger");
  const again = await answer("shuffle");
  expectStatus(again, 409);
  ok(again.data?.error?.code === "shuffle_used", `second Mélanger : code ${again.data?.error?.code} au lieu de shuffle_used`);
  const changed = r.data.candidates.map((c) => c.userId).join() !== before;
  state = r.data;
  return changed ? "prénoms renouvelés" : "mêmes prénoms (tirage identique possible dans une petite promo)";
});

for (let i = 1; i <= VOTES; i++) {
  await step(`POST /api/session/answer : vote ${i}/${VOTES}`, async () => {
    ok(canAnswer(), "pas de question en cours");
    const index = state.index;
    const r = await answer("vote", { candidateId: state.candidates[0].userId });
    expectStatus(r, 200);
    ok(r.data.status === "pause" || r.data.index === index + 1, `après le vote, question ${r.data.index} au lieu de ${index + 1}`);
    state = r.data;
    return state.status === "active" ? `question ${state.index}/${state.total}` : "pause";
  });
}

await step("POST /api/session/answer : Passer", async () => {
  ok(canAnswer(), "pas de question en cours");
  const index = state.index;
  const r = await answer("skip");
  expectStatus(r, 200);
  ok(r.data.status === "pause" || r.data.index === index + 1, `après Passer, question ${r.data.index} au lieu de ${index + 1}`);
  state = r.data;
  return state.status === "active" ? `question ${state.index}/${state.total}` : "pause";
});

await step("GET /api/flames : Kudos reçus", async () => {
  const r = await http("GET", "/api/flames");
  expectStatus(r, 200);
  ok(Array.isArray(r.data.items) && typeof r.data.unreadCount === "number", "FlamesResponse incomplet");
  for (const f of r.data.items) {
    ok(!("hint" in f) && !("hintLocked" in f), "un Kudo ne porte plus d'indice");
    ok(!("voterId" in f) && !("voter" in f) && !("voteId" in f) && !("vote_id" in f) && !("voter_id" in f), "un Kudo ne doit jamais désigner son votant");
  }
  return `${r.data.items.length} Kudo(s) (le Kudo de bienvenue arrive ~20 min après l'inscription)`;
});

await step("GET /api/leaderboard : classement supprimé (404)", async () => {
  const r = await http("GET", "/api/leaderboard");
  expectStatus(r, 404, "le classement n'existe plus : ce point d'accès doit avoir disparu du déploiement");
  return "404";
});

if (!EXPECT_PHOTOS) {
  await step("Photos désactivées : 410 photos_disabled", async () => {
    const some = userId ?? "00000000-0000-4000-8000-000000000000";
    for (const [method, path] of [["GET", `/api/photos/${some}`], ["DELETE", "/api/me/photo"], ["GET", "/api/admin/photos"]]) {
      const r = await http(method, path);
      expectStatus(r, 410, `${method} ${path}`);
      ok(r.data?.error === "photos_disabled", `${method} ${path} : corps inattendu ${JSON.stringify(r.data)}`);
    }
    const me = await http("GET", "/api/me");
    ok(me.status === 200 && me.data.photoUrl === null, "photoUrl doit rester null (aucune photo servie)");
    return "3 points d'accès en 410, photoUrl = null";
  });
}

await step("GET /api/share/promo-counter : carte de partage (PNG)", async () => {
  const r = await http("GET", "/api/share/promo-counter", { bytes: true, timeout: Math.max(TIMEOUT, 45000) });
  expectStatus(r, 200, "rendu next/og : voir les journaux Vercel (polices, durée maximale)");
  ok((r.headers.get("content-type") ?? "").startsWith("image/png"), `type ${r.headers.get("content-type")} au lieu de image/png`);
  ok(PNG_SIGNATURE.every((b, i) => r.bytes[i] === b), "ce n'est pas un PNG");
  ok(r.bytes.length > 5_000, `image suspecte (${r.bytes.length} octets)`);
  return `${Math.round(r.bytes.length / 1024)} Ko`;
});

if (userId) {
  await step(
    "DELETE /api/me : suppression du compte de test",
    async () => {
      const r = await http("DELETE", "/api/me");
      expectStatus(r, 204);
      deleted = true;
      if (!joined) return "compte anonyme supprimé (aucun profil n'avait été créé)";
      const after = await http("GET", "/api/me");
      ok(after.status === 401 || after.status === 404, `après suppression, GET /api/me répond ${describeError(after)}`);
      return `ensuite GET /api/me → ${after.status}`;
    },
    { always: true },
  );
}

if (userId && !deleted) {
  console.log(paint(31, `\nCompte de test NON supprimé (${userId}) : retire-le à la main (Supabase > Authentication > Users ; s'il a un profil, « Smoke Test » dans les membres de la promo).`));
}

const count = (k) => results.filter((x) => x === k).length;
const summary = `${count("ok")} OK, ${count("ko")} KO, ${count("skipped")} non exécuté(s)`;
console.log(`\n${count("ko") === 0 && count("skipped") === 0 ? paint(32, summary) : paint(31, summary)}`);
process.exit(count("ko") === 0 && count("skipped") === 0 ? 0 : 1);
