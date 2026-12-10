import type {
  AdminAuditEntry,
  AdminForbiddenName,
  AdminMember,
  AdminPromoCreate,
  AdminPhoto,
  AdminPromoRow,
  AdminQuestion,
  AdminReport,
  AdminSettings,
  Kpis,
  PhotoReviewAction,
  PromoScope,
  ReportResolveAction,
} from "@/lib/contracts/types";
import { api } from "./client";

/**
 * Administration (une fonction par endpoint /api/admin/*).
 * Fichier séparé de endpoints.ts et NON réexporté par `@/lib/api` : le JS de l'espace joueur n'embarque aucun appel admin.
 * Import : `@/lib/api/admin`.
 */

export const adminKpis = (days = 28) => api<Kpis>("GET", `/api/admin/kpis?days=${days}`);

export const adminListQuestions = () => api<AdminQuestion[]>("GET", "/api/admin/questions");
export type NewAdminQuestion = Omit<AdminQuestion, "id" | "createdAt">;
export const adminCreateQuestion = (q: NewAdminQuestion) => api<AdminQuestion>("POST", "/api/admin/questions", q);
export const adminCreateQuestions = (items: NewAdminQuestion[]) =>
  api<AdminQuestion[]>("POST", "/api/admin/questions", { items });
export const adminUpdateQuestion = (id: string, patch: Partial<NewAdminQuestion>) =>
  api<AdminQuestion>("PATCH", `/api/admin/questions/${encodeURIComponent(id)}`, patch);
export const adminDeleteQuestion = (id: string) => api<void>("DELETE", `/api/admin/questions/${encodeURIComponent(id)}`);

export const adminListPromos = () => api<AdminPromoRow[]>("GET", "/api/admin/promos");
export const adminCreatePromo = (body: AdminPromoCreate) => api<AdminPromoRow>("POST", "/api/admin/promos", body);
export const adminUpdatePromo = (id: string, patch: { openThreshold?: number; scope?: PromoScope }) =>
  api<AdminPromoRow>("PATCH", `/api/admin/promos/${encodeURIComponent(id)}`, patch);
export const adminPromoMembers = (id: string) =>
  api<AdminMember[]>("GET", `/api/admin/promos/${encodeURIComponent(id)}/members`);
export const adminSetAmbassador = (promoId: string, userId: string) =>
  api<void>("POST", `/api/admin/promos/${encodeURIComponent(promoId)}/ambassador`, { userId });
export const adminRemoveAmbassador = (promoId: string, userId: string) =>
  api<void>("DELETE", `/api/admin/promos/${encodeURIComponent(promoId)}/ambassador`, { userId });
export const adminInviteLink = (promoId: string) =>
  api<{ code: string; url: string }>("POST", `/api/admin/promos/${encodeURIComponent(promoId)}/invite-link`);

export interface AdminPromoRequest {
  id: string;
  etablissement: string;
  filiere: string;
  niveau: string;
  annee: string;
  requesterFirstName: string;
  requesterEmail: string;
  submittedAt: string;
  status: "pending" | "accepted" | "rejected" | "more_info";
  decisionNote: string | null;
  promoId: string | null;
  duplicatePromoId?: string | null;
  duplicateInviteCode?: string | null;
}
export const adminPromoRequests = (status = "pending") =>
  api<AdminPromoRequest[]>("GET", `/api/admin/promo-requests?status=${encodeURIComponent(status)}`);
export const adminReviewPromoRequest = (id: string, action: "accept" | "reject" | "more_info", note?: string) =>
  api<{ status: string; promoId?: string }>("POST", `/api/admin/promo-requests/${encodeURIComponent(id)}/review`, { action, note });

export const adminReports = (status: "open" | "dismissed" | "actioned" = "open") =>
  api<AdminReport[]>("GET", `/api/admin/reports?status=${status}`);
export const adminResolveReport = (id: string, action: ReportResolveAction) =>
  api<void>("POST", `/api/admin/reports/${encodeURIComponent(id)}/resolve`, { action });

export const adminPhotos = (status: "unchecked" | "approved" = "unchecked") =>
  api<AdminPhoto[]>("GET", `/api/admin/photos?status=${status}`);
export const adminReviewPhoto = (userId: string, action: PhotoReviewAction) =>
  api<void>("POST", `/api/admin/photos/${encodeURIComponent(userId)}/review`, { action });

export const adminGetSettings = () => api<AdminSettings>("GET", "/api/admin/settings");
export const adminPatchSettings = (patch: Partial<AdminSettings>) => api<AdminSettings>("PATCH", "/api/admin/settings", patch);

export const adminForbiddenNames = () => api<AdminForbiddenName[]>("GET", "/api/admin/forbidden-names");
export const adminAddForbiddenName = (word: string) => api<AdminForbiddenName>("POST", "/api/admin/forbidden-names", { word });

/**
 * Journal des actions d'administration (append-only), plus récent d'abord. Admin seulement.
 * Pagination par curseur : passer l'`id` de la dernière entrée reçue dans `before`.
 */
export const adminAudit = (limit = 50, before?: number) =>
  api<AdminAuditEntry[]>("GET", `/api/admin/audit?limit=${limit}${before !== undefined ? `&before=${before}` : ""}`);
