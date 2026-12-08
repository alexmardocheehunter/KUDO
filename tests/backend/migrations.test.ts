import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

describe("migrations", () => {
  it("s'appliquent dans l'ordre sur une base vierge", async () => {
    const [{ n }] = await t.q<{ n: string }>("select count(*)::text n from information_schema.tables where table_schema = 'public'");
    expect(Number(n)).toBeGreaterThanOrEqual(20);
  });
});
