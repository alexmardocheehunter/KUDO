import { describe, expect, it } from "vitest";
import { mockRequest } from "@/lib/api/mock/router";
import { RESPONSE_SCHEMAS, joinRequestSchema, type ResponseKey } from "@/lib/contracts/schemas";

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
    // Contrat v2 : prénom + case « 18 ans ou plus » seulement (ni genre, ni surnom, ni photo).
    const joinBody = { inviteCode: "demo", displayName: "Awa", isAdult: true };
    expect(joinRequestSchema.safeParse(joinBody).success).toBe(true);
    const joined = await check("POST /api/join", "/api/join", joinBody);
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

    const flames = await check("GET /api/flames", "/api/flames");
    // Un Kudo n'expose ni indice ni verrou d'indice.
    for (const f of flames.items) expect(Object.keys(f)).not.toEqual(expect.arrayContaining(["hint"]));
    await check("PATCH /api/me", "/api/me", { hiddenFromPolls: true });
    // Le partage est une intention : il ne change pas l'état de la pause.
    const before = await mockRequest("GET", "/api/session");
    await mockRequest("POST", "/api/events", { event: "share_intent" });
    expect(await mockRequest("GET", "/api/session")).toEqual(before);
    // Un événement réservé au serveur est refusé.
    await expect(mockRequest("POST", "/api/events", { event: "referral_qualified" })).rejects.toMatchObject({ code: "validation" });
  });

  it("espace admin", async () => {
    await mockRequest("POST", "/api/__mock/admin-session");
    await check("GET /api/admin/kpis", "/api/admin/kpis?days=28");
    await check("GET /api/admin/questions", "/api/admin/questions");
    const promos = await check("GET /api/admin/promos", "/api/admin/promos");
    await check("GET /api/admin/promos/{id}/members", `/api/admin/promos/${promos[0].id}/members`);
    await check("GET /api/admin/settings", "/api/admin/settings");
    await check("GET /api/admin/forbidden-names", "/api/admin/forbidden-names");
    const reports = await check("GET /api/admin/reports", "/api/admin/reports?status=open");
    expect(reports.length).toBeGreaterThan(0);
    // Journal : pagination décroissante par curseur `before`, et une décision y laisse une entrée.
    const page1 = await check("GET /api/admin/audit", "/api/admin/audit?limit=3");
    expect(page1).toHaveLength(3);
    const page2 = await check("GET /api/admin/audit", `/api/admin/audit?limit=3&before=${page1[2].id}`);
    expect(page2[0].id).toBeLessThan(page1[2].id);
    const quarantined = reports.find((r: { targetStatus?: string }) => r.targetStatus === "quarantined");
    await mockRequest("POST", `/api/admin/reports/${quarantined.id}/resolve`, { action: "restore_member" });
    const after = await check("GET /api/admin/audit", "/api/admin/audit?limit=1");
    expect(after[0].action).toBe("report_restore_member");
    // Photos de profil (réactivées) : la file de revue existe dans le faux serveur et est vide tant que personne n'a envoyé de photo.
    expect(await mockRequest("GET", "/api/admin/photos?status=unchecked")).toEqual([]);
  });
});
