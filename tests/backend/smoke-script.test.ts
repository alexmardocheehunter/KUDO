import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as byInvite from "@/app/api/promos/by-invite/[code]/route";
import * as joinRoute from "@/app/api/join/route";
import * as meRoute from "@/app/api/me/route";
import * as sessionRoute from "@/app/api/session/route";
import * as answerRoute from "@/app/api/session/answer/route";
import * as flamesRoute from "@/app/api/flames/route";
import * as mePhotoRoute from "@/app/api/me/photo/route";
import * as photosRoute from "@/app/api/photos/[userId]/route";
import * as adminPhotosRoute from "@/app/api/admin/photos/route";
import { buildSecurityHeaders } from "../../next.config";
import * as cardRoute from "@/app/api/share/promo-counter/route";
import { createApp, type TestApp } from "./helpers/app";
import { addQuestions, makeCrowd } from "./helpers/seed";

/**
 * `scripts/smoke.mjs` contre un DOUBLE LOCAL : un petit serveur HTTP qui
 *  - joue le rôle de Supabase Auth (`POST /auth/v1/signup`, connexion anonyme) ;
 *  - sert les VRAIS Route Handlers (base PGlite), l'identité étant déduite du cookie de session
 *    posé par `@supabase/ssr` (le script est donc exécuté tel quel, avec ses vrais cookies).
 * Le script tourne dans un processus séparé (spawn asynchrone : le double doit pouvoir répondre).
 *
 * Ce que ce test NE prouve PAS : le comportement du vrai Supabase Auth (signatures JWT, jetons),
 * de Vercel (cookies `Secure`, démarrage à froid, polices des cartes) ni du réseau. Voir docs/BACKEND.md.
 */

const ROOT = path.resolve(__dirname, "../..");
type RouteModule = Record<string, ((req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>) | undefined>;
const ROUTES: Array<{ re: RegExp; names: string[]; mod: RouteModule }> = [
  { re: /^\/api\/promos\/by-invite\/([^/]+)$/, names: ["code"], mod: byInvite as unknown as RouteModule },
  { re: /^\/api\/join$/, names: [], mod: joinRoute as RouteModule },
  { re: /^\/api\/me$/, names: [], mod: meRoute as RouteModule },
  { re: /^\/api\/session$/, names: [], mod: sessionRoute as RouteModule },
  { re: /^\/api\/session\/answer$/, names: [], mod: answerRoute as RouteModule },
  { re: /^\/api\/flames$/, names: [], mod: flamesRoute as RouteModule },
  { re: /^\/api\/me\/photo$/, names: [], mod: mePhotoRoute as RouteModule },
  { re: /^\/api\/photos\/([^/]+)$/, names: ["userId"], mod: photosRoute as unknown as RouteModule },
  { re: /^\/api\/admin\/photos$/, names: [], mod: adminPhotosRoute as RouteModule },
  { re: /^\/api\/share\/promo-counter$/, names: [], mod: cardRoute as unknown as RouteModule },
];

const b64url = (s: string) => Buffer.from(s).toString("base64url");

/** Cookie de session Supabase (`sb-<réf>-auth-token[.n]`, valeur `base64-<json>`) → identifiant du compte. */
function userFromCookies(header: string | undefined): string | null {
  if (!header) return null;
  const jar = new Map<string, string>();
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) jar.set(part.slice(0, eq).trim(), decodeURIComponent(part.slice(eq + 1).trim()));
  }
  const base = [...jar.keys()].find((k) => /^sb-.+-auth-token(\.0)?$/.test(k))?.replace(/\.0$/, "");
  if (!base) return null;
  let raw = jar.get(base) ?? "";
  if (!raw) for (let i = 0; jar.has(`${base}.${i}`); i++) raw += jar.get(`${base}.${i}`);
  if (!raw.startsWith("base64-")) return null;
  try {
    const session = JSON.parse(Buffer.from(raw.slice(7), "base64url").toString()) as { access_token: string };
    const payload = JSON.parse(Buffer.from(session.access_token.split(".")[1], "base64url").toString()) as { sub: string };
    return payload.sub;
  } catch {
    return null;
  }
}

let app: TestApp;
let server: Server;
let base: string;
let signups = 0;

