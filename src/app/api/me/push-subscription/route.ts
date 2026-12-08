import { Errors } from "@/lib/server/errors";
import { noContent, rateLimit, readJson, requireUser, route } from "@/lib/server/http";
import { isAllowedPushEndpoint } from "@/lib/server/push";
import { pushDeleteSchema, pushSubscriptionSchema } from "@/lib/server/schemas";

/** Enregistre l'abonnement Web Push de cet appareil (5 appareils maximum par joueur). */
export const PUT = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  await rateLimit(deps, req, { name: "push-sub", limit: 20, windowSeconds: 3600 }, { userId: user.id });
  const body = await readJson(req, pushSubscriptionSchema);
  // Le serveur POSTera vers cette adresse : seuls les services push des navigateurs sont acceptés.
  if (!isAllowedPushEndpoint(body.endpoint, deps.config.pushExtraHosts)) {
    throw Errors.validation("Adresse de notification non reconnue.");
  }
  await deps.db.rpc("fl_push_upsert", {
    p_user: user.id,
    p_endpoint: body.endpoint,
    p_p256dh: body.keys.p256dh,
    p_auth: body.keys.auth,
    p_user_agent: req.headers.get("user-agent"),
  });
  return noContent();
});

/** Retire un appareil (corps `{ endpoint }`) ou tous les appareils (sans corps). */
export const DELETE = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  const body = await readJson(req, pushDeleteSchema, { optional: true });
  await deps.db.rpc("fl_push_delete", { p_user: user.id, p_endpoint: body.endpoint ?? null });
  return noContent();
});
