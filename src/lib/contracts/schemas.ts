/**
 * Schémas zod du contrat KUDO (v2) : miroir EXACT de `types.ts` (même noms, même formes).
 *
 *  - Sert à vérifier à l'exécution que les vraies réponses du back (tests/backend) et les données
 *    simulées du front (src/lib/api/mock) respectent le contrat : `schema.parse(donnée)`.
 *  - Chaque schéma d'objet est STRICT : un champ inconnu est une erreur (faute de frappe, champ oublié dans le contrat).
 *  - Contrôle de compilation : `Assert<Equal<z.infer<typeof xSchema>, X>>` casse `tsc` si un schéma et son type divergent
 *    (champ ajouté, retiré, rendu optionnel, type changé). Quand tu modifies `types.ts`, mets ce fichier à jour.
 *  - Les identifiants sont des chaînes non vides (le contrat ne dit pas « uuid » : les données simulées peuvent utiliser
 *    d'autres formes). Les dates sont des chaînes ISO 8601 UTC avec `Z` (« 2026-12-08T09:30:00.000Z »).
 *
 * Ce fichier ne dépend que de `zod` et de `./types` : il peut être importé côté front comme côté back.
 */
import { z } from "zod";
import type {
  AdminAuditEntry,
  AdminForbiddenName,
  AdminMember,
  AdminPhoto,
  AdminPromoCreate,
  AdminPromoRow,
  AdminQuestion,
  AdminReport,
  AdminSettings,
  AnswerRequest,
  ApiErrorBody,
  Candidate,
  ClientFunnelEvent,
  ErrorCode,
  Flame,
  FlameCardProps,
  FlamesResponse,
  FunnelEvent,
  GrowthBreakdown,
  InviteInfo,
  KpiGrowth,
  KpiRetention,
  Kpis,
  LinkKind,
  Me,
  PhotoReviewAction,
  PromoCounterCardProps,
  PromoPublic,
  PromoScope,
  RetentionRate,
  PushPayload,
  QuestionPublic,
  QuestionTheme,
  Relation,
  ReportKind,
  ReportResolveAction,
  Role,
  SessionState,
} from "./types";

// ───────────── Contrôle de compilation ─────────────

/** Vrai seulement si A et B sont strictement identiques (champs optionnels compris). */
export type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
/** `Assert<Equal<...>>` ne compile que si l'égalité est vraie. */
export type Assert<T extends true> = T;

// ───────────── Primitives ─────────────

const id = z.string().min(1);
const date = z.iso.datetime();
const count = z.number().int().min(0);

export const questionThemeSchema = z.enum(["style", "humour", "ambiance", "ambition", "entraide"]);
export const promoScopeSchema = z.enum(["promo", "filiere", "etablissement"]);
export const roleSchema = z.enum(["player", "ambassador"]);
export const errorCodeSchema = z.enum([
  "unauthenticated",
  "forbidden",
  "not_found",
  "validation",
  "adult_required",
  "name_not_allowed",
  "already_member",
  "promo_not_open",
  "pause_active",
  "shuffle_used",
  "photo_rejected",
  "rate_limited",
  "conflict",
  "internal",
]);

export const apiErrorBodySchema = z.strictObject({
  error: z.strictObject({ code: errorCodeSchema, message: z.string() }),
});

// ───────────── Promo, profil, invitation ─────────────

export const promoPublicSchema = z.strictObject({
  id,
  label: z.string().min(1),
  etablissement: z.string(),
  filiere: z.string(),
  niveau: z.string(),
  annee: z.string(),
  memberCount: count,
  openThreshold: z.number().int().min(1),
  isOpen: z.boolean(),
  missing: count,
  scope: promoScopeSchema,
  suggestWiden: z.boolean(),
  ambassadorName: z.string().nullable(),
});

