import { json, requireUser, route } from "@/lib/server/http";

export interface PromoRequestStatus {
  id: string;
  etablissement: string;
  filiere: string;
  niveau: string;
  annee: string;
  status: "pending" | "accepted" | "rejected" | "more_info";
  decisionNote: string | null;
  requesterResponse: string | null;
  submittedAt: string;
  promoId: string | null;
  inviteCode: string | null;
}

export const GET = route(async (req, _ctx, deps) => {
  const user = await requireUser(req, deps);
  const request = await deps.db.rpc<PromoRequestStatus | null>("fl_promo_request_mine", { p_requester: user.id });
  return json(request);
});
