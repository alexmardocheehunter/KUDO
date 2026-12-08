import { json, noContent, readJson, requireUser, resolveStaff, route } from "@/lib/server/http";
import { assertNamesAllowed } from "@/lib/server/names";
import { patchMeSchema } from "@/lib/server/schemas";
import { buildMe } from "@/lib/server/service";
import { VISITOR_COOKIE } from "@/lib/server/visitor";

/** 404 `not_found` tant que la personne n'a pas rejoint de promo (sauf admin : profil synthétique). */
export const GET = route(async (req, _ctx, deps) => {
  const staff = await resolveStaff(req, deps);
  return json(await buildMe(deps, staff.user, staff.isAdmin));
});

export const PATCH = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  const patch = await readJson(req, patchMeSchema);
  await assertNamesAllowed(deps.db, patch.displayName, patch.classNickname);
  await deps.db.rpc("fl_update_me", { p_user: user.id, p_patch: patch });
  const staff = await resolveStaff(req, deps);
  return json(await buildMe(deps, staff.user, staff.isAdmin));
});

/**
 * Suppression du compte et des données : photos du stockage, puis profil (cascade sur toutes les
 * données du joueur), puis compte d'authentification. Rien n'est supprimé si le stockage échoue
 * (la personne peut réessayer).
 */
export const DELETE = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  await deps.storage.removeAllForUser(user.id);
  await deps.db.rpc("fl_delete_account", { p_user: user.id });
  await deps.auth.deleteUser(user.id);
  await deps.auth.signOut();
  return noContent({ "Set-Cookie": `${VISITOR_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax` });
});
