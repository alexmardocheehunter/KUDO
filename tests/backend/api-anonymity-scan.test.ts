import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AnswerRequest, FlamesResponse, InviteInfo, SessionState } from "@/lib/contracts/types";
import { GET as getMe, PATCH as patchMe } from "@/app/api/me/route";
import { GET as getInvite } from "@/app/api/me/invite/route";
import { GET as getSession } from "@/app/api/session/route";
import { POST as answerRoute } from "@/app/api/session/answer/route";
import { GET as getFlames } from "@/app/api/flames/route";
import { GET as getPromo } from "@/app/api/promos/[promoId]/route";
import { GET as byInvite } from "@/app/api/promos/by-invite/[code]/route";
import { POST as joinRoute } from "@/app/api/join/route";
import { POST as reportRoute } from "@/app/api/reports/route";
import { GET as adminKpis } from "@/app/api/admin/kpis/route";
import { GET as adminQuestions } from "@/app/api/admin/questions/route";
import { GET as adminPromos } from "@/app/api/admin/promos/route";
import { GET as adminMembers } from "@/app/api/admin/promos/[id]/members/route";
import { GET as adminReports } from "@/app/api/admin/reports/route";
import { GET as adminSettings } from "@/app/api/admin/settings/route";
import { GET as adminAudit } from "@/app/api/admin/audit/route";
import { runDispatch } from "@/lib/server/dispatch";
import { buildFlameCardProps } from "@/lib/server/share-card";
import { PUT as putSub } from "@/app/api/me/push-subscription/route";
import { ADMIN_EMAIL, call, createApp, type TestApp, type TestUser } from "./helpers/app";
import { addQuestions, makeCrowd, type UserFixture } from "./helpers/seed";

/**
 * Matrice 11 : « aucun vote visible côté utilisateur ». Test « scan » : parcourt les réponses JSON destinées aux joueurs
 * (et à l'administration) et ÉCHOUE si une clé interdite apparaît, à n'importe quelle profondeur.
 *   interdit : vote_id, voteId, voterId, voter_id, voter, hint, hintLocked, gender
 * puis vérifie par valeur que l'identité du votant ne fuit nulle part chez le destinataire d'un Kudo.
 */
const FORBIDDEN_KEYS = new Set(["vote_id", "voteId", "voterId", "voter_id", "voter", "hint", "hintLocked", "gender"]);

/** Chemins (`a.b[0].c`) de toutes les clés interdites présentes dans `value`. */
function forbiddenPaths(value: unknown, at = "$"): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => forbiddenPaths(v, `${at}[${i}]`));
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => [...(FORBIDDEN_KEYS.has(k) ? [`${at}.${k}`] : []), ...forbiddenPaths(v, `${at}.${k}`)]);
  }
  return [];
}

describe("le scanner lui-même", () => {
  it("détecte une clé interdite à toute profondeur (sinon le test ne protège rien)", () => {
    expect(forbiddenPaths({ a: 1 })).toEqual([]);
    expect(forbiddenPaths({ items: [{ id: 1, hint: "x" }] })).toEqual(["$.items[0].hint"]);
    expect(forbiddenPaths({ me: { promo: { gender: "boy" } }, list: [[{ voterId: "u" }]] }).sort()).toEqual(["$.list[0][0].voterId", "$.me.promo.gender"]);
    expect(forbiddenPaths([{ vote_id: 1, voter_id: 2, voteId: 3 }]).length).toBe(3);
    expect(forbiddenPaths("hint")).toEqual([]); // une valeur n'est pas une clé
  });
});

let app: TestApp;
let admin: TestUser;
let users: UserFixture[];
let promoId: string;
const collected: Array<{ label: string; body: unknown }> = [];
const grab = <T,>(label: string, r: { status: number; body: T }): T => {
  collected.push({ label, body: r.body });
  return r.body;
};
const answer = (user: TestUser, body: AnswerRequest) => call<SessionState>(answerRoute, "POST", "/api/session/answer", { user, body });

beforeAll(async () => {
  app = await createApp();
  await addQuestions(app.t, 40, { prefix: "scan" });
  admin = { id: (await app.newAuthUser()).id, googleEmail: ADMIN_EMAIL };
  const made = await makeCrowd(app.t, 8, 8);
  users = made.users;
  promoId = made.promo.id;
});
afterAll(async () => {
  await app.close();
});

