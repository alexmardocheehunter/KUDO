import type {
  AdminAuditEntry,
  AdminForbiddenName,
  AdminPromoRow,
  AdminQuestion,
  AdminReport,
  AdminSettings,
  Kpis,
  QuestionTheme,
} from "@/lib/contracts/types";

/** Jeux de données simulés (NEXT_PUBLIC_API_MOCKS=1), alignés sur le contrat v2 (ni genre, ni photo, ni indice, ni classement). Réalistes, en français avec une touche de nouchi. */

// ───────── Promos ─────────

export interface MockPromoSeed {
  id: string;
  code: string;
  etablissement: string;
  filiere: string;
  niveau: string;
  annee: string;
  /** Inscrits avant l'arrivée du joueur. */
  baseCount: number;
  openThreshold: number;
  ambassadorName: string | null;
  /** Vrai : la promo se remplit toute seule après l'inscription du joueur (démo « 17/20 → ouverte »). */
  autoFill: boolean;
}

export const PROMOS: MockPromoSeed[] = [
  {
    id: "p_droit_l3",
    code: "fhb-droit-l3",
    etablissement: "Université FHB",
    filiere: "Droit",
    niveau: "L3",
    annee: "2026-2027",
    baseCount: 17,
    openThreshold: 20,
    ambassadorName: "Kouadio",
    autoFill: true,
  },
  {
    id: "p_rt_l3",
    code: "esatic-rt-l3",
    etablissement: "ESATIC",
    filiere: "Réseaux & Télécoms",
    niveau: "L3",
    annee: "2026-2027",
    baseCount: 34,
    openThreshold: 20,
    ambassadorName: "Aminata",
    autoFill: false,
  },
];

export const CODE_ALIASES: Record<string, string> = {
  demo: "esatic-rt-l3",
  k9x2: "esatic-rt-l3",
};

export function promoLabel(p: Pick<MockPromoSeed, "etablissement" | "filiere" | "niveau" | "annee">): string {
  return `${p.etablissement} · ${p.filiere} · ${p.niveau} · ${p.annee}`;
}

// ───────── Membres de la communauté ─────────

export interface MockPerson {
  id: string;
  first: string;
  initial: string;
  /** Teinte de départ de l'avatar graphique (l'interface la dérive du prénom : aucune photo). */
  hue: number;
}

export const PEOPLE: MockPerson[] = [
  { id: "u_awa", first: "Awa", initial: "K", hue: 24 },
  { id: "u_koffi", first: "Koffi", initial: "A", hue: 38 },
  { id: "u_aya", first: "Aya", initial: "T", hue: 12 },
  { id: "u_yao", first: "Yao", initial: "D", hue: 44 },
  { id: "u_mariam", first: "Mariam", initial: "S", hue: 8 },
  { id: "u_serge", first: "Serge", initial: "N", hue: 30 },
  { id: "u_fatou", first: "Fatou", initial: "C", hue: 18 },
  { id: "u_kevin", first: "Kévin", initial: "B", hue: 50 },
  { id: "u_adjoua", first: "Adjoua", initial: "L", hue: 4 },
  { id: "u_ibrahim", first: "Ibrahim", initial: "T", hue: 34 },
  { id: "u_prisca", first: "Prisca", initial: "M", hue: 20 },
  { id: "u_junior", first: "Junior", initial: "Z", hue: 42 },
  { id: "u_nadege", first: "Nadège", initial: "F", hue: 14 },
  { id: "u_cedric", first: "Cédric", initial: "A", hue: 28 },
  { id: "u_olivia", first: "Olivia", initial: "D", hue: 10 },
  { id: "u_brice", first: "Brice", initial: "K", hue: 46 },
  { id: "u_salimata", first: "Salimata", initial: "B", hue: 6 },
  { id: "u_moussa", first: "Moussa", initial: "D", hue: 36 },
];

// ───────── Questions ─────────

export interface MockQuestion {
  id: string;
  text: string;
  theme: QuestionTheme;
}

