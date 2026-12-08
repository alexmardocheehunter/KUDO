import type { AdminForbiddenName } from "@/lib/contracts/types";
import { Errors } from "@/lib/server/errors";
import { json, readJson, requireAdmin, route } from "@/lib/server/http";
import { invalidateForbiddenWords, normalizeForbiddenWord } from "@/lib/server/names";
import { forbiddenNamesSchema } from "@/lib/server/schemas";

export const GET = route(async (req, _ctx, deps) => {
  await requireAdmin(req, deps);
  return json(await deps.db.rpc<AdminForbiddenName[]>("fl_admin_forbidden_list"));
});

/** `{ word }` → `AdminForbiddenName` ; `{ words }` → `AdminForbiddenName[]`. Les mots sont enregistrés sous forme normalisée. */
export const POST = route(async (req, _ctx, deps) => {
  const admin = await requireAdmin(req, deps);
  const body = await readJson(req, forbiddenNamesSchema);
  const many = "words" in body;
  const normalized = [...new Set((many ? body.words : [body.word]).map(normalizeForbiddenWord))];
  if (normalized.some((w) => w.length < 2)) throw Errors.validation("Le mot doit contenir au moins 2 lettres.");
  const rows = await deps.db.rpc<AdminForbiddenName[]>("fl_admin_forbidden_add", { p_words: normalized, p_actor: admin.id });
  invalidateForbiddenWords(deps.db);
  return many ? json(rows, 201) : json(rows[0], 201);
});
