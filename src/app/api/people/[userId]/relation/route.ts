import { noContent, parseParam, readJson, requireUser, route } from "@/lib/server/http";
import { idSchema, relationSchema } from "@/lib/server/schemas";

/** « Je connais » / « Je ne connais pas » (cette personne sort des tirages du votant). */
export const POST = route<{ params: Promise<{ userId: string }> }>(async (req, { params }, deps) => {
  const user = await requireUser(req, deps);
  const { userId } = await params;
  const target = parseParam(idSchema, userId, "userId");
  const body = await readJson(req, relationSchema);
  await deps.db.rpc("fl_set_relation", { p_user: user.id, p_target: target, p_relation: body.relation });
  return noContent();
});
