import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Me } from "@/lib/contracts/types";
import { DELETE as deleteMe, GET as getMe, PATCH as patchMe } from "@/app/api/me/route";
import { DELETE as deletePhoto, POST as postPhoto } from "@/app/api/me/photo/route";
import { GET as getPhoto } from "@/app/api/photos/[userId]/route";
import { GET as getInvite } from "@/app/api/me/invite/route";
import { POST as answerRoute } from "@/app/api/session/answer/route";
import { GET as getSession } from "@/app/api/session/route";
import { ADMIN_EMAIL, call, createApp, fakeJpeg, fakePng, photoForm, type TestApp } from "./helpers/app";
import { addQuestions, makeCrowd } from "./helpers/seed";

let app: TestApp;
beforeAll(async () => {
  app = await createApp({ PHOTOS_ENABLED: "true" }); // ADAPTÉ (v2) : les photos sont désactivées par défaut ; ces tests couvrent le code conservé derrière le drapeau
  await addQuestions(app.t, 15, { prefix: "api-me" });
});
afterAll(async () => {
  await app.close();
});

const upload = (userId: string, form: FormData) => call<{ photoUrl: string; error?: { code: string } }>(postPhoto, "POST", "/api/me/photo", { user: { id: userId }, form });

describe("PATCH /api/me", () => {
  it("modifie le prénom, le surnom et les réglages ; le filtre de prénoms s'applique", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const u = { id: users[0].id };
    const ok = await call<Me>(patchMe, "PATCH", "/api/me", { user: u, body: { displayName: "Yao K.", classNickname: "Le Prof", hiddenFromPolls: true, notificationsEnabled: true } });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ displayName: "Yao K.", classNickname: "Le Prof", hiddenFromPolls: true, notificationsEnabled: true });

    const bad = await call<{ error: { code: string } }>(patchMe, "PATCH", "/api/me", { user: u, body: { displayName: "Sale Con" } });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe("name_not_allowed");
    expect((await call(patchMe, "PATCH", "/api/me", { user: u, body: {} })).status).toBe(200);
    expect((await call(patchMe, "PATCH", "/api/me", { user: u, body: { displayName: "X" } })).status).toBe(422);
    expect((await call(patchMe, "PATCH", "/api/me", { body: { displayName: "Yao K." } })).status).toBe(401);
    expect((await call(getMe, "GET", "/api/me", { user: u })).body).toMatchObject({ displayName: "Yao K.", hiddenFromPolls: true });
  });

  it("GET /api/me : compte authentifié sans promo et profil synthétique pour l'admin", async () => {
    const stranger = await app.newAuthUser();
    expect((await call<Me>(getMe, "GET", "/api/me", { user: stranger })).body).toMatchObject({ id: stranger.id, promo: null, isAdmin: false });
    const admin = await app.newAuthUser();
    const r = await call<Me>(getMe, "GET", "/api/me", { user: { id: admin.id, googleEmail: ADMIN_EMAIL } });
    expect(r.status).toBe(200);
    expect(r.body.isAdmin).toBe(true);
  });

  it("GET /api/me/invite : lien personnel avec compteur", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const r = await call<{ code: string; url: string; joinedCount: number }>(getInvite, "GET", "/api/me/invite", { user: { id: users[0].id } });
    expect(r.status).toBe(200);
    expect(r.body.url).toBe(`https://flamme.test/j/${r.body.code}`);
    expect(r.body.joinedCount).toBe(0);
  });
});

