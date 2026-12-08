import type { AdminSettings } from "@/lib/contracts/types";
import { json, readJson, requireAdmin, route } from "@/lib/server/http";
import { settingsPatchSchema } from "@/lib/server/schemas";

export const GET = route(async (req, _ctx, deps) => {
  await requireAdmin(req, deps);
  return json(await deps.db.rpc<AdminSettings>("fl_settings_json"));
});

export const PATCH = route(async (req, _ctx, deps) => {
  await requireAdmin(req, deps);
  const patch = await readJson(req, settingsPatchSchema);
  return json(await deps.db.rpc<AdminSettings>("fl_admin_settings_update", { p_patch: patch }));
});
