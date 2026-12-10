import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";

/**
 * F2 — privilèges des fonctions. Test de CI : aucune fonction de `public` / `app_private` n'est exécutable par
 * `anon` / `authenticated`, hors la liste d'exceptions DOCUMENTÉE dans docs/DB-CONTRACT.md (§ 5), et une fonction
 * créée APRÈS les migrations (par `postgres` ou par `supabase_admin`, les deux créateurs réels sur Supabase) naît fermée.
 */

const ROOT = path.resolve(__dirname, "../..");
const CONTRACT = readFileSync(path.join(ROOT, "docs/DB-CONTRACT.md"), "utf8");

/** Exceptions documentées : lignes « * `schema.fonction()` » de la section 5 de DB-CONTRACT.md. */
function documentedExceptions(): string[] {
  const start = CONTRACT.indexOf("## 5. Exceptions de privilèges");
  expect(start, "section 5 introuvable dans DB-CONTRACT.md").toBeGreaterThanOrEqual(0);
  const rest = CONTRACT.slice(start + 3);
  const end = rest.search(/\n## /);
  const body = end === -1 ? rest : rest.slice(0, end);
  return [...body.matchAll(/^\* `([a-z_]+\.[a-z_]+\(\))`/gm)].map((m) => m[1]);
}

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

interface FnRow {
  fn: string;
  anon: boolean;
  authenticated: boolean;
  service: boolean;
  public_: boolean;
  definer: boolean;
  config: string[] | null;
}
const functions = () =>
  t.q<FnRow>(
    `select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as fn,
            has_function_privilege('anon', p.oid, 'execute') as anon,
            has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
            has_function_privilege('service_role', p.oid, 'execute') as service,
            coalesce((select bool_or(a.grantee = 0 and a.privilege_type = 'EXECUTE')
                      from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a), false) as public_,
            p.prosecdef as definer,
            p.proconfig as config
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'app_private') and p.prokind = 'f'
     order by 1`,
  );
const bare = (sig: string) => sig.replace(/\(.*$/, "()");

describe("F2 — aucune fonction exécutable par anon / authenticated (hors exceptions documentées)", () => {
  it("la liste d'exceptions documentée contient exactement les deux aides RLS", () => {
    expect(documentedExceptions().sort()).toEqual(["app_private.my_promo_ids()", "app_private.promo_mate_ids()"]);
  });

  it("toutes les fonctions de public et app_private sont fermées à anon, authenticated et PUBLIC", async () => {
    const exc = new Set(documentedExceptions());
    const rows = await functions();
    expect(rows.length).toBeGreaterThan(60);
    const open = rows.filter((r) => !exc.has(bare(r.fn)) && (r.anon || r.authenticated || r.public_));
    expect(open.map((r) => r.fn)).toEqual([]);
  });

  it("les exceptions (aides RLS) ne sont exécutables que par authenticated, jamais par anon ni PUBLIC", async () => {
    const rows = await functions();
    for (const e of documentedExceptions()) {
      const r = rows.find((x) => bare(x.fn) === e);
      expect(r, e).toBeTruthy();
      expect(r!.authenticated, `${e} : authenticated`).toBe(true);
      expect(r!.anon, `${e} : anon`).toBe(false);
      expect(r!.public_, `${e} : PUBLIC`).toBe(false);
    }
  });

  it("service_role peut exécuter toutes les fonctions (grant explicite)", async () => {
    const rows = await functions();
    expect(rows.filter((r) => !r.service).map((r) => r.fn)).toEqual([]);
  });

  it("anon ne peut appeler concrètement aucune fonction fl_* ni aide RLS ; authenticated non plus (sauf aides RLS)", async () => {
    await expect(t.asAnon(() => t.q("select public.fl_get_flames($1)", [crypto.randomUUID()]))).rejects.toThrow(/permission denied/);
    await expect(t.asAnon(() => t.q("select * from app_private.my_promo_ids()"))).rejects.toThrow(/permission denied/);
    await expect(t.asUser(crypto.randomUUID(), () => t.q("select public.fl_housekeeping()"))).rejects.toThrow(/permission denied/);
    await expect(t.asUser(crypto.randomUUID(), () => t.q("select public.fl_admin_kpis()"))).rejects.toThrow(/permission denied/);
  });
});

describe("F2 — PoC « fonction future » (créée après les migrations)", () => {
  it("une fonction SECURITY DEFINER créée plus tard par postgres n'est exécutable ni par anon ni par authenticated", async () => {
    await t.q("create function public.fl_future_leak() returns int language sql security definer set search_path = public, pg_temp as $$ select 1 $$");
    const [r] = await t.q<{ anon: boolean; auth: boolean; pub: boolean }>(
      `select has_function_privilege('anon', 'public.fl_future_leak()', 'execute') as anon,
              has_function_privilege('authenticated', 'public.fl_future_leak()', 'execute') as auth,
              has_function_privilege('public', 'public.fl_future_leak()', 'execute') as pub`,
    );
    expect(r).toEqual({ anon: false, auth: false, pub: false });
    await expect(t.asAnon(() => t.q("select public.fl_future_leak()"))).rejects.toThrow(/permission denied/);
    // le serveur (service_role) peut l'utiliser tout de suite
    const [{ s }] = await t.q<{ s: boolean }>("select has_function_privilege('service_role', 'public.fl_future_leak()', 'execute') as s");
    expect(s).toBe(true);
  });

  it("idem pour une fonction créée par supabase_admin (l'autre créateur réel sur Supabase), dans public et app_private", async () => {
    await t.pg.exec("set role supabase_admin");
    try {
      await t.pg.exec("create function public.fl_future_admin() returns int language sql security definer set search_path = public, pg_temp as $$ select 1 $$");
      await t.pg.exec("create function app_private.future_admin() returns int language sql security definer set search_path = public, pg_temp as $$ select 1 $$");
    } finally {
      await t.pg.exec("reset role");
    }
    for (const fn of ["public.fl_future_admin()", "app_private.future_admin()"]) {
      const [r] = await t.q<{ anon: boolean; auth: boolean; pub: boolean }>(
        `select has_function_privilege('anon', '${fn}', 'execute') as anon,
                has_function_privilege('authenticated', '${fn}', 'execute') as auth,
                has_function_privilege('public', '${fn}', 'execute') as pub`,
      );
      expect({ fn, ...r }).toEqual({ fn, anon: false, auth: false, pub: false });
    }
    await expect(t.asAnon(() => t.q("select public.fl_future_admin()"))).rejects.toThrow(/permission denied/);
  });

  it("une fonction future qui ne figure pas dans la liste d'exceptions est détectée par le test de CI (il échouerait)", async () => {
    // on rouvre volontairement la fonction témoin : le contrôle de CI doit la trouver
    await t.q("grant execute on function public.fl_future_leak() to anon");
    try {
      const exc = new Set(documentedExceptions());
      const open = (await functions()).filter((r) => !exc.has(bare(r.fn)) && (r.anon || r.authenticated || r.public_));
      expect(open.map((r) => r.fn)).toContain("public.fl_future_leak()");
    } finally {
      await t.q("revoke execute on function public.fl_future_leak() from anon");
    }
  });
});

describe("F2 — search_path figé sur toute fonction SECURITY DEFINER", () => {
  it("toute SECURITY DEFINER de public / app_private porte un search_path qui se termine par pg_temp", async () => {
    const rows = (await functions()).filter((r) => r.definer);
    expect(rows.length).toBeGreaterThan(50);
    const bad = rows.filter((r) => {
      const sp = (r.config ?? []).find((c) => c.startsWith("search_path="));
      return !sp || !/pg_temp$/.test(sp) || !/public/.test(sp);
    });
    expect(bad.map((r) => r.fn)).toEqual([]);
  });

  it("le bloc de durcissement répare une SECURITY DEFINER sans search_path (et la ferme)", async () => {
    await t.q("create function public.fl_no_path() returns int language sql security definer as $$ select 1 $$");
    await t.q("select app_private.fl_harden_functions()");
    const [r] = (await functions()).filter((x) => x.fn === "public.fl_no_path()");
    expect((r.config ?? []).some((c) => c.startsWith("search_path="))).toBe(true);
    expect(r.anon || r.authenticated || r.public_).toBe(false);
    expect(r.service).toBe(true);
  });

  it("le bloc de durcissement est idempotent (aucun changement de droit au second passage)", async () => {
    const snap = async () => JSON.stringify((await t.q("select p.oid::regprocedure::text as f, p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','app_private') order by 1")));
    const before = await snap();
    await t.q("select app_private.fl_harden_functions()");
    expect(await snap()).toBe(before);
  });
});

describe("F2 — privilèges par défaut et dernière migration", () => {
  it("pg_default_acl : plus aucun droit par défaut sur les fonctions pour anon / authenticated, et PUBLIC révoqué pour postgres et supabase_admin", async () => {
    const rows = await t.q<{ role: string; schema: string | null; acl: string }>(
      `select r.rolname as role, n.nspname as schema, d.defaclacl::text as acl
       from pg_default_acl d join pg_roles r on r.oid = d.defaclrole left join pg_namespace n on n.oid = d.defaclnamespace
       where d.defaclobjtype = 'f'`,
    );
    for (const r of rows) {
      expect(r.acl, `${r.role}/${r.schema ?? "global"}`).not.toMatch(/(^|[{,"])(anon|authenticated)=/);
    }
    for (const role of ["postgres", "supabase_admin"]) {
      const global = rows.find((r) => r.role === role && r.schema === null);
      expect(global, `droits par défaut globaux de ${role}`).toBeTruthy();
      // le droit EXECUTE de PUBLIC (entrée « =X/role ») ne doit plus y figurer
      expect(global!.acl).not.toMatch(/(^|[{,"])=X\//);
    }
  });

  it("la dernière migration relance le bloc de durcissement (le dernier fichier l'appelle)", () => {
    const files = readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();
    const last = readFileSync(path.join(ROOT, "supabase/migrations", files[files.length - 1]), "utf8");
    expect(last).toMatch(/app_private\.fl_harden_functions\(\)/);
  });
});

describe("Le service_role ne va jamais côté navigateur", () => {
  it("aucune variable NEXT_PUBLIC_* ne porte la clé service dans le code, la config ou les exemples", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.name === "node_modules" || e.name === ".next" ? [] : e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)],
      );
    const files = [
      ...walk(path.join(ROOT, "src")),
      ...["next.config.ts", ".env.example", "vercel.json"].map((f) => path.join(ROOT, f)).filter((f) => { try { readFileSync(f); return true; } catch { return false; } }),
    ];
    const offenders = files.filter((f) => /NEXT_PUBLIC_[A-Z0-9_]*SERVICE/i.test(readFileSync(f, "utf8")));
    expect(offenders.map((f) => path.relative(ROOT, f))).toEqual([]);
  });
});
