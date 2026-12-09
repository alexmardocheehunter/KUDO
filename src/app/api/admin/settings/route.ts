import { json, readJson, requireAdmin, route } from "@/lib/server/http";
import { toAdminSettings } from "@/lib/server/mappers";
import { settingsPatchSchema } from "@/lib/server/schemas";

export const GET = route(async (req, _ctx, deps) => {
  await requireAdmin(req, deps);
  return json(toAdminSettings(await deps.db.rpc<Record<string, unknown>>("fl_settings_json")));
});

export const PATCH = route(async (req, _ctx, deps) => {
  const admin = await requireAdmin(req, deps);
  const patch = await readJson(req, settingsPatchSchema);
  return json(toAdminSettings(await deps.db.rpc<Record<string, unknown>>("fl_admin_settings_update", { p_patch: patch, p_actor: admin.id })));
});
