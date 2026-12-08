import type { PromoPublic } from "@/lib/contracts/types";
import { json, parseParam, requireUser, route } from "@/lib/server/http";
import { idSchema } from "@/lib/server/schemas";

/** Promo d'un membre (compteur « 17/20 »). Sa promo, ou une promo de son périmètre élargi. */
export const GET = route<{ params: Promise<{ promoId: string }> }>(async (req, { params }, deps) => {
  const user = await requireUser(req, deps);
  const { promoId } = await params;
  const promo = await deps.db.rpc<PromoPublic>("fl_promo_for_member", {
    p_user: user.id,
    p_promo: parseParam(idSchema, promoId, "promoId"),
  });
  return json(promo);
});