export const QUESTIONS: MockQuestion[] = [
  { id: "q01", text: "Qui va devenir boss en premier ?", theme: "ambition" },
  { id: "q02", text: "Qui est le plus enjaillé de l'amphi ?", theme: "ambiance" },
  { id: "q03", text: "Avec qui tu montes un business ?", theme: "ambition" },
  { id: "q04", text: "Qui met l'ambiance dès qu'il arrive ?", theme: "ambiance" },
  { id: "q05", text: "Qui a toujours le meilleur drip ?", theme: "style" },
  { id: "q06", text: "Qui te fait rire sans même essayer ?", theme: "humour" },
  { id: "q07", text: "Qui partage ses cours sans jamais râler ?", theme: "entraide" },
  { id: "q08", text: "Qui te sauve la veille des exams ?", theme: "entraide" },
  { id: "q09", text: "Qui ferait un délégué en or ?", theme: "ambition" },
  { id: "q10", text: "Qui a le meilleur humour du groupe ?", theme: "humour" },
  { id: "q11", text: "Qui trouve toujours le bon plan sur le campus ?", theme: "ambiance" },
  { id: "q12", text: "Qui reste solide quand ça chauffe ?", theme: "entraide" },
  { id: "q13", text: "Qui est le mieux sapé du groupe ?", theme: "style" },
  { id: "q14", text: "Qui a toujours la classe, même sans effort ?", theme: "style" },
  { id: "q15", text: "Qui va sortir major ?", theme: "ambition" },
  { id: "q16", text: "Qui a la meilleure énergie le lundi matin ?", theme: "ambiance" },
  { id: "q17", text: "Qui est ton partenaire idéal pour un exposé ?", theme: "entraide" },
  { id: "q18", text: "Qui raconte les meilleures anecdotes ?", theme: "humour" },
  { id: "q19", text: "Qui a le style le plus original ?", theme: "style" },
  { id: "q20", text: "Qui aura sa propre entreprise avant 30 ans ?", theme: "ambition" },
];

/** Kudos de départ (aucun indice sur le votant ; le dernier est le Kudo de bienvenue de l'équipe). */
export const SEED_FLAMES: Array<{ qId: string; hoursAgo: number; seen: boolean }> = [
  { qId: "q01", hoursAgo: 3, seen: false },
  { qId: "q02", hoursAgo: 1.2, seen: false },
  { qId: "q04", hoursAgo: 26, seen: true },
];

/** Kudos qui « arrivent » après chaque session terminée (démo). */
export const ARRIVING_FLAMES: Array<{ qId: string }> = [{ qId: "q10" }, { qId: "q12" }, { qId: "q03" }, { qId: "q06" }];

// ───────── Admin ─────────

export const ADMIN_PROMOS: AdminPromoRow[] = [
  { id: "p_droit_l3", label: "Université FHB · Droit · L3 · 2026-2027", memberCount: 17, openThreshold: 20, isOpen: false, scope: "promo", ambassadorName: "Kouadio", createdAt: "2026-11-24T09:00:00Z" },
  { id: "p_rt_l3", label: "ESATIC · Réseaux & Télécoms · L3 · 2026-2027", memberCount: 34, openThreshold: 20, isOpen: true, scope: "promo", ambassadorName: "Aminata", createdAt: "2026-11-24T09:10:00Z" },
  { id: "p_info_l2", label: "INP-HB · Génie informatique · L2 · 2026-2027", memberCount: 52, openThreshold: 20, isOpen: true, scope: "promo", ambassadorName: "Yannick", createdAt: "2026-11-25T08:00:00Z" },
  { id: "p_gestion_l1", label: "Université Alassane Ouattara · Gestion · L1 · 2026-2027", memberCount: 28, openThreshold: 20, isOpen: true, scope: "promo", ambassadorName: null, createdAt: "2026-11-26T14:20:00Z" },
  { id: "p_bts_compta", label: "Institut Supérieur de Gestion · BTS Comptabilité · BTS1 · 2026-2027", memberCount: 9, openThreshold: 20, isOpen: false, scope: "promo", ambassadorName: "Estelle", createdAt: "2026-11-27T10:00:00Z" },
  { id: "p_psycho_l2", label: "Université FHB · Psychologie · L2 · 2026-2027", memberCount: 21, openThreshold: 20, isOpen: true, scope: "filiere", ambassadorName: null, createdAt: "2026-11-28T16:45:00Z" },
];

