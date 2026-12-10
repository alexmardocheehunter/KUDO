import type {
  AnswerRequest,
  ClientFunnelEvent,
  FlamesResponse,
  InviteInfo,
  Me,
  PromoPublic,
  Relation,
  ReportKind,
  SessionState,
} from "@/lib/contracts/types";
import { API_MOCKS, api } from "./client";

/** Une fonction par endpoint de docs/CONTRACT.md. */

// ───────── Promo, profil, invitation ─────────

/** Public. Côté navigateur : enregistre `invite_click`. `preview` = rendu serveur (aperçu de lien), sans comptage. */
export const getPromoByInvite = (code: string, opts: { preview?: boolean } = {}) =>
  api<PromoPublic>("GET", `/api/promos/by-invite/${encodeURIComponent(code)}${opts.preview ? "?preview=1" : ""}`);

/** Inscription : prénom + case « 18 ans ou plus » (plus de genre, de surnom ni de photo). */
export interface JoinBody {
  inviteCode: string;
  displayName: string;
  isAdult: boolean;
}
export const join = (body: JoinBody) => api<{ me: Me }>("POST", "/api/join", body);

export const getMe = () => api<Me>("GET", "/api/me");

export interface PatchMeBody {
  displayName?: string;
  hiddenFromPolls?: boolean;
  appInstalled?: boolean;
  notificationsEnabled?: boolean;
}
export const patchMe = (body: PatchMeBody) => api<Me>("PATCH", "/api/me", body);

export const deleteMe = () => api<void>("DELETE", "/api/me");

/** Photo de profil : multipart (champ `file`), JPEG recadré côté appareil. Réponse : l'URL versionnée de la photo. */
export function uploadPhoto(blob: Blob) {
  const form = new FormData();
  form.append("file", blob, "photo.jpg");
  return api<{ photoUrl: string }>("POST", "/api/me/photo", undefined, { formData: form });
}
export const deletePhoto = () => api<void>("DELETE", "/api/me/photo");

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

// ───────── Kudos, cartes ─────────

export const getFlames = () => api<FlamesResponse>("GET", "/api/flames");
export const markFlameSeen = (id: string) => api<void>("POST", `/api/flames/${encodeURIComponent(id)}/seen`);
export const markFlameShared = (id: string) => api<void>("POST", `/api/flames/${encodeURIComponent(id)}/shared`);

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
/**
 * Événements envoyés par le navigateur. `share_intent` = clic sur un bouton de partage (jamais une preuve de diffusion :
 * la diffusion réelle est mesurée côté serveur par les visites et inscriptions attribuées aux liens).
 */
export type ClientEvent = ClientFunnelEvent;
export const trackEvent = (event: ClientEvent) => api<void>("POST", "/api/events", { event });
