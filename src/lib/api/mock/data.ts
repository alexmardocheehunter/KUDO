import type {
  AdminForbiddenName,
  AdminPhoto,
  AdminPromoRow,
  AdminQuestion,
  AdminReport,
  AdminSettings,
  Gender,
  Kpis,
  QuestionAudience,
  QuestionTheme,
} from "@/lib/contracts/types";

/** Jeux de données simulés (NEXT_PUBLIC_API_MOCKS=1). Réalistes, en français avec une touche de nouchi. */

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

// ───────── Camarades ─────────

export interface MockPerson {
  id: string;
  first: string;
  initial: string;
  gender: Gender;
  nickname: string | null;
  hue: number;
  photo: boolean;
}

export const PEOPLE: MockPerson[] = [
  { id: "u_awa", first: "Awa", initial: "K", gender: "girl", nickname: "Awa la Reine", hue: 24, photo: true },
  { id: "u_koffi", first: "Koffi", initial: "A", gender: "boy", nickname: "Le Cerveau", hue: 38, photo: true },
  { id: "u_aya", first: "Aya", initial: "T", gender: "girl", nickname: null, hue: 12, photo: false },
  { id: "u_yao", first: "Yao", initial: "D", gender: "boy", nickname: "DJ Yao", hue: 44, photo: true },
  { id: "u_mariam", first: "Mariam", initial: "S", gender: "girl", nickname: "Mimi", hue: 8, photo: true },
  { id: "u_serge", first: "Serge", initial: "N", gender: "boy", nickname: "Le Délégué", hue: 30, photo: false },
  { id: "u_fatou", first: "Fatou", initial: "C", gender: "girl", nickname: null, hue: 18, photo: true },
  { id: "u_kevin", first: "Kévin", initial: "B", gender: "boy", nickname: "KB", hue: 50, photo: false },
  { id: "u_adjoua", first: "Adjoua", initial: "L", gender: "girl", nickname: "Adjo", hue: 4, photo: true },
  { id: "u_ibrahim", first: "Ibrahim", initial: "T", gender: "boy", nickname: "Ibou", hue: 34, photo: true },
  { id: "u_prisca", first: "Prisca", initial: "M", gender: "girl", nickname: null, hue: 20, photo: false },
  { id: "u_junior", first: "Junior", initial: "Z", gender: "boy", nickname: "Junior le Sage", hue: 42, photo: true },
  { id: "u_nadege", first: "Nadège", initial: "F", gender: "girl", nickname: "Nana", hue: 14, photo: true },
  { id: "u_cedric", first: "Cédric", initial: "A", gender: "boy", nickname: null, hue: 28, photo: false },
  { id: "u_olivia", first: "Olivia", initial: "D", gender: "girl", nickname: null, hue: 10, photo: true },
  { id: "u_brice", first: "Brice", initial: "K", gender: "boy", nickname: "Le Boss", hue: 46, photo: true },
  { id: "u_salimata", first: "Salimata", initial: "B", gender: "girl", nickname: "Sali", hue: 6, photo: false },
  { id: "u_moussa", first: "Moussa", initial: "D", gender: "boy", nickname: null, hue: 36, photo: true },
];

/** « Photo » simulée : buste stylisé sur dégradé chaud (data URI, aucun fichier ni réseau). */
export function avatarDataUrl(hue: number): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="hsl(${hue} 70% 62%)"/><stop offset="1" stop-color="hsl(${(hue + 18) % 360} 60% 38%)"/></linearGradient></defs>` +
    `<rect width="96" height="96" fill="url(#g)"/>` +
    `<circle cx="48" cy="38" r="17" fill="hsl(${hue} 35% 22%)" opacity=".9"/>` +
    `<path d="M14 96c2-22 16-30 34-30s32 8 34 30z" fill="hsl(${hue} 35% 22%)" opacity=".9"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// ───────── Questions ─────────

export interface MockQuestion {
  id: string;
  text: string;
  theme: QuestionTheme;
  audience: QuestionAudience;
}

export const QUESTIONS: MockQuestion[] = [
  { id: "q01", text: "Qui va devenir boss en premier ?", theme: "ambition", audience: "all" },
  { id: "q02", text: "Qui est le plus enjaillé de l'amphi ?", theme: "ambiance", audience: "all" },
  { id: "q03", text: "Avec qui tu montes un business ?", theme: "ambition", audience: "all" },
  { id: "q04", text: "Qui met l'ambiance dès qu'il arrive ?", theme: "ambiance", audience: "all" },
  { id: "q05", text: "Qui a toujours le meilleur drip de la promo ?", theme: "style", audience: "all" },
  { id: "q06", text: "Qui te fait rire sans même essayer ?", theme: "humour", audience: "all" },
  { id: "q07", text: "Qui partage ses cours sans jamais râler ?", theme: "entraide", audience: "all" },
  { id: "q08", text: "Qui te sauve la veille des exams ?", theme: "entraide", audience: "all" },
  { id: "q09", text: "Qui ferait un délégué en or ?", theme: "ambition", audience: "all" },
  { id: "q10", text: "Qui a le meilleur humour de la promo ?", theme: "humour", audience: "all" },
  { id: "q11", text: "Qui trouve toujours le bon plan sur le campus ?", theme: "ambiance", audience: "all" },
  { id: "q12", text: "Qui reste solide quand ça chauffe ?", theme: "entraide", audience: "all" },
  { id: "q13", text: "Qui est le garçon le mieux sapé de la promo ?", theme: "style", audience: "boys" },
  { id: "q14", text: "Qui est la fille la plus stylée de la promo ?", theme: "style", audience: "girls" },
  { id: "q15", text: "Qui va sortir major de la promo ?", theme: "ambition", audience: "all" },
  { id: "q16", text: "Qui a la meilleure énergie le lundi matin ?", theme: "ambiance", audience: "all" },
  { id: "q17", text: "Qui est ton partenaire idéal pour un exposé ?", theme: "entraide", audience: "all" },
  { id: "q18", text: "Qui raconte les meilleures anecdotes ?", theme: "humour", audience: "all" },
  { id: "q19", text: "Qui a le style le plus original ?", theme: "style", audience: "all" },
  { id: "q20", text: "Qui aura sa propre entreprise avant 30 ans ?", theme: "ambition", audience: "all" },
];

