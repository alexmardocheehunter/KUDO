import { json, requireAdmin, route } from "@/lib/server/http";

export const GET = route(async (req, _ctx, deps) => {
  const admin = await requireAdmin(req, deps);
  const status = new URL(req.url).searchParams.get("status");
  if (status && !["pending", "more_info", "accepted", "rejected"].includes(status)) return json({ error: { code: "validation", message: "Statut invalide." } }, 422);
  const rows = await deps.db.rpc("fl_admin_promo_requests_list", { p_actor: admin.id, p_status: status });
  return json(rows);
});
