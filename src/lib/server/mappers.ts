import type {
  AdminAuditEntry,
  AdminMember,
  AdminPhoto,
  AdminPromoRow,
  AdminQuestion,
  AdminReport,
  AdminSettings,
  Candidate,
  Flame,
  FlamesResponse,
  FunnelEvent,
  InviteInfo,
  Kpis,
  Me,
  PromoPublic,
  QuestionPublic,
  SessionState,
} from "@/lib/contracts/types";

/**
 * Passage des JSON renvoyés par les fonctions SQL aux types du contrat.
 * Les photos sont désactivées par défaut (PHOTOS_ENABLED absent) : `photoUrl` vaut alors toujours `null`.
 * Activées, elles sont servies par GET /api/photos/{userId}?v={version} (contrôle d'appartenance).
 * Aucune clé `gender`, `hint`, `vote_id` / `voterId` n'est jamais recopiée dans une réponse : chaque mapper
 * construit l'objet champ par champ (liste blanche).
 */

export const photoUrl = (
  userId: string,
  version: number | string | null | undefined,
  enabled = true,
): string | null => (enabled && version ? `/api/photos/${userId}?v=${version}` : null);

export const iso = (v: string | Date): string => new Date(v).toISOString();

export const inviteUrl = (siteUrl: string, code: string): string => `${siteUrl}/j/${code}`;
export const discoveryReferralUrl = (siteUrl: string, code: string): string => `${siteUrl}/r/${code}`;

/** Lien court affiché sur les cartes : « kudo.app/j/ab12 » (sans protocole). */
export function shortInviteLink(siteUrl: string, code: string): string {
  return `${siteUrl.replace(/^https?:\/\//, "")}/j/${code}`;
}

type Num = number;

export interface SqlMe {
  id: string;
  displayName: string;
  photoV: Num | null;
  classNickname: string | null;
  notificationsEnabled: boolean;
  appInstalled: boolean;
  hiddenFromPolls: boolean;
  role: "player" | "ambassador";
  membershipStatus?: "active" | "quarantined" | "removed";
  quarantinedUntil?: string | null;
  promo: PromoPublic;
  flamesUnread: Num;
  flamesTotal: Num;
}

export function toMe(sql: SqlMe, flags: { isAnonymous: boolean; isAdmin: boolean; photos?: boolean }): Me {
  const status = sql.membershipStatus;
  return {
    id: sql.id,
    displayName: sql.displayName,
    photoUrl: photoUrl(sql.id, sql.photoV, flags.photos === true),
    classNickname: sql.classNickname,
    isAnonymous: flags.isAnonymous,
    notificationsEnabled: sql.notificationsEnabled,
    appInstalled: sql.appInstalled,
    hiddenFromPolls: sql.hiddenFromPolls,
    role: sql.role,
    isAdmin: flags.isAdmin,
    promo: sql.promo,
    flamesUnread: Number(sql.flamesUnread),
    flamesTotal: Number(sql.flamesTotal),
    // Absent = actif.
    ...(status === "removed" || status === "quarantined" ? { membershipStatus: status } : {}),
    ...(status === "quarantined" && sql.quarantinedUntil ? { quarantinedUntil: iso(sql.quarantinedUntil) } : {}),
  };
}

/** Me synthétique d'un admin qui n'a jamais rejoint de promo (pas de profil joueur). */
export function adminOnlyMe(id: string, label: string, flags: { isAnonymous: boolean }): Me {
  return {
    id,
    displayName: label,
    photoUrl: null,
    classNickname: null,
    isAnonymous: flags.isAnonymous,
    notificationsEnabled: false,
    appInstalled: false,
    hiddenFromPolls: true,
    role: "player",
    isAdmin: true,
    promo: null,
    flamesUnread: 0,
    flamesTotal: 0,
  };
}

/** Compte authentifié qui n'a pas encore rejoint de communauté : autorise l'accès au partage personnel. */
export function noPromoMe(id: string, flags: { isAnonymous: boolean }): Me {
  return {
    id, displayName: "Étudiant", photoUrl: null, classNickname: null,
    isAnonymous: flags.isAnonymous, notificationsEnabled: false, appInstalled: false,
    hiddenFromPolls: true, role: "player", isAdmin: false, promo: null, flamesUnread: 0, flamesTotal: 0,
  };
}

