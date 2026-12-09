import type {
  AdminMember,
  AdminPhoto,
  AdminPromoRow,
  AdminQuestion,
  AdminReport,
  Candidate,
  Flame,
  FlamesResponse,
  FunnelEvent,
  InviteInfo,
  Kpis,
  LeaderboardResponse,
  Me,
  PromoPublic,
  QuestionPublic,
  SessionState,
} from "@/lib/contracts/types";

/**
 * Passage des JSON renvoyés par les fonctions SQL aux types du contrat.
 * Les photos sont servies par GET /api/photos/{userId}?v={version} (contrôle d'appartenance).
 */

export const photoUrl = (userId: string, version: number | string | null | undefined): string | null =>
  version ? `/api/photos/${userId}?v=${version}` : null;

export const iso = (v: string | Date): string => new Date(v).toISOString();

export const inviteUrl = (siteUrl: string, code: string): string => `${siteUrl}/j/${code}`;

/** Lien court affiché sur les cartes : « flamme.app/j/ab12 » (sans protocole). */
export function shortInviteLink(siteUrl: string, code: string): string {
  return `${siteUrl.replace(/^https?:\/\//, "")}/j/${code}`;
}

type Num = number;

export interface SqlMe {
  id: string;
  displayName: string;
  gender: "boy" | "girl";
  photoV: Num | null;
  classNickname: string | null;
  notificationsEnabled: boolean;
  appInstalled: boolean;
  hiddenFromPolls: boolean;
  role: "player" | "ambassador";
  membershipStatus?: "active" | "removed";
  promo: PromoPublic;
  flamesUnread: Num;
  flamesTotal: Num;
}

export function toMe(sql: SqlMe, flags: { isAnonymous: boolean; isAdmin: boolean }): Me {
  return {
    id: sql.id,
    displayName: sql.displayName,
    gender: sql.gender,
    photoUrl: photoUrl(sql.id, sql.photoV),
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
    ...(sql.membershipStatus === "removed" ? { membershipStatus: "removed" as const } : {}),
  };
}

/** Me synthétique d'un admin qui n'a jamais rejoint de promo (pas de profil joueur). */
export function adminOnlyMe(id: string, label: string, flags: { isAnonymous: boolean }): Me {
  return {
    id,
    displayName: label,
    gender: "boy",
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

const toCandidate = (c: SqlCandidate): Candidate => ({
  userId: c.userId,
  displayName: c.displayName,
  photoUrl: photoUrl(c.userId, c.photoV),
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

export function toSessionState(sql: SqlSession, siteUrl: string): SessionState {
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
        candidates: sql.candidates.map(toCandidate),
        shuffleAvailable: sql.shuffleAvailable,
      };
  }
}

interface SqlFlames {
  items: Array<{
    id: string;
    question: QuestionPublic;
    hint: string | null;
    hintLocked: boolean;
    receivedAt: string;
    shared: boolean;
    seen?: boolean;
  }>;
  unreadCount: Num;
}

export function toFlamesResponse(sql: SqlFlames): FlamesResponse {
  return {
    items: sql.items.map(
      (f): Flame => ({
        id: f.id,
        question: f.question,
        hint: f.hint,
        hintLocked: f.hintLocked,
        receivedAt: iso(f.receivedAt),
        shared: f.shared,
        seen: f.seen === true,
        cardUrl: `/api/share/flame/${f.id}`,
      }),
    ),
    unreadCount: Number(sql.unreadCount),
  };
}

interface SqlLeaderboard {
  weekStart: string;
  resetsAt: string;
  questions: Array<{
    question: QuestionPublic;
    top3: Array<{ rank: 1 | 2 | 3; userId: string; displayName: string; photoV: Num | null; flames: Num }>;
  }>;
}

export function toLeaderboard(sql: SqlLeaderboard): LeaderboardResponse {
  return {
    weekStart: iso(sql.weekStart),
    resetsAt: iso(sql.resetsAt),
    questions: sql.questions.map((q) => ({
      question: q.question,
      top3: q.top3.map((e) => ({
        rank: Number(e.rank) as 1 | 2 | 3,
        userId: e.userId,
        displayName: e.displayName,
        photoUrl: photoUrl(e.userId, e.photoV),
        flames: Number(e.flames),
      })),
    })),
  };
}

interface SqlAdminMember {
  userId: string;
  displayName: string;
  photoV: Num | null;
  role: "player" | "ambassador";
  status: "active" | "removed";
  joinedAt: string;
}

export function toAdminMember(m: SqlAdminMember): AdminMember {
  return {
    userId: m.userId,
    displayName: m.displayName,
    photoUrl: photoUrl(m.userId, m.photoV),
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

export function toAdminQuestion(q: AdminQuestion): AdminQuestion {
  return { ...q, createdAt: iso(q.createdAt) };
}

export function toAdminPromoRow(r: AdminPromoRow): AdminPromoRow {
  return { ...r, createdAt: iso(r.createdAt) };
}

interface SqlAdminReport extends Omit<AdminReport, "targetPhotoUrl"> {
  photoV: Num | null;
}

export function toAdminReport(r: SqlAdminReport): AdminReport {
  const { photoV, ...rest } = r;
  return {
    ...rest,
    createdAt: iso(r.createdAt),
    targetPhotoUrl: r.targetUserId ? photoUrl(r.targetUserId, photoV) : null,
  };
}

interface SqlKpis {
  windowDays: Num;
  promosOpen: Num;
  sharersRate: Num;
  newViaSharedLinkRate: Num;
  d7Retention: Num;
  viralCoefficient: Num;
  medianSecondsClickToFirstVote: Num;
  funnel: Record<FunnelEvent, Num>;
  sampleSizes: Record<string, Num>;
}

export function toKpis(sql: SqlKpis): Kpis & { sampleSizes: Record<string, number> } {
  const n = (v: Num) => Number(v);
  const funnel = Object.fromEntries(Object.entries(sql.funnel).map(([k, v]) => [k, n(v)])) as Record<FunnelEvent, number>;
  return {
    windowDays: n(sql.windowDays),
    promosOpen: { value: n(sql.promosOpen), target: 10, stopBelow: 3 },
    sharersRate: { value: n(sql.sharersRate), target: 0.2, stopBelow: 0.05 },
    newViaSharedLinkRate: { value: n(sql.newViaSharedLinkRate), target: 0.5, stopBelow: 0.2 },
    d7Retention: { value: n(sql.d7Retention), target: 0.3, stopBelow: 0.1 },
    viralCoefficient: { value: n(sql.viralCoefficient), target: 0.5, stopBelow: 0.1 },
    medianSecondsClickToFirstVote: { value: n(sql.medianSecondsClickToFirstVote), target: 60, stopAbove: 180 },
    funnel,
    sampleSizes: Object.fromEntries(Object.entries(sql.sampleSizes).map(([k, v]) => [k, n(v)])),
  };
}