async function handle(req: IncomingMessage, res: ServerResponse) {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks).toString();
  const url = new URL(req.url ?? "/", base);
  const send = (status: number, payload: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(payload));
  };

  // Faux Supabase Auth : connexion anonyme
  if (req.method === "POST" && url.pathname === "/auth/v1/signup") {
    const user = await app.newAuthUser();
    signups++;
    const now = Math.floor(Date.now() / 1000);
    const token = `${b64url('{"alg":"HS256","typ":"JWT"}')}.${b64url(JSON.stringify({ sub: user.id, role: "authenticated", is_anonymous: true, exp: now + 3600 }))}.sig`;
    return send(200, {
      access_token: token,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: `refresh-${user.id}`,
      user: { id: user.id, aud: "authenticated", role: "authenticated", is_anonymous: true, app_metadata: { provider: "anonymous", providers: ["anonymous"] }, user_metadata: {}, identities: [], created_at: new Date().toISOString() },
    });
  }

  // Page d'accueil factice : porte les en-têtes de sécurité de next.config.ts (comme `headers()` le ferait en production)
  if (req.method === "GET" && url.pathname === "/") {
    const secure = Object.fromEntries(buildSecurityHeaders({ NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: base } as unknown as NodeJS.ProcessEnv).map((h) => [h.key, h.value]));
    res.writeHead(200, { "content-type": "text/html", ...secure });
    return res.end("<!doctype html><title>KUDO</title>");
  }

  const matched = ROUTES.map((r) => ({ r, m: r.re.exec(url.pathname) })).find((x) => x.m);
  const handler = matched?.r.mod[req.method ?? "GET"];
  if (!matched?.m || !handler) return send(404, { error: { code: "not_found", message: `${req.method} ${url.pathname}` } });

  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const uid = userFromCookies(req.headers.cookie);
  if (uid) headers.set("x-test-user", JSON.stringify({ id: uid, anonymous: true }));
  const nreq = new NextRequest(url, { method: req.method, headers, body: req.method === "GET" || req.method === "HEAD" || body === "" ? undefined : body });
  const params = Object.fromEntries(matched.r.names.map((n, i) => [n, decodeURIComponent(matched.m![i + 1])]));
  const out = await handler(nreq, { params: Promise.resolve(params) });

  const outHeaders: Array<[string, string]> = [];
  out.headers.forEach((v, k) => {
    if (k !== "set-cookie") outHeaders.push([k, v]);
  });
  for (const c of out.headers.getSetCookie()) outHeaders.push(["set-cookie", c]);
  res.writeHead(out.status, outHeaders);
  res.end(Buffer.from(await out.arrayBuffer()));
}

beforeAll(async () => {
  server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end(String(e?.stack ?? e));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  app = await createApp();
  await addQuestions(app.t, 15, { prefix: "smoke" });
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await app.close();
});

/** Lance le script dans un processus séparé, depuis un dossier vide (aucun .env.local ne peut s'y glisser). */
function runSmoke(env: Record<string, string | undefined>): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve, reject) => {
    const clean = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined)) as Record<string, string>;
    const child = spawn(process.execPath, [path.join(ROOT, "scripts/smoke.mjs")], {
      cwd: mkdtempSync(path.join(tmpdir(), "flamme-smoke-")),
      env: { NO_COLOR: "1", ...clean } as unknown as NodeJS.ProcessEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (d: Buffer) => (out += d));
    child.stderr.on("data", (d: Buffer) => (out += d));
    child.on("error", reject);
    child.on("close", (code: number | null) => resolve({ code, out }));
  });
}
const baseEnv = (code: string) => ({
  SMOKE_BASE_URL: base,
  SMOKE_INVITE_CODE: code,
  NEXT_PUBLIC_SUPABASE_URL: base,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-for-local-double",
});
const lines = (out: string) => out.split("\n");
const stepLine = (out: string, fragment: string) => lines(out).find((l) => l.includes(fragment));

