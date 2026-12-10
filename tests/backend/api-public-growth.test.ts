import QRCode from "qrcode";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as personalInviteQr } from "@/app/api/me/invite/qr/route";
import { GET as personalInvite } from "@/app/api/me/invite/route";
import { GET as publicQr } from "@/app/api/qr/public/route";
import { GET as publicSearch } from "@/app/api/promos/search/route";
import { POST as publicEvent } from "@/app/api/public-events/route";
import { GET as discoveryReferral } from "@/app/r/[code]/route";
import { call, createApp, SITE, type TestApp } from "./helpers/app";
import { makePromo } from "./helpers/seed";

let app: TestApp;
beforeAll(async () => { app = await createApp(); });
afterAll(async () => { await app.close(); });

describe("acquisition publique", () => {
  it("sert un QR public stable et disponible sans authentification", async () => {
    const first = await call<Uint8Array>(publicQr, "GET", "/api/qr/public");
    const second = await call<Uint8Array>(publicQr, "GET", "/api/qr/public");
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toContain("image/svg+xml");
    expect(first.headers.get("cache-control")).toContain("public");
    expect(Buffer.from(first.body).equals(Buffer.from(second.body))).toBe(true);
  });

  it("cherche une communauté publiquement et ne renvoie que ses informations de progression", async () => {
    const promo = await makePromo(app.t, { etablissement: "Université Kudo", filiere: "Informatique", niveau: "L2", annee: "2026-2027", openThreshold: 20 });
    const result = await call<Array<Record<string, unknown>>>(publicSearch, "GET", "/api/promos/search?etablissement=Université%20Kudo");
    expect(result.status).toBe(200);
    expect(result.body[0]).toMatchObject({ id: promo.id, memberCount: 0, openThreshold: 20, isOpen: false });
    expect(Object.keys(result.body[0]).sort()).toEqual(["annee", "etablissement", "filiere", "id", "inviteCode", "isOpen", "label", "memberCount", "missing", "niveau", "openThreshold"].sort());
  });

  it("enregistre les événements publics sans compte et pose un identifiant visiteur", async () => {
    const result = await call(publicEvent, "POST", "/api/public-events", { body: { event: "landing_view" } });
    expect(result.status).toBe(204);
    const cookie = result.headers.get("set-cookie");
    expect(cookie).toMatch(/^fl_vid=/);
    const visitor = cookie!.split(";")[0].split("=")[1];
    expect(await app.t.q("select id from events where event='landing_view' and visitor_id=$1", [visitor])).toHaveLength(1);
  });

  it("redirige le lien personnel sans promo vers la découverte et conserve l'attribution", async () => {
    const owner = await app.newAuthUser();
    const invite = await app.t.rpc<{ code: string; promo: null }>("fl_get_personal_invite", { p_user: owner.id });
    const result = await call(discoveryReferral, "GET", `/r/${invite.code}`, { params: { code: invite.code } });
    expect(result.status).toBe(303);
    expect(result.headers.get("location")).toBe(`${SITE}/decouvrir?source=personal_referral`);
    expect(result.headers.get("set-cookie")).toContain(`kudo_ref=${invite.code}`);
    expect(await app.t.q("select id from events where event='referral_visit' and source_owner_id=$1", [owner.id])).toHaveLength(1);
  });

  it("le QR personnel sans promo encode exactement la même URL que le lien partagé", async () => {
    const owner = await app.newAuthUser();
    const invite = await call<{ code: string; url: string; promo: null }>(personalInvite, "GET", "/api/me/invite", { user: owner });
    expect(invite.status).toBe(200);
    const qr = await call<Uint8Array>(personalInviteQr, "GET", "/api/me/invite/qr", { user: owner });
    expect(qr.status).toBe(200);
    const expected = await QRCode.toString(invite.body.url, { type: "svg", errorCorrectionLevel: "M", margin: 1, width: 280 });
    expect(Buffer.from(qr.body).toString("utf8")).toBe(expected);
  });
});