export function seedAdminQuestions(): AdminQuestion[] {
  return QUESTIONS.map((q, i) => ({
    id: q.id,
    text: q.text,
    theme: q.theme,
    active: i !== 16 && i !== 18,
    createdAt: `2026-11-${String(10 + (i % 15)).padStart(2, "0")}T09:00:00Z`,
  }));
}

/** Signalements : `targetStatus`, `eligibleReporters` et `quarantinedUntil` suivent le contrat v2 (admin seulement). */
export function seedAdminReports(now = Date.now()): AdminReport[] {
  return [
    {
      id: "r1", kind: "not_in_promo", status: "open", promoId: "p_droit_l3", targetUserId: "u_cedric", targetDisplayName: "Cédric A.", targetPhotoUrl: null,
      targetStatus: "quarantined", reportCount: 4, eligibleReporters: 3, quarantinedUntil: new Date(now + 17 * 3_600_000).toISOString(), createdAt: "2026-12-07T18:20:00Z",
    },
    {
      id: "r2", kind: "fake_profile", status: "open", promoId: "p_droit_l3", targetUserId: "u_prisca", targetDisplayName: "Prisca M.", targetPhotoUrl: null,
      targetStatus: "active", reportCount: 2, eligibleReporters: 1, quarantinedUntil: null, createdAt: "2026-12-08T07:05:00Z",
    },
    {
      id: "r3", kind: "inappropriate_photo", status: "open", promoId: "p_rt_l3", targetUserId: "u_kevin", targetDisplayName: "Kévin B.", targetPhotoUrl: null,
      targetStatus: "active", reportCount: 2, eligibleReporters: 2, quarantinedUntil: null, createdAt: "2026-12-08T09:40:00Z",
    },
    {
      id: "r4", kind: "claim_name", status: "open", promoId: "p_rt_l3", targetUserId: "u_olivia", targetDisplayName: "Olivia D.", targetPhotoUrl: null,
      targetStatus: "active", reportCount: 1, eligibleReporters: 1, quarantinedUntil: null, createdAt: "2026-12-08T11:12:00Z",
    },
    {
      id: "r5", kind: "not_in_promo", status: "actioned", promoId: "p_rt_l3", targetUserId: "u_moussa", targetDisplayName: "Moussa D.", targetPhotoUrl: null,
      targetStatus: "removed", reportCount: 3, eligibleReporters: 3, quarantinedUntil: null, createdAt: "2026-12-05T12:00:00Z",
    },
    {
      id: "r6", kind: "fake_profile", status: "dismissed", promoId: "p_droit_l3", targetUserId: "u_junior", targetDisplayName: "Junior Z.", targetPhotoUrl: null,
      targetStatus: "active", reportCount: 1, eligibleReporters: 1, quarantinedUntil: null, createdAt: "2026-12-04T15:30:00Z",
    },
  ];
}

/** Journal d'administration de départ (id décroissants, plus récent d'abord comme le serveur). */
export function seedAudit(now = Date.now()): AdminAuditEntry[] {
  const ago = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const admin = { actorId: "me_admin", actorEmail: "admin@kudo.example" };
  return [
    { id: 9, ...admin, action: "report_remove_member", targetUserId: "u_moussa", promoId: "p_rt_l3", reportId: "r5", details: { reportKind: "not_in_promo" }, createdAt: ago(30) },
    { id: 8, actorId: null, actorEmail: null, action: "quarantine_started", targetUserId: "u_cedric", promoId: "p_droit_l3", reportId: "r1", details: { until: ago(-17) }, createdAt: ago(7) },
    { id: 7, ...admin, action: "report_dismiss", targetUserId: "u_junior", promoId: "p_droit_l3", reportId: "r6", details: {}, createdAt: ago(52) },
    { id: 6, ...admin, action: "settings_update", targetUserId: null, promoId: null, reportId: null, details: { patch: { pauseMinutes: 60 } }, createdAt: ago(70) },
    { id: 5, ...admin, action: "ambassador_set", targetUserId: "u_koffi", promoId: "p_droit_l3", reportId: null, details: {}, createdAt: ago(96) },
    { id: 4, ...admin, action: "question_create", targetUserId: null, promoId: null, reportId: null, details: { count: 20 }, createdAt: ago(120) },
    { id: 3, ...admin, action: "promo_create", targetUserId: null, promoId: "p_rt_l3", reportId: null, details: { label: "ESATIC" }, createdAt: ago(140) },
    { id: 2, ...admin, action: "invite_link_create", targetUserId: null, promoId: "p_rt_l3", reportId: null, details: { kind: "community" }, createdAt: ago(141) },
    { id: 1, actorId: null, actorEmail: null, action: "quarantine_expired", targetUserId: "u_serge", promoId: "p_droit_l3", reportId: null, details: {}, createdAt: ago(160) },
  ];
}