export const meSchema = z.strictObject({
  id,
  displayName: z.string().min(1),
  photoUrl: z.string().nullable(),
  classNickname: z.string().nullable(),
  isAnonymous: z.boolean(),
  notificationsEnabled: z.boolean(),
  appInstalled: z.boolean(),
  hiddenFromPolls: z.boolean(),
  role: roleSchema,
  isAdmin: z.boolean(),
  promo: promoPublicSchema.nullable(),
  flamesUnread: count,
  flamesTotal: count,
  membershipStatus: z.enum(["active", "quarantined", "removed"]).optional(),
  quarantinedUntil: date.optional(),
});

export const inviteInfoSchema = z.strictObject({
  code: z.string().min(1),
  url: z.string().min(1),
  joinedCount: count,
  visitCount: count.optional(),
  signupCount: count.optional(),
  eligibleCount: count.optional(),
  activatedCount: count.optional(),
  promo: promoPublicSchema.nullable(),
});

// ───────────── Sondage ─────────────

export const questionPublicSchema = z.strictObject({
  id,
  text: z.string().min(1),
  theme: questionThemeSchema,
});

export const candidateSchema = z.strictObject({
  userId: id,
  displayName: z.string().min(1),
  photoUrl: z.string().nullable(),
  classNickname: z.string().nullable(),
});

export const sessionStateSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("locked"), promo: promoPublicSchema }),
  z.strictObject({ status: z.literal("pause"), resumeAt: date, invite: inviteInfoSchema }),
  z.strictObject({
    status: z.literal("active"),
    sessionId: id,
    index: z.number().int().min(1),
    total: z.number().int().min(1),
    question: questionPublicSchema,
    candidates: z.array(candidateSchema).length(4),
    shuffleAvailable: z.boolean(),
  }),
  z.strictObject({ status: z.literal("no_candidates"), promo: promoPublicSchema }),
]);

export const answerRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ sessionId: id, questionId: id, action: z.literal("vote"), candidateId: id }),
  z.strictObject({ sessionId: id, questionId: id, action: z.literal("skip") }),
  z.strictObject({ sessionId: id, questionId: id, action: z.literal("shuffle") }),
]);

export const relationSchema = z.enum(["know", "unknown"]);

// ───────────── Kudos reçus ─────────────

export const flameSchema = z.strictObject({
  id,
  question: questionPublicSchema,
  receivedAt: date,
  kind: z.enum(["vote", "welcome"]).optional(),
  shared: z.boolean(),
  seen: z.boolean().optional(),
  cardUrl: z.string().min(1),
});

export const flamesResponseSchema = z.strictObject({
  items: z.array(flameSchema),
  unreadCount: count,
});

// ───────────── Signalements, suivi, push ─────────────

export const reportKindSchema = z.enum(["fake_profile", "not_in_promo", "claim_name", "inappropriate_photo"]);
export const funnelEventSchema = z.enum([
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
]);
export const clientFunnelEventSchema = z.enum([
  "install_prompt_shown",
  "install_accepted",
  "notif_prompt_shown",
  "notif_accepted",
  "share_intent",
  "share_clicked",
  "share_completed",
  "account_secured",
]);
export const linkKindSchema = z.enum(["personal", "community"]);

export const pushPayloadSchema = z.strictObject({
  title: z.string().refine((v): boolean => v === "Kudo", "Le titre doit être « Kudo »."),
  body: z.string().min(1),
  url: z.string().startsWith("/"),
  tag: z.string().min(1),
});

export const flameCardPropsSchema = z.strictObject({
  question: z.string(),
  promoLabel: z.string(),
  flameCount: count,
  inviteLink: z.string(),
  theme: z.enum(["dark", "light"]),
});

export const promoCounterCardPropsSchema = z.strictObject({
  promoLabel: z.string(),
  memberCount: count,
  openThreshold: z.number().int().min(1),
  inviteLink: z.string(),
  theme: z.enum(["dark", "light"]),
});

// ───────────── Administration ─────────────

export const adminQuestionSchema = z.strictObject({
  id,
  text: z.string().min(1),
  theme: questionThemeSchema,
  active: z.boolean(),
  createdAt: date,
});

