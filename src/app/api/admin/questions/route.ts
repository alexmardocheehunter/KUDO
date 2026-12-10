import type { AdminQuestion } from "@/lib/contracts/types";
import { Errors } from "@/lib/server/errors";
import { json, readJson, requireAdmin, route } from "@/lib/server/http";
import { toAdminQuestion } from "@/lib/server/mappers";
import { questionsCreateSchema } from "@/lib/server/schemas";

export const GET = route(async (req, _ctx, deps) => {
  await requireAdmin(req, deps);
  const list = await deps.db.rpc<AdminQuestion[]>("fl_admin_questions_list");
  return json(list.map(toAdminQuestion));
});

/** Une question → `AdminQuestion` ; un lot `{ items }` → `AdminQuestion[]` (les doublons sont ignorés). */
export const POST = route(async (req, _ctx, deps) => {
  const admin = await requireAdmin(req, deps);
  const body = await readJson(req, questionsCreateSchema);
  const batch = "items" in body;
  const items = batch ? body.items : [body];
  const created = await deps.db.rpc<AdminQuestion[]>("fl_admin_questions_create", { p_items: items, p_actor: admin.id });
  if (batch) return json(created.map(toAdminQuestion), 201);
  if (created.length === 0) throw Errors.conflict("Cette question existe déjà.");
  return json(toAdminQuestion(created[0]), 201);
});
