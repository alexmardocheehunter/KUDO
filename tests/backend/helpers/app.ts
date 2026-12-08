import { NextRequest } from "next/server";
import type { PushPayload } from "@/lib/contracts/types";
import type { AuthMode, AuthProvider, AuthUser } from "@/lib/server/auth";
import { loadConfig, type ServerConfig } from "@/lib/server/config";
import { setDepsForTests, type Deps } from "@/lib/server/deps";
import { invalidateForbiddenWords } from "@/lib/server/names";
import type { ImageModerator, ModerationVerdict } from "@/lib/server/moderation";
import type { PushOutcome, PushSender, PushTarget } from "@/lib/server/push";
import type { AvatarStorage } from "@/lib/server/storage";
import { createTestDb, type TestDb } from "./db";

export const SITE = "https://flamme.test";
export const ADMIN_EMAIL = "alex@example.test";
export const CRON_SECRET = "test-cron-secret-0123456789";

/** Stockage mémoire des photos. */
export class MemoryStorage implements AvatarStorage {
  readonly files = new Map<string, { bytes: Uint8Array; mime: string }>();
  async put(path: string, bytes: Uint8Array, mime: string) {
    this.files.set(path, { bytes, mime });
  }
  async get(path: string) {
    return this.files.get(path) ?? null;
  }
  async remove(paths: string[]) {
    for (const p of paths) this.files.delete(p);
  }
  async removeAllForUser(userId: string) {
    for (const k of [...this.files.keys()]) if (k.startsWith(`${userId}/`)) this.files.delete(k);
  }
}

export class FakePush implements PushSender {
  readonly sent: Array<{ target: PushTarget; payload: PushPayload }> = [];
  outcome: PushOutcome = "ok";
  async send(target: PushTarget, payload: PushPayload) {
    this.sent.push({ target, payload });
    return this.outcome;
  }
}

export class FakeModerator implements ImageModerator {
  verdict: ModerationVerdict = { verdict: "unchecked" };
  async moderate() {
    return this.verdict;
  }
}

export interface TestUser {
  id: string;
  anonymous?: boolean;
  /** E-mail du jeton (mode claims). */
  email?: string;
  /** E-mail de l'identité Google liée (mode strict). */
  googleEmail?: string;
}

const USER_HEADER = "x-test-user";

/** Authentification factice : l'appelant est décrit par l'en-tête `x-test-user` (JSON). */
function fakeAuth(t: TestDb, signedOut: string[]): AuthProvider {
  return {
    async getUser(request: Request, mode: AuthMode = "claims"): Promise<AuthUser | null> {
      const raw = request.headers.get(USER_HEADER);
      if (!raw) return null;
      const u = JSON.parse(raw) as TestUser;
      const google = !!u.googleEmail;
      return {
        id: u.id,
        isAnonymous: u.anonymous ?? !google,
        email: u.email ?? u.googleEmail ?? null,
        providers: google ? ["google"] : ["anonymous"],
        googleEmail: mode === "strict" ? (u.googleEmail?.toLowerCase() ?? null) : null,
      };
    },
    async deleteUser(userId: string) {
      await t.q("delete from auth.users where id = $1", [userId]);
    },
    async signOut() {
      signedOut.push("signOut");
    },
  };
}

export interface TestApp {
  t: TestDb;
  deps: Deps;
  storage: MemoryStorage;
  push: FakePush;
  moderator: FakeModerator;
  signedOut: string[];
  /** Crée un compte d'authentification anonyme (sans profil). */
  newAuthUser(): Promise<TestUser>;
  close(): Promise<void>;
}

export async function createApp(env: Record<string, string | undefined> = {}): Promise<TestApp> {
  const t = await createTestDb();
  const storage = new MemoryStorage();
  const push = new FakePush();
  const moderator = new FakeModerator();
  const signedOut: string[] = [];
  const config: ServerConfig = loadConfig({
    NEXT_PUBLIC_SITE_URL: SITE,
    ADMIN_EMAILS: ADMIN_EMAIL,
    CRON_SECRET,
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: "BTestPublicKey-0123456789",
    VAPID_PRIVATE_KEY: "test-private-key-0123456789",
    VAPID_SUBJECT: "mailto:test@example.test",
    RATE_LIMIT_SALT: "test-salt",
    ...env,
  } as unknown as NodeJS.ProcessEnv);
  const deps: Deps = { db: t.db, auth: fakeAuth(t, signedOut), storage, push, moderator, config };
  setDepsForTests(deps);
  invalidateForbiddenWords(t.db);
  return {
    t,
    deps,
    storage,
    push,
    moderator,
    signedOut,
    async newAuthUser() {
      const id = crypto.randomUUID();
      await t.q("insert into auth.users (id, is_anonymous) values ($1, true)", [id]);
      return { id };
    },
    async close() {
      setDepsForTests(null);
      await t.close();
    },
  };
}

export interface CallOptions {
  user?: TestUser;
  body?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
  /** Paramètres de route dynamiques (`{ code: "ab12" }`). */
  params?: Record<string, string>;
}

type RouteFn = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

export interface ApiResult<T = unknown> {
  status: number;
  headers: Headers;
  body: T;
  res: Response;
}

/** Appelle un Route Handler comme le ferait Next.js (sans serveur HTTP). */
export async function call<T = unknown>(handler: unknown, method: string, url: string, opts: CallOptions = {}): Promise<ApiResult<T>> {
  const headers = new Headers({ origin: SITE, host: new URL(SITE).host, "user-agent": "Mozilla/5.0 (Linux; Android 13) Chrome/120", ...opts.headers });
  if (opts.user) headers.set(USER_HEADER, JSON.stringify(opts.user));
  let body: BodyInit | undefined;
  if (opts.form) {
    body = opts.form;
  } else if (opts.body !== undefined) {
    body = typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
  }
  const req = new NextRequest(new URL(url, SITE), { method, headers, body });
  const res = await (handler as RouteFn)(req, { params: Promise.resolve(opts.params ?? {}) });
  const ct = res.headers.get("content-type") ?? "";
  let parsed: unknown = null;
  if (res.status !== 204) {
    if (ct.includes("application/json")) parsed = await res.json();
    else if (ct.startsWith("image/")) parsed = new Uint8Array(await res.arrayBuffer());
    else parsed = await res.text();
  }
  return { status: res.status, headers: res.headers, body: parsed as T, res };
}

/** Octets d'une image minimale mais valide pour les contrôles d'en-tête (voir src/lib/server/photo.ts). */
export function fakeJpeg(size = 256, padding = 2000): Uint8Array {
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, size >> 8, size & 255, size >> 8, size & 255, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01];
  // APP1 « Exif » avec une fausse position GPS : doit disparaître au stockage
  const exif = [...Buffer.from("Exif\0\0GPS-SECRET-LOCATION")];
  const app1 = [0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 255, ...exif];
  const scan = [0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00];
  return new Uint8Array([0xff, 0xd8, ...app1, ...sof, ...scan, ...new Array(padding).fill(0x11), 0xff, 0xd9]);
}

export function fakePng(w = 256, h = 256, padding = 2000): Uint8Array {
  const be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...be(w), ...be(h), 8, 2, 0, 0, 0, 0, 0, 0, 0,
    ...new Array(padding).fill(0x22),
  ]);
}

export function photoForm(bytes: Uint8Array, type = "image/jpeg", name = "photo.jpg"): FormData {
  const fd = new FormData();
  fd.append("file", new Blob([bytes as BlobPart], { type }), name);
  return fd;
}
