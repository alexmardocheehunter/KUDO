import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdminMember, AdminReport, Me, SessionState } from "@/lib/contracts/types";
import { DELETE as deletePhoto, POST as postPhoto } from "@/app/api/me/photo/route";
import { GET as getPhoto } from "@/app/api/photos/[userId]/route";
import { GET as listPhotos } from "@/app/api/admin/photos/route";
import { POST as reviewPhoto } from "@/app/api/admin/photos/[userId]/review/route";
import { GET as getMe } from "@/app/api/me/route";
import { GET as getSession } from "@/app/api/session/route";
import { GET as adminMembers } from "@/app/api/admin/promos/[id]/members/route";
import { GET as adminReports } from "@/app/api/admin/reports/route";
import { POST as reportRoute } from "@/app/api/reports/route";
import { ADMIN_EMAIL, call, createApp, fakeJpeg, photoForm, type TestApp, type TestUser } from "./helpers/app";
import { addQuestions, makeCrowd } from "./helpers/seed";

/**
 * Photos DÉSACTIVÉES par défaut (PHOTOS_ENABLED absent) : toutes les routes photo répondent `410 { "error": "photos_disabled" }`,
 * `photoUrl` n'est jamais renseignée, même si la base contient encore un chemin de photo (données historiques).
 * Le code des photos reste en place derrière le drapeau (testé avec PHOTOS_ENABLED=true dans api-me / api-admin-photos).
 */
let app: TestApp;
let admin: TestUser;
beforeAll(async () => {
  app = await createApp(); // PHOTOS_ENABLED absent
  await addQuestions(app.t, 15, { prefix: "photos-off" });
  admin = { id: (await app.newAuthUser()).id, googleEmail: ADMIN_EMAIL };
});
afterAll(async () => {
  await app.close();
});

const GONE = { error: "photos_disabled" };

describe("photos désactivées : 410 photos_disabled", () => {
  it("POST et DELETE /api/me/photo, GET /api/photos/{id}, GET /api/admin/photos, POST /api/admin/photos/{id}/review", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const u = { id: users[0].id };
    const cases = [
      () => call(postPhoto, "POST", "/api/me/photo", { user: u, form: photoForm(fakeJpeg()) }),
      () => call(deletePhoto, "DELETE", "/api/me/photo", { user: u }),
      () => call(getPhoto, "GET", `/api/photos/${users[1].id}`, { user: u, params: { userId: users[1].id } }),
      () => call(listPhotos, "GET", "/api/admin/photos", { user: admin }),
      () => call(reviewPhoto, "POST", `/api/admin/photos/${users[1].id}/review`, { user: admin, params: { userId: users[1].id }, body: { action: "approve" } }),
    ];
    for (const run of cases) {
      const r = await run();
      expect(r.status).toBe(410);
      expect(r.body).toEqual(GONE);
      expect(r.headers.get("cache-control")).toMatch(/no-store/);
    }
    expect(app.storage.files.size).toBe(0); // rien n'a été écrit dans le stockage
  });

  it("410 même sans session ni rôle (la fonctionnalité n'existe plus : aucune fuite sur l'identité ou les droits)", async () => {
    const { users } = await makeCrowd(app.t, 3, 3);
    expect((await call(postPhoto, "POST", "/api/me/photo", { form: photoForm(fakeJpeg()) })).status).toBe(410);
    expect((await call(getPhoto, "GET", `/api/photos/${users[0].id}`, { params: { userId: users[0].id } })).status).toBe(410);
    expect((await call(listPhotos, "GET", "/api/admin/photos", { user: { id: users[0].id } })).status).toBe(410);
  });

  it("photoUrl reste null partout, même si la base contient une photo historique approuvée", async () => {
    const { promo, users } = await makeCrowd(app.t, 6, 6);
    const [owner, ...others] = users;
    await app.t.q("update profiles set photo_path = $2, photo_status = 'approved', photo_updated_at = now() where id = $1", [owner.id, `${owner.id}/avatar-1.jpg`]);
    const me = await call<Me>(getMe, "GET", "/api/me", { user: { id: owner.id } });
    expect(me.body.photoUrl).toBeNull();
    // les camarades ne voient pas non plus de photo dans leurs tirages
    const seen: string[] = [];
    for (const o of others.slice(0, 3)) {
      const s = (await call<SessionState>(getSession, "GET", "/api/session", { user: { id: o.id } })).body;
      if (s.status === "active") for (const c of s.candidates) seen.push(JSON.stringify(c.photoUrl));
    }
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set(["null"]));
    // vues d'administration
    const members = await call<AdminMember[]>(adminMembers, "GET", `/api/admin/promos/${promo.id}/members`, { user: admin, params: { id: promo.id } });
    expect(members.body.find((m) => m.userId === owner.id)?.photoUrl ?? null).toBeNull();
    for (const r of others.slice(0, 3)) await call(reportRoute, "POST", "/api/reports", { user: { id: r.id }, body: { kind: "fake_profile", targetUserId: owner.id } });
    const reports = await call<AdminReport[]>(adminReports, "GET", "/api/admin/reports", { user: admin });
    expect(reports.body.find((r) => r.targetUserId === owner.id)?.targetPhotoUrl ?? null).toBeNull();
    // aucune URL de photo nulle part dans ces JSON
    expect(JSON.stringify([me.body, members.body, reports.body])).not.toContain("/api/photos/");
  });
});
