import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./helpers/db";
import { makePromo } from "./helpers/seed";

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.close(); });

describe("parrainage personnel sans promotion", () => {
  it("crée un lien sans communauté, déduplique les visites et attribue une inscription à la promotion choisie", async () => {
    const owner = crypto.randomUUID();
    const ownerVisitor = crypto.randomUUID();
    const guestVisitor = crypto.randomUUID();
    const guest = crypto.randomUUID();
    await t.q("insert into auth.users(id, is_anonymous, email) values ($1,false,'owner@example.test')", [owner]);

    const invite = await t.rpc<{ code: string; promo: unknown | null; joinedCount: number }>("fl_get_personal_invite", {
      p_user: owner, p_visitor: ownerVisitor,
    });
    expect(invite.code).toMatch(/^[a-f0-9]{14}$/);
    expect(invite.promo).toBeNull();
    expect(await t.rpc<boolean>("fl_discovery_referral_visit", { p_code: invite.code, p_visitor: guestVisitor, p_is_bot: false })).toBe(true);
    expect(await t.rpc<boolean>("fl_discovery_referral_visit", { p_code: invite.code, p_visitor: guestVisitor, p_is_bot: false })).toBe(true);
    expect(await t.q("select id from events where event='referral_visit' and visitor_id=$1", [guestVisitor])).toHaveLength(1);

    const promo = await makePromo(t, { openThreshold: 20 });
    await t.q("insert into auth.users(id, is_anonymous, created_at) values ($1,true,now())", [guest]);
    await t.rpc("fl_join", {
      p_user: guest, p_invite_code: promo.code, p_display_name: "Guest A.", p_visitor_id: guestVisitor,
      p_discovery_referral_code: invite.code,
    });
    const [membership] = await t.q<{ promo_id: string; discovery_referrer_id: string; referrer_id: string | null }>(
      "select promo_id, discovery_referrer_id, referrer_id from memberships where user_id=$1", [guest],
    );
    expect(membership).toMatchObject({ promo_id: promo.id, discovery_referrer_id: owner, referrer_id: null });
    const [attribution] = await t.q<{ source_owner_id: string; link_kind: string }>(
      "select source_owner_id, link_kind from events where event='signup_attributed' and user_id=$1", [guest],
    );
    expect(attribution).toEqual({ source_owner_id: owner, link_kind: "personal" });
    const updated = await t.rpc<{ signupCount: number; visitCount: number }>("fl_get_personal_invite", { p_user: owner, p_visitor: ownerVisitor });
    expect(updated).toMatchObject({ signupCount: 1, visitCount: 1 });
  });

  it("n'interdit pas une visite de robot, mais ne la comptabilise pas", async () => {
    const owner = crypto.randomUUID();
    await t.q("insert into auth.users(id, is_anonymous) values ($1,true)", [owner]);
    const invite = await t.rpc<{ code: string }>("fl_get_personal_invite", { p_user: owner });
    expect(await t.rpc<boolean>("fl_discovery_referral_visit", { p_code: invite.code, p_visitor: crypto.randomUUID(), p_is_bot: true })).toBe(true);
    expect(await t.q("select id from events where event='referral_visit' and source_owner_id=$1", [owner])).toHaveLength(0);
  });
});