describe("scripts/smoke.mjs (double local : faux Supabase Auth + vrais Route Handlers)", () => {
  it("parcours complet : toutes les étapes OK, code de sortie 0, compte de test supprimé", async () => {
    const { promo } = await makeCrowd(app.t, 3, 3);
    const before = Number((await app.t.q<{ n: string }>("select count(*)::text n from auth.users"))[0].n);
    const { code, out } = await runSmoke(baseEnv(promo.code));
    expect(out).toContain("Test de fumée KUDO");
    expect(code, out).toBe(0);
    const ok = lines(out).filter((l) => l.startsWith("OK  "));
    expect(ok.length, out).toBe(14);
    expect(out).not.toMatch(/^KO /m);
    expect(out).toContain("14 OK, 0 KO, 0 non exécuté(s)");
    for (const fragment of ["en-têtes de sécurité", "session anonyme", "by-invite", "POST /api/join", "GET /api/me", "GET /api/session", "Mélanger", "vote 1/1", "Passer", "GET /api/flames", "GET /api/leaderboard", "Photos désactivées", "promo-counter", "DELETE /api/me"]) {
      expect(stepLine(out, fragment), fragment).toMatch(/^OK /);
    }
    // effets en base : plus aucun compte ni profil de test, mais le vote émis a bien donné un Kudo à un vrai membre
    expect(Number((await app.t.q<{ n: string }>("select count(*)::text n from auth.users"))[0].n)).toBe(before);
    expect(await app.t.q("select 1 from profiles where display_name = 'Smoke Test'")).toHaveLength(0);
    const votes = await app.t.q<{ voter_id: string | null }>("select voter_id from votes where promo_id = $1", [promo.id]);
    expect(votes).toHaveLength(1);
    expect(votes[0].voter_id).toBeNull(); // votant anonymisé à la suppression du compte
    expect(await app.t.q("select 1 from flames f join votes v on v.id = f.vote_id where v.promo_id = $1", [promo.id])).toHaveLength(1);
  });

  it("SMOKE_VOTES=0 : aucun vote n'est émis (aucun Kudo laissé chez un vrai membre)", async () => {
    const { promo } = await makeCrowd(app.t, 3, 3);
    const { code, out } = await runSmoke({ ...baseEnv(promo.code), SMOKE_VOTES: "0" });
    expect(code, out).toBe(0);
    expect(out).toContain("13 OK, 0 KO");
    expect(out).not.toContain("vote 1/");
    expect(await app.t.q("select 1 from votes where promo_id = $1", [promo.id])).toHaveLength(0);
  });

  it("lien inconnu : KO lisible sur l'étape, étapes suivantes non exécutées, code 1, compte anonyme nettoyé", async () => {
    const before = Number((await app.t.q<{ n: string }>("select count(*)::text n from auth.users"))[0].n);
    const { code, out } = await runSmoke(baseEnv("zzzz9999"));
    expect(code, out).toBe(1);
    expect(stepLine(out, "by-invite")).toMatch(/^KO /);
    expect(out).toContain("code inconnu ou lien révoqué");
    expect(stepLine(out, "POST /api/join")).toMatch(/^-- /);
    expect(stepLine(out, "DELETE /api/me")).toMatch(/^OK /);
    expect(out).toContain("3 OK, 1 KO, 10 non exécuté(s)");
    expect(Number((await app.t.q<{ n: string }>("select count(*)::text n from auth.users"))[0].n)).toBe(before);
  });

  it("promo non ouverte : l'inscription passe, la séance est KO avec une consigne, le compte est tout de même supprimé", async () => {
    const { promo } = await makeCrowd(app.t, 2, 1, { openThreshold: 20 });
    const { code, out } = await runSmoke(baseEnv(promo.code));
    expect(code, out).toBe(1);
    expect(stepLine(out, "POST /api/join")).toMatch(/^OK /);
    expect(stepLine(out, "GET /api/session")).toMatch(/^KO /);
    expect(out).toMatch(/promo non ouverte \(4\/20\)/);
    expect(stepLine(out, "DELETE /api/me")).toMatch(/^OK /);
    expect(await app.t.q("select 1 from profiles where display_name = 'Smoke Test'")).toHaveLength(0);
    // les étapes indépendantes (classement supprimé, photos désactivées, carte) sont tout de même vérifiées
    expect(stepLine(out, "Photos désactivées")).toMatch(/^OK /);
    expect(stepLine(out, "GET /api/leaderboard")).toMatch(/^OK /);
    expect(stepLine(out, "promo-counter")).toMatch(/^OK /);
  });

  it("Supabase injoignable : première étape KO, tout le reste non exécuté, code 1, rien à supprimer", async () => {
    const { promo } = await makeCrowd(app.t, 3, 3);
    const { code, out } = await runSmoke({ ...baseEnv(promo.code), NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:9" });
    expect(code, out).toBe(1);
    expect(stepLine(out, "session anonyme")).toMatch(/^KO /);
    expect(out).not.toContain("DELETE /api/me");
    expect(out).toMatch(/1 OK, 1 KO, \d+ non exécuté/);
  });

  it("configuration incomplète : message clair et code 2, sans aucun appel réseau", async () => {
    const n = signups;
    const { code, out } = await runSmoke({ SMOKE_BASE_URL: base });
    expect(code).toBe(2);
    expect(out).toContain("il manque SMOKE_INVITE_CODE, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY");
    expect(signups).toBe(n); // aucune connexion anonyme n'a été tentée
  });
});