/** Fait voter les 6 premiers joueurs sur plusieurs questions ; renvoie, par destinataire, les votants qui lui ont donné un Kudo. */
async function playRounds(): Promise<Map<string, Set<string>>> {
  const givers = new Map<string, Set<string>>();
  for (const voter of users.slice(0, 6)) {
    for (let i = 0; i < 4; i++) {
      const s = grab(`session ${voter.name}`, await call<SessionState>(getSession, "GET", "/api/session", { user: { id: voter.id } }));
      if (s.status !== "active") break;
      const candidate = s.candidates[0].userId;
      const r = await answer({ id: voter.id }, { sessionId: s.sessionId, questionId: s.question.id, action: "vote", candidateId: candidate });
      expect(r.status).toBe(200);
      grab(`answer ${voter.name}`, r);
      if (!givers.has(candidate)) givers.set(candidate, new Set());
      givers.get(candidate)!.add(voter.id);
    }
  }
  await app.t.q("update flames set deliver_at = now() - interval '1 minute'");
  return givers;
}

describe("matrice 11 : aucun vote, votant, indice ou genre dans le JSON des joueurs", () => {
  it("scan de toutes les réponses joueur d'un parcours complet (inscription, séance, Kudos, profil, invitation, erreurs)", async () => {
    // visiteur sans compte
    grab("by-invite", await call(byInvite, "GET", "/api/promos/by-invite/zzzzzzz?preview=1", { params: { code: "zzzzzzz" } })); // erreur 404
    const newcomer = await app.newAuthUser();
    const promoCode = (await app.t.q<{ code: string }>("select code from invites where promo_id = $1 and owner_user_id is null and revoked_at is null limit 1", [promoId]))[0].code;
    grab("by-invite ok", await call(byInvite, "GET", `/api/promos/by-invite/${promoCode}?preview=1`, { params: { code: promoCode } }));
    grab("join", await call(joinRoute, "POST", "/api/join", { user: newcomer, body: { inviteCode: promoCode, displayName: "Nadine Z.", isAdult: true } }));
    grab("join (erreur)", await call(joinRoute, "POST", "/api/join", { user: newcomer, body: { inviteCode: promoCode, displayName: "Nadine Z.", isAdult: true } }));

    const givers = await playRounds();
    expect(givers.size).toBeGreaterThan(0);

    for (const u of users) {
      const me = { id: u.id };
      grab(`me ${u.name}`, await call(getMe, "GET", "/api/me", { user: me }));
      grab(`flames ${u.name}`, await call(getFlames, "GET", "/api/flames", { user: me }));
      grab(`invite ${u.name}`, await call<InviteInfo>(getInvite, "GET", "/api/me/invite", { user: me }));
      grab(`promo ${u.name}`, await call(getPromo, "GET", `/api/promos/${promoId}`, { user: me, params: { promoId } }));
    }
    grab("patch me", await call(patchMe, "PATCH", "/api/me", { user: { id: users[0].id }, body: { hiddenFromPolls: false } }));
    // cas d'erreur
    grab("answer 422", await call(answerRoute, "POST", "/api/session/answer", { user: { id: users[1].id }, body: { nope: true } }));
    grab("me 401", await call(getMe, "GET", "/api/me"));
    // un membre en quarantaine voit son état, jamais d'indice ni de votant
    for (const r of users.slice(1, 4)) await call(reportRoute, "POST", "/api/reports", { user: { id: r.id }, body: { kind: "fake_profile", targetUserId: users[7].id } });
    grab("me quarantaine", await call(getMe, "GET", "/api/me", { user: { id: users[7].id } }));
    grab("flames quarantaine", await call(getFlames, "GET", "/api/flames", { user: { id: users[7].id } }));
    grab("session quarantaine", await call(getSession, "GET", "/api/session", { user: { id: users[7].id } }));

    expect(collected.length).toBeGreaterThan(60);
    const leaks = collected.flatMap((c) => forbiddenPaths(c.body).map((p) => `${c.label} : ${p}`));
    expect(leaks).toEqual([]);
  });

  it("le destinataire d'un Kudo ne trouve ni l'identifiant ni le prénom de ses votants, nulle part (profil, Kudos, notification, carte)", async () => {
    const givers = await playRounds();
    const [recipientId, voterIds] = [...givers.entries()].find(([, v]) => v.size > 0)!;
    const recipient = { id: recipientId };
    const voters = users.filter((u) => voterIds.has(u.id));

    const flames = (await call<FlamesResponse>(getFlames, "GET", "/api/flames", { user: recipient })).body;
    expect(flames.items.length).toBeGreaterThan(0);
    const me = (await call(getMe, "GET", "/api/me", { user: recipient })).body;
    const invite = (await call(getInvite, "GET", "/api/me/invite", { user: recipient })).body;
    // carte de partage : propriétés rendues dans l'image
    const rows = await app.t.q<{ id: string }>("select id from flames where recipient_id = $1 and kind = 'vote' limit 1", [recipientId]);
    const cardData = await app.t.rpc<{ question: string; promoLabel: string; flameCount: number; inviteCode: string }>("fl_flame_card_data", { p_user: recipientId, p_flame: rows[0].id });
    const card = buildFlameCardProps(cardData, "https://kudo.test", "light");
    // notification : aucun texte ne vient d'un vote
    await call(putSub, "PUT", "/api/me/push-subscription", { user: recipient, body: { endpoint: `https://fcm.googleapis.com/fcm/send/${recipientId}`, keys: { p256dh: "BPk-fake-p256dh-key-0123", auth: "fake-auth-0123" } } });
    app.push.sent.length = 0;
    await runDispatch(app.deps, { now: new Date(Date.UTC(2027, 2, 9, 12, 0)) });
    const pushes = app.push.sent.filter((s) => s.target.endpoint.endsWith(recipientId)).map((s) => s.payload);

    const everything = JSON.stringify({ flames, me, invite, card, pushes });
    for (const v of voters) {
      expect(everything, `identifiant de ${v.name}`).not.toContain(v.id);
      expect(everything, `prénom de ${v.name}`).not.toContain(v.name);
    }
    expect(forbiddenPaths({ flames, me, invite, card, pushes })).toEqual([]);
  });

  it("l'administration ne voit pas non plus de votant, d'indice ou de genre (KPI, questions, promos, membres, signalements, réglages, journal)", async () => {
    const outputs: Array<[string, unknown]> = [];
    const get = async (label: string, r: Promise<{ body: unknown; status: number }>) => {
      const res = await r;
      expect(res.status, label).toBe(200);
      outputs.push([label, res.body]);
    };
    await get("kpis", call(adminKpis, "GET", "/api/admin/kpis", { user: admin }));
    await get("questions", call(adminQuestions, "GET", "/api/admin/questions", { user: admin }));
    await get("promos", call(adminPromos, "GET", "/api/admin/promos", { user: admin }));
    await get("members", call(adminMembers, "GET", `/api/admin/promos/${promoId}/members`, { user: admin, params: { id: promoId } }));
    await get("reports", call(adminReports, "GET", "/api/admin/reports", { user: admin }));
    await get("settings", call(adminSettings, "GET", "/api/admin/settings", { user: admin }));
    await get("audit", call(adminAudit, "GET", "/api/admin/audit", { user: admin }));
    const leaks = outputs.flatMap(([label, body]) => forbiddenPaths(body).map((p) => `${label} : ${p}`));
    expect(leaks).toEqual([]);
  });
});

describe("le contrat ne déclare plus de clé interdite", () => {
  const ROOT = path.resolve(__dirname, "../..");
  const keysOf = (file: string, re: RegExp) => {
    const src = readFileSync(path.join(ROOT, file), "utf8");
    return [...src.matchAll(re)].map((m) => m[1]).filter((k) => FORBIDDEN_KEYS.has(k));
  };
  it("types.ts et schemas.ts : aucune propriété vote_id / voterId / hint / gender", () => {
    expect(keysOf("src/lib/contracts/types.ts", /^\s+(\w+)\??:/gm)).toEqual([]);
    expect(keysOf("src/lib/contracts/schemas.ts", /^\s+(\w+):\s*(?:z\.|\w+Schema)/gm)).toEqual([]);
  });
});
