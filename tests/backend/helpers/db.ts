import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { DbError, wrapRawRpc, type Db } from "@/lib/server/db";

const ROOT = path.resolve(__dirname, "../../..");
const MIGRATIONS = path.join(ROOT, "supabase/migrations");

export interface TestDb {
  pg: PGlite;
  /** Implémentation de `Db` : appelle les fonctions fl_* en tant que `service_role`, comme PostgREST. */
  db: Db;
  /** Requête SQL directe en superutilisateur (préparation / vérification). */
  q<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Appel brut d'une fonction fl_* (arguments nommés), avec `p_now` éventuel. */
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>;
  /** Exécute `fn` en tant que `authenticated` avec auth.uid() = userId (test de RLS). */
  asUser<T>(userId: string, fn: () => Promise<T>): Promise<T>;
  /** Exécute `fn` en tant que `anon`. */
  asAnon<T>(fn: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const prep = (v: unknown) =>
  v !== null && typeof v === "object" && !(v instanceof Date) ? JSON.stringify(v) : v instanceof Date ? v.toISOString() : v;

export async function createTestDb(): Promise<TestDb> {
  const pg = new PGlite();
  await pg.exec(readFileSync(path.join(__dirname, "stub.sql"), "utf8"));
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    try {
      await pg.exec(readFileSync(path.join(MIGRATIONS, f), "utf8"));
    } catch (e) {
      throw new Error(`Migration ${f} : ${(e as Error).message}`);
    }
  }

  const q = async <T,>(sql: string, params: unknown[] = []) => (await pg.query(sql, params.map(prep))).rows as T[];

  const rawRpc = async (fn: string, args: Record<string, unknown> = {}) => {
    const keys = Object.keys(args).filter((k) => args[k] !== undefined);
    const call = `public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`;
    await pg.exec("set role service_role");
    try {
      const res = await pg.query(`select ${call} as data`, keys.map((k) => prep(args[k])));
      const data = (res.rows[0] as { data?: unknown } | undefined)?.data;
      return data === "" ? null : data;
    } catch (e) {
      const err = e as { message: string; code?: string; detail?: string };
      throw new DbError(err.message, err.code, err.detail);
    } finally {
      await pg.exec("reset role");
    }
  };

  const withRole = async <T,>(role: string, userId: string | null, fn: () => Promise<T>): Promise<T> => {
    await pg.exec(`set role ${role}`);
    if (userId) await pg.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: userId })]);
    try {
      return await fn();
    } finally {
      await pg.exec("reset role");
      await pg.exec("select set_config('request.jwt.claims', '', false)");
    }
  };

  return {
    pg,
    db: wrapRawRpc(rawRpc),
    q,
    rpc: async <T,>(fn: string, args: Record<string, unknown> = {}) => (await rawRpc(fn, args)) as T,
    asUser: (userId, fn) => withRole("authenticated", userId, fn),
    asAnon: (fn) => withRole("anon", null, fn),
    close: () => pg.close(),
  };
}
