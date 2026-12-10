import { json, parseParam, readJson, requireAdmin, route } from "@/lib/server/http";
import { idSchema, promoRequestReviewSchema } from "@/lib/server/schemas";

export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  const admin = await requireAdmin(req, deps);
  const { id } = await params;
  const requestId = parseParam(idSchema, id, "demande");
  const body = await readJson(req, promoRequestReviewSchema);
  const result = await deps.db.rpc("fl_admin_promo_request_review", {
    p_actor: admin.id, p_request: requestId, p_action: body.action, p_note: body.note ?? null,
  });
  return json(result);
});
