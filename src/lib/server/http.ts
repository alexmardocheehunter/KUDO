import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { ApiError, errorBody, Errors } from "./errors";
import type { AuthUser } from "./auth";
import { isAdminUser } from "./auth";
import type { ServerConfig } from "./config";
import { translateDbError, DbError } from "./db";
import { getDeps, type Deps } from "./deps";

const NO_STORE = { "Cache-Control": "private, no-store" };

export function json<T>(data: T, status = 200, headers: Record<string, string> = {}): Response {
  return NextResponse.json(data, { status, headers: { ...NO_STORE, ...headers } });
}

export function noContent(headers: Record<string, string> = {}): Response {
  return new Response(null, { status: 204, headers: { ...NO_STORE, ...headers } });
}

/**
 * Photos désactivées (PHOTOS_ENABLED absent) : `410 { "error": "photos_disabled" }` (corps volontairement
 * minimal, hors `ApiErrorBody`). Appelé EN PREMIER par les routes photo : aucun accès à la base, aucune session requise.
 */
export function photosDisabledResponse(): Response {
  return NextResponse.json({ error: "photos_disabled" }, { status: 410, headers: NO_STORE });
}

export function errorResponse(e: unknown): Response {
  let err: ApiError;
  if (e instanceof ApiError) {
    err = e;
  } else if (e instanceof ZodError) {
    const issue = e.issues[0];
    const path = issue?.path?.join(".") ?? "";
    err = new ApiError("validation", issue ? `${path ? path + " : " : ""}${issue.message}` : "Données invalides.");
  } else if (e instanceof DbError) {
    err = translateDbError(e);
  } else {
    console.error("[api] erreur inattendue", e);
    err = new ApiError("internal", "Erreur interne.");
  }
  return NextResponse.json(errorBody(err.code, err.message), {
    status: err.status,
    headers: { ...NO_STORE, ...err.headers },
  });
}

/** Refuse les requêtes d'écriture venues d'un autre site (défense CSRF en plus de SameSite=Lax). */
export function assertSameOrigin(req: Request, config: Pick<ServerConfig, "siteUrl">): void {
  const origin = req.headers.get("origin");
  if (!origin) return;
  let o: URL;
  try {
    o = new URL(origin);
  } catch {
    throw Errors.forbidden("Origine non autorisée.");
  }
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let siteHost: string | null = null;
  try {
    siteHost = new URL(config.siteUrl).host;
  } catch {
    /* siteUrl invalide : on s'en tient à l'hôte de la requête */
  }
  if (o.host === host || o.host === siteHost) return;
  throw Errors.forbidden("Origine non autorisée.");
}

type Handler<C> = (req: NextRequest, ctx: C, deps: Deps) => Promise<Response>;

/**
 * Enveloppe commune des Route Handlers : dépendances, contrôle d'origine
 * (méthodes d'écriture), conversion de toute erreur en `ApiErrorBody`.
 */
export function route<C = unknown>(handler: Handler<C>, opts: { crossOrigin?: boolean } = {}) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    try {
      const deps = getDeps();
      if (!opts.crossOrigin && req.method !== "GET" && req.method !== "HEAD") {
        assertSameOrigin(req, deps.config);
      }
      return await handler(req, ctx, deps);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

const MAX_JSON_BYTES = 32_768;

export async function readJson<T>(req: Request, schema: ZodType<T>, opts: { optional?: boolean } = {}): Promise<T> {
  const text = await req.text();
  if (text.length > MAX_JSON_BYTES) throw Errors.validation("Requête trop volumineuse.");
  let body: unknown;
  if (text.trim() === "") {
    if (!opts.optional) throw Errors.validation("Corps JSON requis.");
    body = {};
  } else {
    try {
      body = JSON.parse(text);
    } catch {
      throw Errors.validation("JSON invalide.");
    }
  }
  return schema.parse(body);
}

export function parseParam<T>(schema: ZodType<T>, value: unknown, name = "paramètre"): T {
  const r = schema.safeParse(value);
  if (!r.success) throw Errors.validation(`${name} invalide.`);
  return r.data;
}

// ─── Authentification et rôles ──────────────────────────────────────────

export async function requireUser(req: Request, deps: Deps): Promise<AuthUser> {
  const user = await deps.auth.getUser(req, "claims");
  if (!user) throw Errors.unauthenticated();
  return user;
}

export interface Staff {
  user: AuthUser;
  isAdmin: boolean;
}

/**
 * Identifie l'appelant et son statut admin. Un admin est confirmé auprès du serveur
 * d'authentification (mode strict) avant toute autorisation.
 */
export async function resolveStaff(req: Request, deps: Deps): Promise<Staff> {
  const user = await requireUser(req, deps);
  if (isAdminUser(user, deps.config)) {
    const strict = await deps.auth.getUser(req, "strict");
    if (strict && strict.id === user.id && isAdminUser(strict, deps.config)) {
      await deps.db.rpc("fl_admin_touch_staff", { p_user: strict.id, p_email: strict.googleEmail });
      return { user: strict, isAdmin: true };
    }
  }
  return { user, isAdmin: false };
}

export async function requireAdmin(req: Request, deps: Deps): Promise<AuthUser> {
  const staff = await resolveStaff(req, deps);
  if (!staff.isAdmin) throw Errors.forbidden("Réservé à l'administration.");
  return staff.user;
}

// ─── Limitation de débit ────────────────────────────────────────────────

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface RateRule {
  /** Nom de la règle, ex. « join ». */
  name: string;
  limit: number;
  windowSeconds: number;
}

/**
 * Limite de débit partagée entre toutes les instances des fonctions Vercel (compteurs en base).
 * `subject` : identifiant du joueur ou « ip » pour limiter par adresse (hachée avec un sel).
 */
export async function rateLimit(
  deps: Deps,
  req: Request,
  rule: RateRule,
  subject: { userId?: string; ip?: boolean },
): Promise<void> {
  const keys: string[] = [];
  if (subject.userId) keys.push(`${rule.name}:u:${subject.userId}`);
  if (subject.ip) {
    if (!deps.config.rateLimitSalt) {
      // production sans sel secret : on refuse plutôt que de hacher les IP avec une valeur publique
      throw new Error("RATE_LIMIT_SALT requis en production (valeur secrète, jamais celle de .env.example).");
    }
    const h = (await sha256Hex(`${deps.config.rateLimitSalt}|${clientIp(req)}`)).slice(0, 24);
    keys.push(`${rule.name}:ip:${h}`);
  }
  for (const key of keys) {
    const r = await deps.db.rpc<{ allowed: boolean; retryAfter: number }>("fl_rate_limit", {
      p_key: key,
      p_limit: rule.limit,
      p_window_seconds: rule.windowSeconds,
    });
    if (!r.allowed) {
      throw new ApiError("rate_limited", "Trop de tentatives. Réessaie dans un instant.", {
        "Retry-After": String(Math.max(1, r.retryAfter)),
      });
    }
  }
}
