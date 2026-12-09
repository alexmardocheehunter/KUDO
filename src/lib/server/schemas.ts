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

export const genderSchema = z.enum(["boy", "girl"]);

export const joinSchema = z.object({
  inviteCode: inviteCodeSchema,
  displayName: displayNameSchema,
  gender: genderSchema,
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

/** Événements que le CLIENT peut déclarer (invite_click et return_d7 sont réservés au serveur). */
export const CLIENT_EVENTS = [
  "join",
  "first_vote",
  "install_prompt_shown",
  "install_accepted",
  "notif_prompt_shown",
  "notif_accepted",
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
const audienceSchema = z.enum(["all", "boys", "girls"]);

export const questionInputSchema = z.object({
  text: questionTextSchema,
  theme: themeSchema,
  audience: audienceSchema.default("all"),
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
    audience: audienceSchema.optional(),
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
  action: z.enum(["dismiss", "remove_member", "restore_member", "remove_photo"]),
});

export const settingsPatchSchema = z
  .object({
    openThreshold: z.number().int().min(2).max(10000),
    questionsPerSession: z.number().int().min(1).max(50),
    pauseMinutes: z.number().int().min(0).max(10080),
    minHintGroupSize: z.number().int().min(1).max(1000),
    reportsBeforeRemoval: z.number().int().min(1).max(50),
    newAccountVoteDelayHours: z.number().int().min(0).max(720),
    hintRequiresNotifications: z.boolean(),
    flameDeliveryDelayHoursMin: z.number().min(0).max(72),
    flameDeliveryDelayHoursMax: z.number().min(0).max(72),
    flameBatchMinutes: z.number().int().min(1).max(1440),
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
export const statusQuerySchema = z.enum(["open", "dismissed", "actioned"]);
export const photoStatusQuerySchema = z.enum(["unchecked", "approved"]);
export const photoReviewSchema = z.object({ action: z.enum(["approve", "reject"]) });
