import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdminPhoto, AdminSettings, Me } from "@/lib/contracts/types";
import { GET as listPhotos } from "@/app/api/admin/photos/route";
import { POST as reviewPhoto } from "@/app/api/admin/photos/[userId]/review/route";
import { POST as postPhoto } from "@/app/api/me/photo/route";
import { GET as getPhoto } from "@/app/api/photos/[userId]/route";
import { GET as getMe } from "@/app/api/me/route";
import { GET as getSettings, PATCH as patchSettings } from "@/app/api/admin/settings/route";
import { ADMIN_EMAIL, call, createApp, fakeJpeg, photoForm, type TestApp, type TestUser } from "./helpers/app";
import { makeCrowd, type UserFixture } from "./helpers/seed";

let app: TestApp;
let admin: TestUser;
beforeAll(async () => {
  app = await createApp({ PHOTOS_ENABLED: "true" }); // ADAPTÉ (v2) : les photos sont désactivées par défaut ; ces tests couvrent le code conservé derrière le drapeau
  const u = await app.newAuthUser();
  admin = { id: u.id, googleEmail: ADMIN_EMAIL };
});
afterAll(async () => {
  await app.close();
});

const upload = (u: UserFixture) => call<{ photoUrl: string }>(postPhoto, "POST", "/api/me/photo", { user: { id: u.id }, form: photoForm(fakeJpeg()) });
const list = (user: TestUser | undefined, status?: string) =>
  call<AdminPhoto[]>(listPhotos, "GET", `/api/admin/photos${status ? `?status=${status}` : ""}`, { user });
const review = (user: TestUser | undefined, target: string, action: unknown) =>
  call<{ error?: { code: string } }>(reviewPhoto, "POST", `/api/admin/photos/${target}/review`, { user, params: { userId: target }, body: { action } });
const photoStatus = async (id: string) => (await app.t.q<{ photo_status: string }>("select photo_status from profiles where id=$1", [id]))[0].photo_status;
const storedFiles = (id: string) => [...app.storage.files.keys()].filter((k) => k.startsWith(`${id}/`));
const promoOf = async (id: string) => (await app.t.q<{ promo_id: string }>("select promo_id from memberships where user_id=$1", [id]))[0].promo_id;

