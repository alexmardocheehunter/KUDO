import { noContent, rateLimit, readJson, requireUser, route } from "@/lib/server/http";
import { blockSchema } from "@/lib/server/schemas";

export const POST = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  await rateLimit(deps, req, { name: "block", limit: 60, windowSeconds: 3600 }, { userId: user.id });
  const body = await readJson(req, blockSchema);
  await deps.db.rpc("fl_block", { p_user: user.id, p_target: body.targetUserId });
  return noContent();
});