export interface SqlInvite {
  code: string;
  joinedCount: Num;
  promo: PromoPublic;
}

export function toInviteInfo(sql: SqlInvite, siteUrl: string): InviteInfo {
  return {
    code: sql.code,
    url: inviteUrl(siteUrl, sql.code),
    joinedCount: Number(sql.joinedCount),
    promo: sql.promo,
  };
}

interface SqlCandidate {
  userId: string;
  displayName: string;
  photoV: Num | null;
  classNickname: string | null;
}

const toCandidate = (c: SqlCandidate, photos: boolean): Candidate => ({
  userId: c.userId,
  displayName: c.displayName,
  photoUrl: photoUrl(c.userId, c.photoV, photos),
  classNickname: c.classNickname,
});

type SqlSession =
  | { status: "locked"; promo: PromoPublic }
  | { status: "no_candidates"; promo: PromoPublic }
  | { status: "pause"; resumeAt: string; invite: SqlInvite }
  | {
      status: "active";
      sessionId: string;
      index: Num;
      total: Num;
      question: QuestionPublic;
      candidates: SqlCandidate[];
      shuffleAvailable: boolean;
    };

export function toSessionState(sql: SqlSession, siteUrl: string, photos = false): SessionState {
  switch (sql.status) {
    case "locked":
    case "no_candidates":
      return sql;
    case "pause":
      return { status: "pause", resumeAt: iso(sql.resumeAt), invite: toInviteInfo(sql.invite, siteUrl) };
    case "active":
      return {
        status: "active",
        sessionId: sql.sessionId,
        index: Number(sql.index),
        total: Number(sql.total),
        question: sql.question,
        candidates: sql.candidates.map((c) => toCandidate(c, photos)),
        shuffleAvailable: sql.shuffleAvailable,
      };
  }
}

interface SqlFlames {
  items: Array<{
    id: string;
    question: QuestionPublic;
    kind?: "vote" | "welcome";
    receivedAt: string;
    shared: boolean;
    seen?: boolean;
  }>;
  unreadCount: Num;
}

/** Liste blanche : même si la base renvoyait un indice ou un identifiant de vote, rien ne sort d'ici. */
export function toFlamesResponse(sql: SqlFlames): FlamesResponse {
  return {
    items: sql.items.map(
      (f): Flame => ({
        id: f.id,
        question: { id: f.question.id, text: f.question.text, theme: f.question.theme },
        ...(f.kind === "welcome" || f.kind === "vote" ? { kind: f.kind } : {}),
        receivedAt: iso(f.receivedAt),
        shared: f.shared,
        seen: f.seen === true,
        cardUrl: `/api/share/flame/${f.id}`,
      }),
    ),
    unreadCount: Number(sql.unreadCount),
  };
}

interface SqlAdminMember {
  userId: string;
  displayName: string;
  photoV: Num | null;
  role: "player" | "ambassador";
  status: "active" | "quarantined" | "removed";
  joinedAt: string;
}

export function toAdminMember(m: SqlAdminMember, photos = false): AdminMember {
  return {
    userId: m.userId,
    displayName: m.displayName,
    photoUrl: photoUrl(m.userId, m.photoV, photos),
    role: m.role,
    joinedAt: iso(m.joinedAt),
    status: m.status,
  };
}

export interface SqlAdminPhotoRow {
  userId: string;
  displayName: string;
  photoV: Num;
  promoId: string;
  promoLabel: string;
  createdAt: string;
}

export function toAdminPhoto(p: SqlAdminPhotoRow): AdminPhoto {
  return {
    userId: p.userId,
    displayName: p.displayName,
    photoUrl: `/api/photos/${p.userId}?v=${Number(p.photoV)}`,
    promoId: p.promoId,
    promoLabel: p.promoLabel,
    createdAt: iso(p.createdAt),
  };
}

/** `audience` reste en base (ignorée : toute question est « tous ») mais ne sort plus. */
export function toAdminQuestion(q: AdminQuestion): AdminQuestion {
  return { id: q.id, text: q.text, theme: q.theme, active: q.active, createdAt: iso(q.createdAt) };
}