describe("photos à vérifier (interim sans modération automatique)", () => {
  it("accès : 401 sans session, 403 pour un joueur ordinaire, 422 pour un statut inconnu", async () => {
    const { users } = await makeCrowd(app.t, 3, 3);
    expect((await list(undefined)).status).toBe(401);
    expect((await list({ id: users[0].id })).status).toBe(403);
    expect((await list(admin, "tout")).status).toBe(422);
    expect((await review(undefined, users[0].id, "approve")).status).toBe(401);
    expect((await review({ id: users[0].id }, users[1].id, "approve")).status).toBe(403);
  });

  it("l'admin voit les photos non vérifiées, plus anciennes d'abord, avec l'URL privée et la promo", async () => {
    const { promo, users } = await makeCrowd(app.t, 4, 4);
    await upload(users[0]);
    await new Promise((r) => setTimeout(r, 5));
    await upload(users[1]);
    const r = await list(admin);
    expect(r.status).toBe(200);
    const mine = r.body.filter((p) => p.promoId === promo.id);
    expect(mine.map((p) => p.userId)).toEqual([users[0].id, users[1].id]);
    expect(mine[0]).toEqual({
      userId: users[0].id,
      displayName: users[0].name,
      photoUrl: expect.stringMatching(new RegExp(`^/api/photos/${users[0].id}\\?v=\\d+$`)),
      promoId: promo.id,
      promoLabel: expect.stringContaining("Droit"),
      createdAt: expect.any(String),
    });
    // ceux qui n'ont pas de photo n'y figurent pas
    expect(r.body.some((p) => p.userId === users[2].id)).toBe(false);
    // l'admin peut ouvrir la photo à vérifier (même sans profil joueur)
    const seen = await call<Uint8Array>(getPhoto, "GET", mine[0].photoUrl, { user: admin, params: { userId: users[0].id } });
    expect(seen.status).toBe(200);
  });

  it("approuver : statut approved, sort de la file « unchecked », apparaît dans « approved » ; rejouable", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    await upload(users[0]);
    expect(await photoStatus(users[0].id)).toBe("unchecked");
    expect((await review(admin, users[0].id, "approve")).status).toBe(204);
    expect(await photoStatus(users[0].id)).toBe("approved");
    expect((await list(admin)).body.some((p) => p.userId === users[0].id)).toBe(false);
    expect((await list(admin, "approved")).body.some((p) => p.userId === users[0].id)).toBe(true);
    expect((await review(admin, users[0].id, "approve")).status).toBe(204);
    // la photo reste visible à la promo
    const seen = await call<Uint8Array>(getPhoto, "GET", `/api/photos/${users[0].id}`, { user: { id: users[1].id }, params: { userId: users[0].id } });
    expect(seen.status).toBe(200);
  });

  it("refuser : photo supprimée du stockage, statut rejected, plus visible ; la personne peut en renvoyer une", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const owner = users[0];
    await upload(owner);
    expect(storedFiles(owner.id)).toHaveLength(1);
    expect((await review(admin, owner.id, "reject")).status).toBe(204);
    expect(await photoStatus(owner.id)).toBe("rejected");
    expect(storedFiles(owner.id)).toHaveLength(0);
    expect((await call<Me>(getMe, "GET", "/api/me", { user: { id: owner.id } })).body.photoUrl).toBeNull();
    expect((await list(admin)).body.some((p) => p.userId === owner.id)).toBe(false);
    const gone = await call(getPhoto, "GET", `/api/photos/${owner.id}`, { user: { id: users[1].id }, params: { userId: owner.id } });
    expect(gone.status).toBe(404);
    // plus rien à vérifier : 404
    expect((await review(admin, owner.id, "approve")).status).toBe(404);
    // nouvelle photo : de nouveau dans la file
    expect((await upload(owner)).status).toBe(200);
    expect((await list(admin)).body.some((p) => p.userId === owner.id)).toBe(true);
  });

  it("les signalements « photo inappropriée » ouverts sont clos par la décision", async () => {
    const { users } = await makeCrowd(app.t, 5, 5);
    const [a, b, c] = users;
    await upload(a);
    await upload(b);
    for (const target of [a, b]) {
      await app.t.rpc("fl_report", { p_user: c.id, p_kind: "inappropriate_photo", p_target: target.id });
    }
    await review(admin, a.id, "reject");
    await review(admin, b.id, "approve");
    const rows = await app.t.q<{ target_user_id: string; status: string }>("select target_user_id, status from reports where kind='inappropriate_photo' and reporter_id=$1", [c.id]);
    expect(rows.find((r) => r.target_user_id === a.id)?.status).toBe("actioned");
    expect(rows.find((r) => r.target_user_id === b.id)?.status).toBe("dismissed");
  });

  it("une photo retirée par un modérateur (signalement) ne peut pas être approuvée par erreur : 409", async () => {
    const { users } = await makeCrowd(app.t, 5, 5);
    await upload(users[0]);
    await app.t.q("update profiles set photo_status='removed' where id=$1", [users[0].id]);
    expect((await review(admin, users[0].id, "approve")).status).toBe(409);
    expect((await review(admin, users[0].id, "reject")).status).toBe(204); // mais on peut la supprimer pour de bon
    expect(storedFiles(users[0].id)).toHaveLength(0);
  });

  it("validation : action inconnue ou absente, identifiant invalide, personne sans photo", async () => {
    const { users } = await makeCrowd(app.t, 3, 3);
    expect((await review(admin, users[0].id, "explose")).status).toBe(422);
    expect((await review(admin, users[0].id, undefined)).status).toBe(422);
    expect((await review(admin, "pas-un-uuid", "approve")).status).toBe(422);
    expect((await review(admin, users[0].id, "approve")).status).toBe(404);
    expect((await review(admin, crypto.randomUUID(), "approve")).status).toBe(404);
  });

  it("l'ambassadeur ne voit et ne traite que les photos de sa promo", async () => {
    const mine = await makeCrowd(app.t, 5, 5);
    const other = await makeCrowd(app.t, 5, 5);
    const amb = mine.users[0];
    await app.t.rpc("fl_admin_set_ambassador", { p_promo: await promoOf(amb.id), p_user: amb.id });
    await upload(mine.users[1]);
    await upload(other.users[1]);
    const asAmb = { id: amb.id };
    const r = await list(asAmb);
    expect(r.status).toBe(200);
    expect(r.body.map((p) => p.userId)).toEqual([mine.users[1].id]);
    expect((await review(asAmb, other.users[1].id, "approve")).status).toBe(403);
    expect(await photoStatus(other.users[1].id)).toBe("unchecked");
    expect((await review(asAmb, other.users[1].id, "reject")).status).toBe(403);
    expect(storedFiles(other.users[1].id)).toHaveLength(1);
    expect((await review(asAmb, mine.users[1].id, "approve")).status).toBe(204);
    expect(await photoStatus(mine.users[1].id)).toBe("approved");
    // l'admin voit toujours tout
    expect((await list(admin)).body.some((p) => p.userId === other.users[1].id)).toBe(true);
  });
});