export const adminPromoRowSchema = z.strictObject({
  id,
  label: z.string().min(1),
  memberCount: count,
  openThreshold: z.number().int().min(1),
  isOpen: z.boolean(),
  scope: promoScopeSchema,
  ambassadorName: z.string().nullable(),
  createdAt: date,
});

export const adminReportSchema = z.strictObject({
  id,
  kind: reportKindSchema,
  status: z.enum(["open", "dismissed", "actioned"]),
  promoId: id,
  targetUserId: z.string().nullable(),
  targetDisplayName: z.string().nullable(),
  targetPhotoUrl: z.string().nullable(),
  targetStatus: z.enum(["active", "quarantined", "removed"]).optional(),
  reportCount: count,
  eligibleReporters: count.optional(),
  quarantinedUntil: date.nullable().optional(),
  createdAt: date,
});

export const adminSettingsSchema = z.strictObject({
  openThreshold: z.number().int(),
  questionsPerSession: z.number().int(),
  pauseMinutes: z.number().int(),
  reportsBeforeRemoval: z.number().int(),
  flameDeliveryDelayHoursMin: z.number(),
  flameDeliveryDelayHoursMax: z.number(),
  flameBatchMinutes: z.number().int().optional(),
  minDrawsPerWeek: z.number().int().optional(),
  widenAfterDays: z.number().int().optional(),
  welcomeFlameEnabled: z.boolean().optional(),
  pushFlameEnabled: z.boolean().optional(),
  pushQuietStartHour: z.number().int().min(0).max(23).optional(),
  pushQuietEndHour: z.number().int().min(0).max(23).optional(),
});

export const growthBreakdownSchema = z.strictObject({ visits: count, signupsAttributed: count, activated: count });
export const kpiGrowthSchema = z.strictObject({
  activationRate: z.number().min(0),
  activatedReferrals: count,
  activeUsers: count,
  shareIntents: count,
  personal: growthBreakdownSchema,
  community: growthBreakdownSchema,
});
export const retentionRateSchema = z.strictObject({ cohort: count, retained: count, rate: z.number().min(0).max(1) });
export const kpiRetentionSchema = z.strictObject({ timezone: z.string().min(1), d7Strict: retentionRateSchema, d7to13: retentionRateSchema });
export const kpiAcquisitionSchema = z.strictObject({
  landingVisits: count,
  requestsPending: count,
  requestsAccepted: count,
  requestsRejected: count,
  promosOpen: count,
  promosWaiting: count,
  usersActivated: count,
  cardShares: count,
  personalSignups: count,
});

export const kpisSchema = z.strictObject({
  windowDays: z.number().int().min(1),
  promosOpen: z.strictObject({ value: z.number(), target: z.literal(10), stopBelow: z.literal(3) }),
  sharersRate: z.strictObject({ value: z.number(), target: z.literal(0.2), stopBelow: z.literal(0.05) }),
  newViaSharedLinkRate: z.strictObject({ value: z.number(), target: z.literal(0.5), stopBelow: z.literal(0.2) }),
  d7Retention: z.strictObject({ value: z.number(), target: z.literal(0.3), stopBelow: z.literal(0.1) }),
  viralCoefficient: z.strictObject({ value: z.number(), target: z.literal(0.5), stopBelow: z.literal(0.1) }),
  medianSecondsClickToFirstVote: z.strictObject({ value: z.number(), target: z.literal(60), stopAbove: z.literal(180) }),
  funnel: z.record(funnelEventSchema, z.number().int().min(0)),
  sampleSizes: z.record(z.string(), z.number()).optional(),
  growth: kpiGrowthSchema.optional(),
  retention: kpiRetentionSchema.optional(),
  acquisition: kpiAcquisitionSchema.optional(),
});

export const adminAuditEntrySchema = z.strictObject({
  id: z.number().int(),
  actorId: z.string().nullable(),
  actorEmail: z.string().nullable(),
  action: z.string().min(1),
  targetUserId: z.string().nullable(),
  promoId: z.string().nullable(),
  reportId: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
  createdAt: date,
});

