import { afterAll, describe, expect, it } from "vitest";
import { POST as join } from "@/app/api/join/route";
import { GET as byInvite } from "@/app/api/promos/by-invite/[code]/route";
import { DEMO_INVITE_CODE, isDemoCode, isVercelProduction, loadConfig } from "@/lib/server/config";
import { call, createApp, type TestApp } from "./helpers/app";
import { makePromo } from "./helpers/seed";

/**
 * Garde « démo » : le lien de démonstration (`demo2026`, promo de seed publique) est refusé en production Vercel
 * (404, comme un lien inconnu), quoi que contienne la base ; autorisé en local, en test et en prévisualisation.
 */
const apps: TestApp[] = [];
afterAll(async () => {
  for (const a of apps) await a.close().catch(() => undefined);
});

async function appWithDemoPromo(env: Record<string, string | undefined>) {
  const app = await createApp(env);
  apps.push(app);
  const promo = await makePromo(app.t, { openThreshold: 20 });
  await app.t.q("update invites set code = $2 where code = $1", [promo.code, DEMO_INVITE_CODE]);
  return { app, promo };
}

describe("garde démo (demo2026)", () => {
  it("fonctions de configuration : le code est reconnu sans tenir compte de la casse ; seule VERCEL_ENV=production compte", () => {
    expect(isDemoCode("demo2026")).toBe(true);
    expect(isDemoCode(" DEMO2026 ")).toBe(true);
    expect(isDemoCode("demo2027")).toBe(false);
    for (const [env, expected] of [["production", true], ["preview", false], ["development", false], [undefined, false]] as const) {
      expect(isVercelProduction(loadConfig({ VERCEL_ENV: env } as unknown as NodeJS.ProcessEnv)), String(env)).toBe(expected);
    }
    // NODE_ENV=production seul (next start en local, smoke) n'est PAS la production Vercel
    expect(isVercelProduction(loadConfig({ NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv))).toBe(false);
  });

  it("production Vercel : GET by-invite et POST join avec demo2026 -> 404 not_found, aucune inscription, aucun clic compté", async () => {
    const { app, promo } = await appWithDemoPromo({ VERCEL_ENV: "production" });
    const lookup = await call<{ error: { code: string } }>(byInvite, "GET", `/api/promos/by-invite/${DEMO_INVITE_CODE}`, { params: { code: DEMO_INVITE_CODE } });
    expect(lookup.status).toBe(404);
    expect(lookup.body.error.code).toBe("not_found");
    const preview = await call(byInvite, "GET", `/api/promos/by-invite/${DEMO_INVITE_CODE}?preview=1`, { params: { code: DEMO_INVITE_CODE } });
    expect(preview.status).toBe(404);
    const user = await app.newAuthUser();
    const joined = await call<{ error: { code: string } }>(join, "POST", "/api/join", { user, body: { inviteCode: DEMO_INVITE_CODE, displayName: "Awa K.", isAdult: true } });
    expect(joined.status).toBe(404);
    expect(joined.body.error.code).toBe("not_found");
    expect(await app.t.q("select 1 from profiles where id = $1", [user.id])).toHaveLength(0);
    expect(await app.t.q("select 1 from events where promo_id = $1", [promo.id])).toHaveLength(0);
    // la casse ne contourne pas la garde
    expect((await call(byInvite, "GET", "/api/promos/by-invite/DEMO2026", { params: { code: "DEMO2026" } })).status).toBe(404);
  });

  it("hors production Vercel (local, test, prévisualisation) : le lien de démo fonctionne", async () => {
    for (const env of [undefined, "preview", "development"]) {
      const { app } = await appWithDemoPromo({ VERCEL_ENV: env });
      const lookup = await call(byInvite, "GET", `/api/promos/by-invite/${DEMO_INVITE_CODE}?preview=1`, { params: { code: DEMO_INVITE_CODE } });
      expect(lookup.status, String(env)).toBe(200);
      const user = await app.newAuthUser();
      const joined = await call(join, "POST", "/api/join", { user, body: { inviteCode: DEMO_INVITE_CODE, displayName: "Awa K.", isAdult: true } });
      expect(joined.status, String(env)).toBe(201);
    }
  });

  it("en production, les autres codes ne sont pas affectés", async () => {
    const app = await createApp({ VERCEL_ENV: "production" });
    apps.push(app);
    const promo = await makePromo(app.t);
    expect((await call(byInvite, "GET", `/api/promos/by-invite/${promo.code}?preview=1`, { params: { code: promo.code } })).status).toBe(200);
  });
});
