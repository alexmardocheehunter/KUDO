import { json, rateLimit, readJson, requireUser, route } from "@/lib/server/http";
import { toSessionState } from "@/lib/server/mappers";
import { answerSchema } from "@/lib/server/schemas";

/** Réponse à la question en cours : vote, passer (illimité) ou mélanger (une fois par question). */
export const POST = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  await rateLimit(deps, req, { name: "answer", limit: 90, windowSeconds: 60 }, { userId: user.id });
  const body = await readJson(req, answerSchema);
  const sql = await deps.db.rpc<Parameters<typeof toSessionState>[0]>("fl_session_answer", {
    p_user: user.id,
    p_session: body.sessionId,
    p_question: body.questionId,
    p_action: body.action,
    p_candidate: body.action === "vote" ? body.candidateId : null,
  });
  return json(toSessionState(sql, deps.config.siteUrl, deps.config.photosEnabled));
});