export function toAdminPromoRow(r: AdminPromoRow): AdminPromoRow {
  return { ...r, createdAt: iso(r.createdAt) };
}

interface SqlAdminReport extends Omit<AdminReport, "targetPhotoUrl" | "quarantinedUntil" | "targetStatus"> {
  photoV: Num | null;
  memberStatus?: "active" | "quarantined" | "removed" | null;
  quarantinedUntil?: string | null;
}

export function toAdminReport(r: SqlAdminReport, photos = false): AdminReport {
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    promoId: r.promoId,
    targetUserId: r.targetUserId,
    targetDisplayName: r.targetDisplayName,
    targetPhotoUrl: r.targetUserId ? photoUrl(r.targetUserId, r.photoV, photos) : null,
    ...(r.memberStatus ? { targetStatus: r.memberStatus } : {}),
    reportCount: Number(r.reportCount),
    ...(r.eligibleReporters !== undefined ? { eligibleReporters: Number(r.eligibleReporters) } : {}),
    ...(r.quarantinedUntil !== undefined ? { quarantinedUntil: r.quarantinedUntil ? iso(r.quarantinedUntil) : null } : {}),
    createdAt: iso(r.createdAt),
  };
}

const SETTINGS_KEYS = [
  "openThreshold",
  "questionsPerSession",
  "pauseMinutes",
  "reportsBeforeRemoval",
  "flameDeliveryDelayHoursMin",
  "flameDeliveryDelayHoursMax",
  "flameBatchMinutes",
  "minDrawsPerWeek",
  "widenAfterDays",
  "welcomeFlameEnabled",
  "pushFlameEnabled",
  "pushQuietStartHour",
  "pushQuietEndHour",
] as const;

/** Réglages : liste blanche (les anciens réglages d'indice et de règle des 48 h ne sortent plus). */
export function toAdminSettings(sql: Record<string, unknown>): AdminSettings {
  const out: Record<string, unknown> = {};
  for (const k of SETTINGS_KEYS) if (sql[k] !== undefined && sql[k] !== null) out[k] = sql[k];
  return out as unknown as AdminSettings;
}

const FUNNEL_EVENTS: FunnelEvent[] = [
  "invite_click",
  "join",
  "first_vote",
  "install_prompt_shown",
  "install_accepted",
  "notif_prompt_shown",
  "notif_accepted",
  "share_clicked",
  "share_completed",
  "account_secured",
  "return_d7",
  "share_intent",
  "referral_visit",
  "signup_attributed",
  "session_completed",
  "referral_qualified",
  "landing_view",
  "promo_join_intent",
  "promo_create_intent",
  "promo_search",
  "public_qr_open",
  "personal_qr_open",
  "promo_request_started",
  "promo_request_submitted",
  "promo_request_accepted",
  "promo_request_rejected",
  "promo_opened",
];

interface SqlBreakdown {
  visits?: Num;
  signupsAttributed?: Num;
  activated?: Num;
}
interface SqlRetention {
  cohort?: Num;
  retained?: Num;
  rate?: Num;
}
interface SqlKpis {
  windowDays: Num;
  promosOpen: Num;
  sharersRate: Num;
  newViaSharedLinkRate: Num;
  d7Retention: Num;
  viralCoefficient: Num;
  medianSecondsClickToFirstVote: Num;
  funnel: Partial<Record<FunnelEvent, Num>>;
  sampleSizes: Record<string, Num>;
  growth?: {
    activationRate?: Num;
    activatedReferrals?: Num;
    activeUsers?: Num;
    shareIntents?: Num;
    personal?: SqlBreakdown;
    community?: SqlBreakdown;
  } | null;
  retention?: { timezone?: string; d7Strict?: SqlRetention; d7to13?: SqlRetention } | null;
  acquisition?: Partial<Record<"landingVisits" | "requestsPending" | "requestsAccepted" | "requestsRejected" | "promosOpen" | "promosWaiting" | "usersActivated" | "cardShares" | "personalSignups", Num>> | null;
}

const n = (v: Num | undefined | null) => Number(v ?? 0);
const breakdown = (b: SqlBreakdown | undefined) => ({ visits: n(b?.visits), signupsAttributed: n(b?.signupsAttributed), activated: n(b?.activated) });