describe("réglages : heures calmes et notification de flamme (lecture / écriture)", () => {
  it("GET renvoie les valeurs par défaut ; PATCH les modifie ; bornes 0-23", async () => {
    const before = await call<AdminSettings>(getSettings, "GET", "/api/admin/settings", { user: admin });
    expect(before.body).toMatchObject({ pushQuietStartHour: 22, pushQuietEndHour: 7, pushFlameEnabled: true });
    const r = await call<AdminSettings>(patchSettings, "PATCH", "/api/admin/settings", { user: admin, body: { pushQuietStartHour: 23, pushQuietEndHour: 6, pushFlameEnabled: false } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ pushQuietStartHour: 23, pushQuietEndHour: 6, pushFlameEnabled: false });
    for (const bad of [{ pushQuietStartHour: 24 }, { pushQuietEndHour: -1 }, { pushQuietStartHour: 7.5 }, { pushQuietStartHour: "nuit" }]) {
      expect((await call(patchSettings, "PATCH", "/api/admin/settings", { user: admin, body: bad })).status, JSON.stringify(bad)).toBe(422);
    }
    // les autres réglages ne bougent pas
    expect((await call<AdminSettings>(getSettings, "GET", "/api/admin/settings", { user: admin })).body).toMatchObject({ openThreshold: 20, pushQuietStartHour: 23, pushQuietEndHour: 6, pushFlameEnabled: false });
    await call(patchSettings, "PATCH", "/api/admin/settings", { user: admin, body: { pushQuietStartHour: 22, pushQuietEndHour: 7, pushFlameEnabled: true } });
  });

  it("les heures calmes réglées s'appliquent vraiment au plan d'envoi (et pushFlameEnabled coupe la notification « Nouveau Kudo »)", async () => {
    const { users } = await makeCrowd(app.t, 4, 4);
    const u = users[0];
    await app.t.rpc("fl_push_upsert", { p_user: u.id, p_endpoint: `https://fcm.googleapis.com/fcm/send/${u.id}`, p_p256dh: "k", p_auth: "a" });
    const [q] = await app.t.q<{ id: string }>("insert into questions (text, theme, audience, active) values ('Qui illumine les heures calmes ?','style','all',false) returning id");
    const [vote] = await app.t.q<{ id: string }>(
      `insert into votes (voter_id, candidate_id, question_id, promo_id, ranked, created_at)
       select (select user_id from memberships o where o.promo_id = m.promo_id and o.user_id <> m.user_id limit 1), m.user_id, $2, m.promo_id, true, '2027-03-09T01:00:00Z'
       from memberships m where m.user_id = $1 returning id`, [u.id, q.id]);
    await app.t.q("insert into flames (recipient_id, question_id, vote_id, kind, deliver_at, created_at) values ($1,$2,$3,'vote','2027-03-09T01:00:00Z','2027-03-09T01:00:00Z')", [u.id, q.id, vote.id]);
    const plan = (hour: number) => app.t.rpc<Array<{ userId: string; kind: string }>>("fl_push_plan", { p_now: new Date(Date.UTC(2027, 2, 9, hour)).toISOString() });
    const has = async (hour: number) => (await plan(hour)).some((p) => p.userId === u.id && p.kind === "new_kudo");

    expect(await has(3)).toBe(false); // 22 h - 7 h : calme
    expect(await has(9)).toBe(true);
    // heures calmes déplacées : 0 h - 12 h
    await call(patchSettings, "PATCH", "/api/admin/settings", { user: admin, body: { pushQuietStartHour: 0, pushQuietEndHour: 12 } });
    expect(await has(9)).toBe(false);
    expect(await has(13)).toBe(true);
    // début = fin : pas d'heures calmes
    await call(patchSettings, "PATCH", "/api/admin/settings", { user: admin, body: { pushQuietStartHour: 5, pushQuietEndHour: 5 } });
    expect(await has(3)).toBe(true);
    // notification « Nouveau Kudo » coupée
    await call(patchSettings, "PATCH", "/api/admin/settings", { user: admin, body: { pushFlameEnabled: false } });
    expect(await has(13)).toBe(false);
    await call(patchSettings, "PATCH", "/api/admin/settings", { user: admin, body: { pushQuietStartHour: 22, pushQuietEndHour: 7, pushFlameEnabled: true } });
  });
});