export const adminPromoCreateSchema = z.strictObject({
  etablissement: z.string().min(1),
  filiere: z.string().min(1),
  niveau: z.string().min(1),
  annee: z.string().min(1),
  openThreshold: z.number().int().optional(),
});

export const adminMemberSchema = z.strictObject({
  userId: id,
  displayName: z.string().min(1),
  photoUrl: z.string().nullable(),
  role: roleSchema,
  joinedAt: date,
  status: z.enum(["active", "quarantined", "removed"]).optional(),
});

export const reportResolveActionSchema = z.enum(["dismiss", "restore_member", "remove_member"]);
export const adminForbiddenNameSchema = z.strictObject({ id, word: z.string().min(1) });

export const adminPhotoSchema = z.strictObject({
  userId: id,
  displayName: z.string().min(1),
  photoUrl: z.string().min(1),
  promoId: id,
  promoLabel: z.string().optional(),
  createdAt: date,
});
export const photoReviewActionSchema = z.enum(["approve", "reject"]);

// ───────────── Corps de requête et enveloppes de réponse (décrits dans docs/CONTRACT.md, hors types.ts) ─────────────

export const joinRequestSchema = z.strictObject({
  inviteCode: z.string().min(1),
  displayName: z.string().min(1),
  isAdult: z.boolean(),
  classNickname: z.string().nullish(),
});
export const joinResponseSchema = z.strictObject({ me: meSchema });
export const photoUploadResponseSchema = z.strictObject({ photoUrl: z.string().min(1) });
export const inviteLinkResponseSchema = z.strictObject({ code: z.string().min(1), url: z.string().min(1) });
export const relationRequestSchema = z.strictObject({ relation: relationSchema });
export const reportRequestSchema = z.strictObject({ kind: reportKindSchema, targetUserId: id });
export const blockRequestSchema = z.strictObject({ targetUserId: id });
export const eventRequestSchema = z.strictObject({ event: clientFunnelEventSchema });
export const pushSubscriptionRequestSchema = z.strictObject({
  endpoint: z.string().min(1),
  keys: z.strictObject({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

// ───────────── Registre : « MÉTHODE /chemin » → schéma de la réponse JSON ─────────────

/**
 * Réponses JSON de chaque endpoint (statut de succès nominal). Les chemins dynamiques gardent leurs
 * accolades (`{code}`, `{id}`). Les endpoints sans corps (`204`) ou qui renvoient une image sont absents.
 */
export const RESPONSE_SCHEMAS = {
  "GET /api/promos/by-invite/{code}": promoPublicSchema,
  "POST /api/join": joinResponseSchema,
  "GET /api/me": meSchema,
  "PATCH /api/me": meSchema,
  "POST /api/me/photo": photoUploadResponseSchema,
  "GET /api/me/invite": inviteInfoSchema,
  "GET /api/promos/{promoId}": promoPublicSchema,
  "GET /api/session": sessionStateSchema,
  "POST /api/session/answer": sessionStateSchema,
  "GET /api/flames": flamesResponseSchema,
  "GET /api/admin/kpis": kpisSchema,
  "GET /api/admin/questions": z.array(adminQuestionSchema),
  "PATCH /api/admin/questions/{id}": adminQuestionSchema,
  "GET /api/admin/promos": z.array(adminPromoRowSchema),
  "POST /api/admin/promos": adminPromoRowSchema,
  "PATCH /api/admin/promos/{id}": adminPromoRowSchema,
  "GET /api/admin/promos/{id}/members": z.array(adminMemberSchema),
  "POST /api/admin/promos/{id}/invite-link": inviteLinkResponseSchema,
  "GET /api/admin/reports": z.array(adminReportSchema),
  "GET /api/admin/settings": adminSettingsSchema,
  "PATCH /api/admin/settings": adminSettingsSchema,
  "GET /api/admin/forbidden-names": z.array(adminForbiddenNameSchema),
  "GET /api/admin/photos": z.array(adminPhotoSchema),
  "GET /api/admin/audit": z.array(adminAuditEntrySchema),
} as const;

export type ResponseKey = keyof typeof RESPONSE_SCHEMAS;

// ───────────── Vérification de cohérence avec types.ts (échoue à la compilation en cas de divergence) ─────────────

export type _ContractChecks = [
  Assert<Equal<z.infer<typeof questionThemeSchema>, QuestionTheme>>,
  Assert<Equal<z.infer<typeof promoScopeSchema>, PromoScope>>,
  Assert<Equal<z.infer<typeof roleSchema>, Role>>,
  Assert<Equal<z.infer<typeof errorCodeSchema>, ErrorCode>>,
  Assert<Equal<z.infer<typeof apiErrorBodySchema>, ApiErrorBody>>,
  Assert<Equal<z.infer<typeof promoPublicSchema>, PromoPublic>>,
  Assert<Equal<z.infer<typeof meSchema>, Me>>,
  Assert<Equal<z.infer<typeof inviteInfoSchema>, InviteInfo>>,
  Assert<Equal<z.infer<typeof questionPublicSchema>, QuestionPublic>>,
  Assert<Equal<z.infer<typeof candidateSchema>, Candidate>>,
  Assert<Equal<z.infer<typeof sessionStateSchema>, SessionState>>,
  Assert<Equal<z.infer<typeof answerRequestSchema>, AnswerRequest>>,
  Assert<Equal<z.infer<typeof relationSchema>, Relation>>,
  Assert<Equal<z.infer<typeof flameSchema>, Flame>>,
  Assert<Equal<z.infer<typeof flamesResponseSchema>, FlamesResponse>>,
  Assert<Equal<z.infer<typeof reportKindSchema>, ReportKind>>,
  Assert<Equal<z.infer<typeof funnelEventSchema>, FunnelEvent>>,
  Assert<Equal<z.infer<typeof clientFunnelEventSchema>, ClientFunnelEvent>>,
  Assert<Equal<z.infer<typeof linkKindSchema>, LinkKind>>,
  Assert<Equal<z.infer<typeof growthBreakdownSchema>, GrowthBreakdown>>,
  Assert<Equal<z.infer<typeof kpiGrowthSchema>, KpiGrowth>>,
  Assert<Equal<z.infer<typeof retentionRateSchema>, RetentionRate>>,
  Assert<Equal<z.infer<typeof kpiRetentionSchema>, KpiRetention>>,
  Assert<Equal<z.infer<typeof adminAuditEntrySchema>, AdminAuditEntry>>,
  Assert<Equal<z.infer<typeof pushPayloadSchema>, PushPayload>>,
  Assert<Equal<z.infer<typeof flameCardPropsSchema>, FlameCardProps>>,
  Assert<Equal<z.infer<typeof promoCounterCardPropsSchema>, PromoCounterCardProps>>,
  Assert<Equal<z.infer<typeof adminQuestionSchema>, AdminQuestion>>,
  Assert<Equal<z.infer<typeof adminPromoRowSchema>, AdminPromoRow>>,
  Assert<Equal<z.infer<typeof adminReportSchema>, AdminReport>>,
  Assert<Equal<z.infer<typeof adminSettingsSchema>, AdminSettings>>,
  Assert<Equal<z.infer<typeof kpisSchema>, Kpis>>,
  Assert<Equal<z.infer<typeof adminPromoCreateSchema>, AdminPromoCreate>>,
  Assert<Equal<z.infer<typeof adminMemberSchema>, AdminMember>>,
  Assert<Equal<z.infer<typeof reportResolveActionSchema>, ReportResolveAction>>,
  Assert<Equal<z.infer<typeof adminForbiddenNameSchema>, AdminForbiddenName>>,
  Assert<Equal<z.infer<typeof adminPhotoSchema>, AdminPhoto>>,
  Assert<Equal<z.infer<typeof photoReviewActionSchema>, PhotoReviewAction>>,
];