export const DEFAULT_SETTINGS: AdminSettings = {
  openThreshold: 20,
  questionsPerSession: 12,
  pauseMinutes: 60,
  reportsBeforeRemoval: 3,
  flameDeliveryDelayHoursMin: 2,
  flameDeliveryDelayHoursMax: 6,
  flameBatchMinutes: 60,
  minDrawsPerWeek: 8,
  widenAfterDays: 7,
  welcomeFlameEnabled: true,
  pushFlameEnabled: true,
  pushQuietStartHour: 22,
  pushQuietEndHour: 7,
};

export const SEED_FORBIDDEN: AdminForbiddenName[] = ["admin", "kudo", "connard", "merde", "putain", "salope"].map((word, i) => ({
  id: `fw${i + 1}`,
  word,
}));

export function mockKpis(days: number): Kpis {
  const k = days / 28;
  const n = (v: number) => Math.round(v * (0.35 + 0.65 * k));
  return {
    windowDays: days,
    promosOpen: { value: 6, target: 10, stopBelow: 3 },
    sharersRate: { value: 0.14, target: 0.2, stopBelow: 0.05 },
    newViaSharedLinkRate: { value: 0.41, target: 0.5, stopBelow: 0.2 },
    d7Retention: { value: 0.22, target: 0.3, stopBelow: 0.1 },
    viralCoefficient: { value: 0.31, target: 0.5, stopBelow: 0.1 },
    medianSecondsClickToFirstVote: { value: 74, target: 60, stopAbove: 180 },
    funnel: {
      invite_click: n(1840),
      join: n(1126),
      first_vote: n(982),
      install_prompt_shown: n(700),
      install_accepted: n(301),
      notif_prompt_shown: n(640),
      notif_accepted: n(288),
      share_clicked: 0,
      share_completed: 0,
      account_secured: n(117),
      return_d7: n(244),
      share_intent: n(241),
      referral_visit: n(1840),
      signup_attributed: n(1090),
      session_completed: n(930),
      referral_qualified: n(610),
      landing_view: n(3900),
      promo_join_intent: n(610),
      promo_create_intent: n(280),
      promo_search: n(460),
      public_qr_open: n(850),
      personal_qr_open: n(420),
      promo_request_started: n(193),
      promo_request_submitted: n(126),
      promo_request_accepted: n(85),
      promo_request_rejected: n(12),
      promo_opened: n(6),
    },
    sampleSizes: { playersInWindow: n(1126), playersTotal: 1480, joinsInWindow: n(1126), d7Cohort: n(420), clickToFirstVote: n(982) },
    growth: {
      activationRate: 0.27,
      activatedReferrals: n(610),
      activeUsers: n(2260),
      shareIntents: n(241),
      personal: { visits: n(1240), signupsAttributed: n(760), activated: n(402) },
      community: { visits: n(600), signupsAttributed: n(330), activated: n(208) },
    },
    retention: {
      timezone: "Africa/Abidjan",
      d7Strict: { cohort: n(420), retained: n(96), rate: 0.2286 },
      d7to13: { cohort: n(310), retained: n(118), rate: 0.3806 },
    },
    acquisition: {
      landingVisits: n(3900), requestsPending: 7, requestsAccepted: n(85), requestsRejected: n(12),
      promosOpen: 6, promosWaiting: 23, usersActivated: n(930), cardShares: n(84), personalSignups: n(760),
    },
  };
}

export const FORBIDDEN_NAME_RE = /admin|kudo|connard|merde|putain|salope/i;
