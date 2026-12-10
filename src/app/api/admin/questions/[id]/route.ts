import type { AdminQuestion } from "@/lib/contracts/types";
import { json, noContent, parseParam, readJson, requireAdmin, route } from "@/lib/server/http";
import { toAdminQuestion } from "@/lib/server/mappers";
import { idSchema, questionPatchSchema } from "@/lib/server/schemas";

export const PATCH = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  const admin = await requireAdmin(req, deps);
  const { id } = await params;
  const patch = await readJson(req, questionPatchSchema);
  const q = await deps.db.rpc<AdminQuestion>("fl_admin_question_update", { p_id: parseParam(idSchema, id, "id"), p_patch: patch, p_actor: admin.id });
  return json(toAdminQuestion(q));
});

/** Définitive si la question n'a jamais servi, sinon archivée (les flammes déjà reçues restent lisibles). */
export const DELETE = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  const admin = await requireAdmin(req, deps);
  const { id } = await params;
  await deps.db.rpc("fl_admin_question_delete", { p_id: parseParam(idSchema, id, "id"), p_actor: admin.id });
  return noContent();
});
