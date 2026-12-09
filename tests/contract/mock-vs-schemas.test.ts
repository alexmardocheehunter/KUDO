import { describe, expect, it } from "vitest";
import { mockRequest } from "@/lib/api/mock/router";
import { RESPONSE_SCHEMAS, type ResponseKey } from "@/lib/contracts/schemas";

type Method = "GET" | "POST" | "PATCH";

/** Appelle le faux serveur du front et valide la réponse avec le schéma du contrat. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- réponse JSON arbitraire, déjà validée par le schéma
type Json = any;

async function check(key: ResponseKey, path: string, body?: unknown): Promise<Json> {
  const method = key.split(" ")[0] as Method;
  const res = await mockRequest(method, path, body);
  const parsed = RESPONSE_SCHEMAS[key].safeParse(res);
  expect(parsed.success, `${key} → ${path}\n${parsed.success ? "" : JSON.stringify(parsed.error.issues, null, 1)}`).toBe(true);
  return res as Json;
}

describe("données simulées du front = schémas du contrat", () => {
  it("parcours joueur complet", async () => {
    await check("GET /api/promos/by-invite/{code}", "/api/promos/by-invite/demo");
    const joined = await check("POST /api/join", "/api/join", {
      inviteCode: "demo", displayName: "Awa", gender: "girl", isAdult: true,
    });
    await check("GET /api/me", "/api/me");
    await check("GET /api/me/invite", "/api/me/invite");
    await check("GET /api/promos/{promoId}", `/api/promos/${joined.me.promo.id}`);

    // Sondage : on enchaîne les 12 questions (vote, passer, mélanger) jusqu'à la pause.
    let state = await check("GET /api/session", "/api/session");
    for (let i = 0; i < 40 && state.status === "active"; i++) {
      const base = { sessionId: state.sessionId, questionId: state.question.id };
      const action = i % 5 === 3 ? { ...base, action: "skip" } : i % 5 === 1 && state.shuffleAvailable
        ? { ...base, action: "shuffle" }
        : { ...base, action: "vote", candidateId: state.candidates[0].userId };
      state = await check("POST /api/session/answer", "/api/session/answer", action);
    }
    expect(["pause", "locked", "no_candidates"]).toContain(state.status);

    await check("GET /api/flames", "/api/flames");
    await check("GET /api/leaderboard", "/api/leaderboard");
    await check("PATCH /api/me", "/api/me", { classNickname: "Boss" });
  });

  it("espace admin", async () => {
    await mockRequest("POST", "/api/__mock/admin-session");
    await check("GET /api/admin/kpis", "/api/admin/kpis?days=28");
    await check("GET /api/admin/questions", "/api/admin/questions");
    const promos = await check("GET /api/admin/promos", "/api/admin/promos");
    await check("GET /api/admin/promos/{id}/members", `/api/admin/promos/${promos[0].id}/members`);
    await check("GET /api/admin/reports", "/api/admin/reports?status=open");
    await check("GET /api/admin/settings", "/api/admin/settings");
    await check("GET /api/admin/forbidden-names", "/api/admin/forbidden-names");
    await check("GET /api/admin/photos", "/api/admin/photos?status=unchecked");
  });
});
