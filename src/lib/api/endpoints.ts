import type {
  AdminForbiddenName,
  AdminMember,
  AdminPromoCreate,
  AdminPromoRow,
  AdminQuestion,
  AdminReport,
  AdminSettings,
  AnswerRequest,
  FlamesResponse,
  FunnelEvent,
  Gender,
  InviteInfo,
  Kpis,
  LeaderboardResponse,
  Me,
  PromoPublic,
  PromoScope,
  Relation,
  ReportKind,
  ReportResolveAction,
  SessionState,
} from "@/lib/contracts/types";
import { API_MOCKS, api } from "./client";

/** Une fonction par endpoint de docs/CONTRACT.md. */

// ───────── Promo, profil, invitation ─────────

/** Public. Côté navigateur : enregistre `invite_click`. `preview` = rendu serveur (aperçu de lien), sans comptage. */
export const getPromoByInvite = (code: string, opts: { preview?: boolean } = {}) =>
  api<PromoPublic>("GET", `/api/promos/by-invite/${encodeURIComponent(code)}${opts.preview ? "?preview=1" : ""}`);

export interface JoinBody {
  inviteCode: string;
  displayName: string;
  gender: Gender;
  isAdult: boolean;
  classNickname?: string;
}
export const join = (body: JoinBody) => api<{ me: Me }>("POST", "/api/join", body);

export const getMe = () => api<Me>("GET", "/api/me");

export interface PatchMeBody {
  displayName?: string;
  classNickname?: string;
  hiddenFromPolls?: boolean;
  appInstalled?: boolean;
  notificationsEnabled?: boolean;
}
export const patchMe = (body: PatchMeBody) => api<Me>("PATCH", "/api/me", body);

/** `file` : image carrée ≤ 512 px, JPEG/WebP ≤ ~150 Ko (voir src/lib/ui/image.ts). */
export const uploadPhoto = (file: Blob) => {
  const fd = new FormData();
  fd.append("file", file, file.type === "image/webp" ? "photo.webp" : "photo.jpg");
  return api<{ photoUrl: string }>("POST", "/api/me/photo", undefined, { formData: fd });
};
export const deletePhoto = () => api<void>("DELETE", "/api/me/photo");
export const deleteMe = () => api<void>("DELETE", "/api/me");

export interface PushSubscriptionBody {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}
export const putPushSubscription = (body: PushSubscriptionBody) => api<void>("PUT", "/api/me/push-subscription", body);
export const deletePushSubscription = () => api<void>("DELETE", "/api/me/push-subscription");

export const getInvite = () => api<InviteInfo>("GET", "/api/me/invite");
export const getPromo = (promoId: string) => api<PromoPublic>("GET", `/api/promos/${encodeURIComponent(promoId)}`);

// ───────── Sondage ─────────

export const getSession = () => api<SessionState>("GET", "/api/session");
export const answer = (body: AnswerRequest) => api<SessionState>("POST", "/api/session/answer", body);
export const setRelation = (userId: string, relation: Relation) =>
  api<void>("POST", `/api/people/${encodeURIComponent(userId)}/relation`, { relation });

// ───────── Flammes, classement, cartes ─────────

export const getFlames = () => api<FlamesResponse>("GET", "/api/flames");
export const markFlameSeen = (id: string) => api<void>("POST", `/api/flames/${encodeURIComponent(id)}/seen`);
export const markFlameShared = (id: string) => api<void>("POST", `/api/flames/${encodeURIComponent(id)}/shared`);
export const getLeaderboard = () => api<LeaderboardResponse>("GET", "/api/leaderboard");

/** URL de l'image du compteur « 17/20 pour ouvrir… » (carte 1080×1920 de la promo du joueur). */
export function promoCounterCardUrl(props?: { promoLabel: string; memberCount: number; openThreshold: number; inviteLink: string }) {
  if (API_MOCKS && props) {
    const q = new URLSearchParams({
      label: props.promoLabel,
      n: String(props.memberCount),
      t: String(props.openThreshold),
      link: props.inviteLink,
    });
    return `/mock/share/promo-counter?${q.toString()}`;
  }
  return "/api/share/promo-counter";
}

// ───────── Signalements, blocages, suivi ─────────

export const report = (kind: ReportKind, targetUserId: string) => api<void>("POST", "/api/reports", { kind, targetUserId });
export const block = (targetUserId: string) => api<void>("POST", "/api/blocks", { targetUserId });
export const trackEvent = (event: FunnelEvent) => api<void>("POST", "/api/events", { event });

// ───────── Administration ─────────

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

export const adminReports = (status: "open" | "dismissed" | "actioned" = "open") =>
  api<AdminReport[]>("GET", `/api/admin/reports?status=${status}`);
export const adminResolveReport = (id: string, action: ReportResolveAction) =>
  api<void>("POST", `/api/admin/reports/${encodeURIComponent(id)}/resolve`, { action });

export const adminGetSettings = () => api<AdminSettings>("GET", "/api/admin/settings");
export const adminPatchSettings = (patch: Partial<AdminSettings>) => api<AdminSettings>("PATCH", "/api/admin/settings", patch);

export const adminForbiddenNames = () => api<AdminForbiddenName[]>("GET", "/api/admin/forbidden-names");
export const adminAddForbiddenName = (word: string) => api<AdminForbiddenName>("POST", "/api/admin/forbidden-names", { word });
