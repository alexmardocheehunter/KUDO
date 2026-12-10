import { z } from "zod";
import { classNicknameSchema, displayNameSchema } from "./names";

/** Identifiant (uuid) : format 8-4-4-4-12, sans exiger une version précise. */
export const idSchema = z.guid();

export const inviteCodeSchema = z
  .string()
  .trim()
  .min(3, "Code d'invitation invalide.")
  .max(32, "Code d'invitation invalide.")
  .regex(/^[A-Za-z0-9]+$/, "Code d'invitation invalide.");

export const promoSearchQuerySchema = z.object({
  etablissement: z.string().trim().min(1).max(120).optional(),
  filiere: z.string().trim().min(1).max(120).optional(),
  niveau: z.string().trim().min(1).max(40).optional(),
  annee: z.string().trim().min(1).max(20).optional(),
});
export const promoRequestSchema = z.object({
  firstName: displayNameSchema,
  etablissement: z.string().trim().min(2).max(120),
  filiere: z.string().trim().min(1).max(120),
  niveau: z.string().trim().min(1).max(40),
  annee: z.string().trim().min(1).max(20),
  isAdult: z.boolean(),
});
export const promoRequestResponseSchema = z.object({ id: idSchema, response: z.string().trim().min(3).max(500) });
export const promoRequestReviewSchema = z.object({
  action: z.enum(["accept", "reject", "more_info"]),
  note: z.string().trim().max(500).optional(),
});
export const publicEventSchema = z.object({
  event: z.enum(["landing_view", "promo_join_intent", "promo_create_intent", "promo_search", "public_qr_open", "promo_request_started"]),
});

/**
 * Inscription : prénom + case « 18 ans ou plus ». Le genre n'est plus demandé : un éventuel `gender`
 * envoyé par un ancien client est ignoré (jamais stocké). `classNickname` reste accepté (compatibilité).
 */
export const joinSchema = z.object({
  inviteCode: inviteCodeSchema,
  displayName: displayNameSchema,
  isAdult: z.boolean(),
  classNickname: classNicknameSchema.nullish(),
});

export const patchMeSchema = z.object({
  displayName: displayNameSchema.optional(),
  classNickname: classNicknameSchema.nullable().optional(),
  hiddenFromPolls: z.boolean().optional(),
  appInstalled: z.boolean().optional(),
  notificationsEnabled: z.boolean().optional(),
});

export const answerSchema = z.discriminatedUnion("action", [
  z.object({ sessionId: idSchema, questionId: idSchema, action: z.literal("vote"), candidateId: idSchema }),
  z.object({ sessionId: idSchema, questionId: idSchema, action: z.literal("skip") }),
  z.object({ sessionId: idSchema, questionId: idSchema, action: z.literal("shuffle") }),
]);

export const relationSchema = z.object({ relation: z.enum(["know", "unknown"]) });

export const reportSchema = z.object({
  kind: z.enum(["fake_profile", "not_in_promo", "claim_name", "inappropriate_photo"]),
  targetUserId: idSchema,
});

export const blockSchema = z.object({ targetUserId: idSchema });

/**
 * Événements que le CLIENT peut déclarer. Tout le reste est écrit par le serveur seul : `invite_click`, `referral_visit`,
 * `signup_attributed`, `session_completed`, `referral_qualified`, `return_d7`, `join`, `first_vote`.
 * `share_intent` est une INTENTION de partage (clic dans l'app), jamais une preuve de diffusion.
 * L'ancien nom `share_clicked` est accepté et enregistré comme `share_intent`.
 */
export const CLIENT_EVENTS = [
  "install_prompt_shown",
  "install_accepted",
  "notif_prompt_shown",
  "notif_accepted",
  "share_intent",
  "share_clicked",
  "share_completed",
  "account_secured",
] as const;
export const eventSchema = z.object({ event: z.enum(CLIENT_EVENTS) });

export const pushSubscriptionSchema = z.object({
  endpoint: z.url().max(2048),
  keys: z.object({
    p256dh: z.string().min(16).max(256),
    auth: z.string().min(8).max(128),
  }),
});
export const pushDeleteSchema = z.object({ endpoint: z.url().max(2048).optional() });

// ─── Administration ─────────────────────────────────────────────────────

const questionTextSchema = z.string().trim().min(5).max(200);
const themeSchema = z.enum(["style", "humour", "ambiance", "ambition", "entraide"]);

export const questionInputSchema = z.object({
  text: questionTextSchema,
  theme: themeSchema,
  active: z.boolean().default(false),
});

export const questionsCreateSchema = z.union([
  questionInputSchema,
  z.object({ items: z.array(questionInputSchema).min(1).max(300) }),
]);

export const questionPatchSchema = z
  .object({
    text: questionTextSchema.optional(),
    theme: themeSchema.optional(),
    active: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Aucun champ à modifier.");

const promoField = (max: number) => z.string().trim().min(1).max(max);
export const promoCreateSchema = z.object({
  etablissement: promoField(120).refine((s) => s.length >= 2, "Établissement trop court."),
  filiere: promoField(120),
  niveau: promoField(40),
  annee: promoField(20),
  openThreshold: z.number().int().min(2).max(10000).nullish(),
  scope: z.enum(["promo", "filiere", "etablissement"]).optional(),
});

export const promoPatchSchema = z
  .object({
    openThreshold: z.number().int().min(2).max(10000).nullable().optional(),
    scope: z.enum(["promo", "filiere", "etablissement"]).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Aucun champ à modifier.");

export const ambassadorSchema = z.object({ userId: idSchema });
export const inviteLinkSchema = z.object({ rotate: z.boolean().optional() });

export const reportResolveSchema = z.object({
  action: z.enum(["dismiss", "restore_member", "remove_member"]),
});

export const settingsPatchSchema = z
  .object({
    openThreshold: z.number().int().min(2).max(10000),
    questionsPerSession: z.number().int().min(1).max(50),
    pauseMinutes: z.number().int().min(0).max(10080),
    reportsBeforeRemoval: z.number().int().min(1).max(50),
    flameDeliveryDelayHoursMin: z.number().min(1).max(72),
    flameDeliveryDelayHoursMax: z.number().min(1).max(72),
    flameBatchMinutes: z.number().int().min(15).max(1440),
    minDrawsPerWeek: z.number().int().min(0).max(500),
    widenAfterDays: z.number().int().min(1).max(365),
    welcomeFlameEnabled: z.boolean(),
    pushFlameEnabled: z.boolean(),
    pushQuietStartHour: z.number().int().min(0).max(23),
    pushQuietEndHour: z.number().int().min(0).max(23),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Aucun champ à modifier.")
  .refine(
    (v) =>
      v.flameDeliveryDelayHoursMin === undefined ||
      v.flameDeliveryDelayHoursMax === undefined ||
      v.flameDeliveryDelayHoursMax >= v.flameDeliveryDelayHoursMin,
    "Le délai maximal doit être supérieur ou égal au délai minimal.",
  );

export const forbiddenNamesSchema = z.union([
  z.object({ word: z.string().trim().min(2).max(60) }),
  z.object({ words: z.array(z.string().trim().min(2).max(60)).min(1).max(200) }),
]);

export const kpisQuerySchema = z.coerce.number().int().min(1).max(365);
export const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z.coerce.number().int().min(1).optional(),
});
export const statusQuerySchema = z.enum(["open", "dismissed", "actioned"]);
export const photoStatusQuerySchema = z.enum(["unchecked", "approved"]);
export const photoReviewSchema = z.object({ action: z.enum(["approve", "reject"]) });
