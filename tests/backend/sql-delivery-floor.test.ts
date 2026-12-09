import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

describe("plancher de livraison des Kudos (anonymat, défaut QA Q-3)", () => {
  it("la base refuse un délai minimal sous 1 h", async () => {
    await expect(t.q("update settings set flame_delivery_delay_hours_min = 0, flame_delivery_delay_hours_max = 0")).rejects.toThrow(/settings_flame_delay_floor|check/i);
  });
  it("la base refuse une grille de lots sous 15 minutes", async () => {
    await expect(t.q("update settings set flame_batch_minutes = 1")).rejects.toThrow(/settings_flame_delay_floor|check/i);
  });
  it("les réglages par défaut respectent le plancher", async () => {
    const [s] = await t.q<{ min: string; batch: number }>("select flame_delivery_delay_hours_min::text as min, flame_batch_minutes as batch from settings");
    expect(Number(s.min)).toBeGreaterThanOrEqual(1);
    expect(s.batch).toBeGreaterThanOrEqual(15);
  });
  it("un Kudo n'est jamais livré avant le plancher, même au tirage le plus défavorable", async () => {
    const now = new Date("2026-12-10T10:00:00Z");
    for (let i = 0; i < 200; i++) {
      const at = await t.rpc<string>("fl_flame_deliver_at", { p_now: now.toISOString() });
      expect(new Date(at).getTime() - now.getTime()).toBeGreaterThanOrEqual(3_600_000);
    }
  });
});
