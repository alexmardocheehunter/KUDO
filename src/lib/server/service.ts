import type { Me } from "@/lib/contracts/types";
import type { AuthUser } from "./auth";
import { ApiError, Errors } from "./errors";
import type { Deps } from "./deps";
import { adminOnlyMe, toMe, type SqlMe } from "./mappers";
import { resolveStaff, type Staff } from "./http";

/**
 * Profil du joueur courant. Un admin qui n'a jamais rejoint de promo reçoit un `Me`
 * synthétique (isAdmin = true, promo = null) pour pouvoir ouvrir /admin.
 */
export async function buildMe(deps: Deps, user: AuthUser, isAdmin: boolean): Promise<Me> {
  try {
    const sql = await deps.db.rpc<SqlMe>("fl_get_me", { p_user: user.id, p_is_anonymous: user.isAnonymous });
    return toMe(sql, { isAnonymous: user.isAnonymous, isAdmin });
  } catch (e) {
    if (isAdmin && e instanceof ApiError && e.code === "not_found") {
      return adminOnlyMe(user.id, "Admin", { isAnonymous: user.isAnonymous });
    }
    throw e;
  }
}

export interface Moderator extends Staff {
  isAmbassador: boolean;
}

/** Admin, ou ambassadeur actif (accès limité à sa promo, appliqué par les fonctions SQL). */
export async function requireModerator(req: Request, deps: Deps): Promise<Moderator> {
  const staff = await resolveStaff(req, deps);
  if (staff.isAdmin) return { ...staff, isAmbassador: false };
  const isAmbassador = await deps.db.rpc<boolean>("fl_is_ambassador", { p_user: staff.user.id });
  if (!isAmbassador) throw Errors.forbidden("Réservé à l'administration.");
  return { ...staff, isAmbassador: true };
}