describe("photos de profil", () => {
  it("envoi : métadonnées JPEG retirées, stockage privé, URL versionnée, lecture par la promo uniquement", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const [owner, mate] = users;
    const r = await upload(owner.id, photoForm(fakeJpeg()));
    expect(r.status).toBe(200);
    expect(r.body.photoUrl).toMatch(new RegExp(`^/api/photos/${owner.id}\\?v=\\d+$`));

    const stored = [...app.storage.files.entries()].find(([k]) => k.startsWith(`${owner.id}/`))!;
    expect(stored[1].mime).toBe("image/jpeg");
    expect(Buffer.from(stored[1].bytes).includes(Buffer.from("GPS-SECRET-LOCATION"))).toBe(false);
    const [{ photo_status }] = await app.t.q<{ photo_status: string }>("select photo_status from profiles where id=$1", [owner.id]);
    expect(photo_status).toBe("unchecked");
    expect((await call<Me>(getMe, "GET", "/api/me", { user: { id: owner.id } })).body.photoUrl).toBe(r.body.photoUrl);

    const path = r.body.photoUrl;
    const seen = await call<Uint8Array>(getPhoto, "GET", path, { user: { id: mate.id }, params: { userId: owner.id } });
    expect(seen.status).toBe(200);
    expect(seen.headers.get("content-type")).toBe("image/jpeg");
    expect(seen.headers.get("x-content-type-options")).toBe("nosniff");
    expect(seen.headers.get("cache-control")).toMatch(/^private/);

    const outsider = (await makeCrowd(app.t, 3, 3)).users[0];
    expect((await call(getPhoto, "GET", path, { user: { id: outsider.id }, params: { userId: owner.id } })).status).toBe(404);
    expect((await call(getPhoto, "GET", path, { params: { userId: owner.id } })).status).toBe(401);
    expect((await call(getPhoto, "GET", "/api/photos/nope", { user: { id: mate.id }, params: { userId: "nope" } })).status).toBe(422);
  });

  it("remplacement : l'ancien fichier est supprimé et la version change ; suppression de la photo", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const owner = users[0];
    const first = await upload(owner.id, photoForm(fakePng()));
    await new Promise((r) => setTimeout(r, 5));
    const second = await upload(owner.id, photoForm(fakeJpeg(300)));
    expect(second.body.photoUrl).not.toBe(first.body.photoUrl);
    expect([...app.storage.files.keys()].filter((k) => k.startsWith(`${owner.id}/`))).toHaveLength(1);

    const del = await call(deletePhoto, "DELETE", "/api/me/photo", { user: { id: owner.id } });
    expect(del.status).toBe(204);
    expect([...app.storage.files.keys()].filter((k) => k.startsWith(`${owner.id}/`))).toHaveLength(0);
    expect((await call<Me>(getMe, "GET", "/api/me", { user: { id: owner.id } })).body.photoUrl).toBeNull();
  });

  it("refus : fichier qui n'est pas une image, trop lourd, trop petit, non multipart, champ manquant, modérateur", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const u = users[0].id;
    const text = await upload(u, photoForm(new TextEncoder().encode("<script>alert(1)</script>".repeat(50)), "image/jpeg", "x.jpg"));
    expect(text.status).toBe(422);
    expect(text.body.error?.code).toBe("photo_rejected");
    const svg = await upload(u, photoForm(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"), "image/svg+xml", "x.svg"));
    expect(svg.body.error?.code).toBe("photo_rejected");
    const heavy = await upload(u, photoForm(fakeJpeg(256, 320 * 1024)));
    expect(heavy.body.error?.code).toBe("photo_rejected");
    const tiny = await upload(u, photoForm(fakeJpeg(16)));
    expect(tiny.body.error?.code).toBe("photo_rejected");

    const json = await call<{ error: { code: string } }>(postPhoto, "POST", "/api/me/photo", { user: { id: u }, body: { file: "x" } });
    expect(json.status).toBe(422);
    expect(json.body.error.code).toBe("validation");
    const empty = await call<{ error: { code: string } }>(postPhoto, "POST", "/api/me/photo", { user: { id: u }, form: new FormData() });
    expect(empty.body.error.code).toBe("validation");
    expect((await call(postPhoto, "POST", "/api/me/photo", { form: photoForm(fakeJpeg()) })).status).toBe(401);

    app.moderator.verdict = { verdict: "rejected", reason: "test" };
    const refused = await upload(u, photoForm(fakeJpeg()));
    expect(refused.body.error?.code).toBe("photo_rejected");
    expect([...app.storage.files.keys()].filter((k) => k.startsWith(`${u}/`))).toHaveLength(0);
    app.moderator.verdict = { verdict: "approved" };
    const ok = await upload(u, photoForm(fakeJpeg()));
    expect(ok.status).toBe(200);
    const [{ photo_status }] = await app.t.q<{ photo_status: string }>("select photo_status from profiles where id=$1", [u]);
    expect(photo_status).toBe("approved");
    app.moderator.verdict = { verdict: "unchecked" };
  });
});

describe("DELETE /api/me", () => {
  it("supprime le compte et toutes les données : photo, votes, flammes, profil, compte d'authentification, cookie visiteur", async () => {
    const { users } = await makeCrowd(app.t, 6, 6);
    const [leaver, other] = users;
    await upload(leaver.id, photoForm(fakeJpeg()));
    // le partant a voté une fois : sa flamme reste chez le destinataire, sans lien avec lui
    const s = (await call<{ sessionId: string; question: { id: string }; candidates: Array<{ userId: string }> }>(getSession, "GET", "/api/session", { user: { id: leaver.id } })).body;
    const vote = await call(answerRoute, "POST", "/api/session/answer", {
      user: { id: leaver.id }, body: { sessionId: s.sessionId, questionId: s.question.id, action: "vote", candidateId: s.candidates[0].userId },
    });
    expect(vote.status).toBe(200);

    const before = app.signedOut.length;
    const r = await call(deleteMe, "DELETE", "/api/me", { user: { id: leaver.id } });
    expect(r.status).toBe(204);
    expect(r.headers.get("set-cookie")).toMatch(/fl_vid=;.*Max-Age=0/);
    expect(app.signedOut.length).toBe(before + 1);
    expect([...app.storage.files.keys()].filter((k) => k.startsWith(`${leaver.id}/`))).toHaveLength(0);

    for (const [table, col] of [["auth.users", "id"], ["profiles", "id"], ["memberships", "user_id"], ["poll_sessions", "user_id"], ["blocks", "blocker_id"]] as const) {
      const [{ n }] = await app.t.q<{ n: string }>(`select count(*)::text n from ${table} where ${col}=$1`, [leaver.id]);
      expect(Number(n), table).toBe(0);
    }
    const [{ n: voterRefs }] = await app.t.q<{ n: string }>("select count(*)::text n from votes where voter_id=$1", [leaver.id]);
    expect(Number(voterRefs)).toBe(0);
    // le reste de la promo est intact
    expect((await call<Me>(getMe, "GET", "/api/me", { user: { id: other.id } })).status).toBe(200);
    // le compte supprimé n'a plus de profil
    expect((await call(getMe, "GET", "/api/me", { user: { id: leaver.id } })).status).toBe(404);
  });
});