/** Flammes de départ (la dernière est la « flamme de bienvenue » de l'équipe). */
export const SEED_FLAMES: Array<{ qId: string; hint: string; hoursAgo: number; seen: boolean }> = [
  { qId: "q01", hint: "Une fille de L3 Droit", hoursAgo: 3, seen: false },
  { qId: "q02", hint: "Quelqu'un de ta promo", hoursAgo: 1.2, seen: false },
  { qId: "q04", hint: "Un compliment de l'équipe Flamme", hoursAgo: 26, seen: true },
];

/** Flammes qui « arrivent » après chaque session terminée (démo). */
export const ARRIVING_FLAMES: Array<{ qId: string; hint: string }> = [
  { qId: "q10", hint: "Un garçon de L3 Droit" },
  { qId: "q12", hint: "Quelqu'un de ta promo" },
  { qId: "q03", hint: "Une fille de L3 Droit" },
  { qId: "q06", hint: "Un garçon de L3 Droit" },
];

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
    audience: q.audience,
    active: i !== 16 && i !== 18,
    createdAt: `2026-11-${String(10 + (i % 15)).padStart(2, "0")}T09:00:00Z`,
  }));
}

export function seedAdminReports(): AdminReport[] {
  return [
    { id: "r1", kind: "not_in_promo", status: "open", promoId: "p_droit_l3", targetUserId: "u_cedric", targetDisplayName: "Cédric A.", targetPhotoUrl: null, reportCount: 3, createdAt: "2026-12-07T18:20:00Z" },
    { id: "r2", kind: "fake_profile", status: "open", promoId: "p_droit_l3", targetUserId: "u_prisca", targetDisplayName: "Prisca M.", targetPhotoUrl: avatarDataUrl(20), reportCount: 1, createdAt: "2026-12-08T07:05:00Z" },
    { id: "r3", kind: "inappropriate_photo", status: "open", promoId: "p_rt_l3", targetUserId: "u_kevin", targetDisplayName: "Kévin B.", targetPhotoUrl: avatarDataUrl(50), reportCount: 2, createdAt: "2026-12-08T09:40:00Z" },
    { id: "r4", kind: "claim_name", status: "open", promoId: "p_rt_l3", targetUserId: "u_olivia", targetDisplayName: "Olivia D.", targetPhotoUrl: null, reportCount: 1, createdAt: "2026-12-08T11:12:00Z" },
    { id: "r5", kind: "not_in_promo", status: "actioned", promoId: "p_rt_l3", targetUserId: "u_moussa", targetDisplayName: "Moussa D.", targetPhotoUrl: null, reportCount: 3, createdAt: "2026-12-05T12:00:00Z" },
    { id: "r6", kind: "fake_profile", status: "dismissed", promoId: "p_droit_l3", targetUserId: "u_junior", targetDisplayName: "Junior Z.", targetPhotoUrl: null, reportCount: 1, createdAt: "2026-12-04T15:30:00Z" },
  ];
}

export const DEFAULT_SETTINGS: AdminSettings = {
  openThreshold: 20,
  questionsPerSession: 12,
  pauseMinutes: 60,
  minHintGroupSize: 10,
  reportsBeforeRemoval: 3,
  newAccountVoteDelayHours: 48,
  hintRequiresNotifications: false,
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

/** Photos à vérifier (file « unchecked »), plus anciennes d'abord. */
export function seedAdminPhotos(): AdminPhoto[] {
  return [
    { userId: "u_prisca", displayName: "Prisca M.", photoUrl: avatarDataUrl(20), promoId: "p_droit_l3", promoLabel: "Université FHB · Droit · L3", createdAt: "2026-12-08T07:05:00Z" },
    { userId: "u_kevin", displayName: "Kévin B.", photoUrl: avatarDataUrl(50), promoId: "p_rt_l3", promoLabel: "ESATIC · Réseaux & Télécoms · L3", createdAt: "2026-12-08T09:40:00Z" },
    { userId: "u_brice", displayName: "Brice K.", photoUrl: avatarDataUrl(210), promoId: "p_droit_l3", promoLabel: "Université FHB · Droit · L3", createdAt: "2026-12-08T10:15:00Z" },
    { userId: "u_nadege", displayName: "Nadège F.", photoUrl: avatarDataUrl(330), promoId: "p_rt_l3", promoLabel: "ESATIC · Réseaux & Télécoms · L3", createdAt: "2026-12-08T11:02:00Z" },
    { userId: "u_ibrahim", displayName: "Ibrahim T.", photoUrl: avatarDataUrl(120), promoId: "p_droit_l3", promoLabel: "Université FHB · Droit · L3", createdAt: "2026-12-08T12:30:00Z" },
  ];
}

export const SEED_FORBIDDEN: AdminForbiddenName[] = ["admin", "flamme", "connard", "merde", "putain", "salope"].map((word, i) => ({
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
      share_clicked: n(241),
      share_completed: n(168),
      account_secured: n(117),
      return_d7: n(244),
    },
  };
}

export const FORBIDDEN_NAME_RE = /admin|flamme|connard|merde|putain|salope/i;