export function toKpis(sql: SqlKpis): Kpis & { sampleSizes: Record<string, number> } {
  // Toutes les clés de l'entonnoir sont présentes. Valeur de la base si elle la fournit ; sinon, pour les événements d'attribution
  // v2, la valeur déduite de `growth` (la base ne les ventile pas encore dans `funnel`) ; sinon 0.
  const g = sql.growth;
  const derived: Partial<Record<FunnelEvent, number>> = g
    ? {
        share_intent: n(g.shareIntents),
        referral_visit: n(g.personal?.visits) + n(g.community?.visits),
        signup_attributed: n(g.personal?.signupsAttributed) + n(g.community?.signupsAttributed),
        referral_qualified: n(g.activatedReferrals),
      }
    : {};
  const funnel = Object.fromEntries(
    FUNNEL_EVENTS.map((k) => [k, sql.funnel?.[k] !== undefined && sql.funnel[k] !== null ? n(sql.funnel[k]) : (derived[k] ?? 0)]),
  ) as Record<FunnelEvent, number>;
  const out: Kpis & { sampleSizes: Record<string, number> } = {
    windowDays: n(sql.windowDays),
    promosOpen: { value: n(sql.promosOpen), target: 10, stopBelow: 3 },
    sharersRate: { value: n(sql.sharersRate), target: 0.2, stopBelow: 0.05 },
    newViaSharedLinkRate: { value: n(sql.newViaSharedLinkRate), target: 0.5, stopBelow: 0.2 },
    d7Retention: { value: n(sql.d7Retention), target: 0.3, stopBelow: 0.1 },
    viralCoefficient: { value: n(sql.viralCoefficient), target: 0.5, stopBelow: 0.1 },
    medianSecondsClickToFirstVote: { value: n(sql.medianSecondsClickToFirstVote), target: 60, stopAbove: 180 },
    funnel,
    sampleSizes: Object.fromEntries(Object.entries(sql.sampleSizes ?? {}).map(([k, v]) => [k, n(v)])),
  };
  if (sql.growth) {
    out.growth = {
      activationRate: n(sql.growth.activationRate),
      activatedReferrals: n(sql.growth.activatedReferrals),
      activeUsers: n(sql.growth.activeUsers),
      shareIntents: n(sql.growth.shareIntents),
      personal: breakdown(sql.growth.personal),
      community: breakdown(sql.growth.community),
    };
  }
  if (sql.retention) {
    const r = (x: SqlRetention | undefined) => ({ cohort: n(x?.cohort), retained: n(x?.retained), rate: n(x?.rate) });
    out.retention = { timezone: sql.retention.timezone ?? "Africa/Abidjan", d7Strict: r(sql.retention.d7Strict), d7to13: r(sql.retention.d7to13) };
  }
  if (sql.acquisition) {
    out.acquisition = {
      landingVisits: n(sql.acquisition.landingVisits),
      requestsPending: n(sql.acquisition.requestsPending),
      requestsAccepted: n(sql.acquisition.requestsAccepted),
      requestsRejected: n(sql.acquisition.requestsRejected),
      promosOpen: n(sql.acquisition.promosOpen),
      promosWaiting: n(sql.acquisition.promosWaiting),
      usersActivated: n(sql.acquisition.usersActivated),
      cardShares: n(sql.acquisition.cardShares),
      personalSignups: n(sql.acquisition.personalSignups),
    };
  }
  return out;
}

interface SqlAuditEntry {
  id: Num;
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  targetUserId?: string | null;
  promoId?: string | null;
  reportId?: string | null;
  details?: Record<string, unknown> | null;
  createdAt: string;
}

export function toAuditEntry(e: SqlAuditEntry): AdminAuditEntry {
  return {
    id: Number(e.id),
    actorId: e.actorId ?? null,
    actorEmail: e.actorEmail ?? null,
    action: e.action,
    targetUserId: e.targetUserId ?? null,
    promoId: e.promoId ?? null,
    reportId: e.reportId ?? null,
    details: e.details ?? {},
    createdAt: iso(e.createdAt),
  };
}
