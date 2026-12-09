/**
 * Contrat d'interface Flamme — types partagés front ↔ back.
 * Source de vérité : docs/CONTRACT.md (lire d'abord).
 * Règle : modifications ADDITIVES uniquement, consignées dans le Changelog de docs/CONTRACT.md.
 * Les dates sont des chaînes ISO 8601 UTC.
 */

// ───────────── Primitives ─────────────

export type Gender = "boy" | "girl";
export type QuestionTheme = "style" | "humour" | "ambiance" | "ambition" | "entraide";
export type QuestionAudience = "all" | "boys" | "girls";
export type PromoScope = "promo" | "filiere" | "etablissement";
export type Role = "player" | "ambassador";

export type ErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "validation"
  | "adult_required" // case « 18 ans ou plus » non cochée
  | "name_not_allowed" // prénom filtré (mots interdits)
  | "already_member"
  | "promo_not_open" // sous le seuil d'ouverture
  | "pause_active" // session suivante pas encore débloquée
  | "shuffle_used" // « Mélanger » déjà utilisé sur cette question
  | "photo_rejected" // modération photo
  | "rate_limited"
  | "conflict"
  | "internal";

/** Toute réponse d'erreur : statut HTTP adapté + ce corps. */
export interface ApiErrorBody {
  error: { code: ErrorCode; message: string };
}

// ───────────── Promo, profil, invitation ─────────────

export interface PromoPublic {
  id: string;
  /** Ex. « Université FHB · Droit · L3 · 2026-2027 » */
  label: string;
  etablissement: string;
  filiere: string;
  niveau: string;
  annee: string;
  memberCount: number;
  openThreshold: number; // 20 par défaut
  isOpen: boolean;
  /** Inscrits manquants avant ouverture (0 si ouverte). */
  missing: number;
  /** Niveau d'ouverture effectif (élargi après 7 jours sous le seuil, sur décision admin/ambassadeur). */
  scope: PromoScope;
  /** Vrai si la promo est restée > 7 jours sous le seuil : proposer d'élargir. */
  suggestWiden: boolean;
  /** Prénom de l'ambassadeur (« Fondateur de promo »), s'il existe. */
  ambassadorName: string | null;
}

export interface Me {
  id: string;
  displayName: string;
  gender: Gender;
  photoUrl: string | null;
  classNickname: string | null;
  /** Vrai tant que le compte n'est pas lié à Google. */
  isAnonymous: boolean;
  notificationsEnabled: boolean;
  appInstalled: boolean;
  hiddenFromPolls: boolean;
  role: Role;
  isAdmin: boolean;
  promo: PromoPublic | null;
  /** Flammes reçues et déjà livrées mais pas encore vues. */
  flamesUnread: number;
  /** Flammes reçues au total (livrées). */
  flamesTotal: number;
  /** Ajout back (optionnel) : `removed` = retiré (signalements, en attente de l'ambassadeur) ; absent = actif. */
  membershipStatus?: "active" | "removed";
}

export interface InviteInfo {
  /** Code du lien personnel. */
  code: string;
  /** URL complète à partager : `${SITE_URL}/j/${code}`. */
  url: string;
  /** Nombre d'inscrits venus par ce lien. */
  joinedCount: number;
  promo: PromoPublic;
}

// ───────────── Sondage ─────────────

export interface QuestionPublic {
  id: string;
  text: string;
  theme: QuestionTheme;
}

export interface Candidate {
  userId: string;
  /** Prénom + initiale, ex. « Awa K. ». */
  displayName: string;
  photoUrl: string | null;
  classNickname: string | null;
}

export type SessionState =
  /** Promo sous le seuil : écran compteur « 17/20 pour ouvrir ». */
  | { status: "locked"; promo: PromoPublic }
  /** Fin de session : compte à rebours avant la suivante. */
  | { status: "pause"; resumeAt: string; invite: InviteInfo }
  /** Question en cours. `index` est 1-based, `total` = 12 par défaut. */
  | {
      status: "active";
      sessionId: string;
      index: number;
      total: number;
      question: QuestionPublic;
      candidates: Candidate[]; // 4 prénoms
      shuffleAvailable: boolean; // « Mélanger » : une fois par question
    }
  /** Pas assez de membres actifs pour tirer 4 prénoms. */
  | { status: "no_candidates"; promo: PromoPublic };

export type AnswerRequest =
  | { sessionId: string; questionId: string; action: "vote"; candidateId: string }
  | { sessionId: string; questionId: string; action: "skip" }
  | { sessionId: string; questionId: string; action: "shuffle" };

export type Relation = "know" | "unknown";

// ───────────── Flammes, classement ─────────────

export interface Flame {
  id: string;
  question: QuestionPublic;
  /**
   * Indice sur le votant, jamais son nom. Ex. « Une fille de L3 Droit ».
   * Si la promo compte < 10 inscrits du genre concerné : « Quelqu'un de ta promo ».
   * `null` si `hintLocked` (option « indice réservé aux joueurs avec notifications »).
   */
  hint: string | null;
  hintLocked: boolean;
  receivedAt: string;
  shared: boolean;
  /** Ajout front (optionnel) : flamme déjà vue. Absent = le front suppose que les `unreadCount` plus récentes sont non lues. */
  seen?: boolean;
  /** URL de l'image de partage 1080×1920 (PNG), cookies de session requis. */
  cardUrl: string;
}

export interface FlamesResponse {
  items: Flame[];
  unreadCount: number;
}

export interface LeaderboardEntry {
  rank: 1 | 2 | 3;
  userId: string;
  displayName: string;
  photoUrl: string | null;
  flames: number;
}

export interface LeaderboardResponse {
  /** Lundi 00:00 de la semaine en cours. */
  weekStart: string;
  /** Prochaine remise à zéro (lundi suivant). */
  resetsAt: string;
  questions: Array<{ question: QuestionPublic; top3: LeaderboardEntry[] }>;
}

// ───────────── Signalements, blocages ─────────────

export type ReportKind =
  | "fake_profile"
  | "not_in_promo" // « Cette personne n'est pas de ma promo »
  | "claim_name" // la vraie personne réclame son nom
  | "inappropriate_photo";

// ───────────── Suivi des étapes (entonnoir) ─────────────

export type FunnelEvent =
  | "invite_click" // enregistré côté serveur à la lecture du lien
  | "join"
  | "first_vote"
  | "install_prompt_shown"
  | "install_accepted"
  | "notif_prompt_shown"
  | "notif_accepted"
  | "share_clicked"
  | "share_completed"
  | "account_secured"
  | "return_d7"; // calculé côté serveur

// ───────────── Notifications push ─────────────

/** Charge utile JSON envoyée en Web Push et lue par public/sw.js. Toujours signée « Flamme ». */
export interface PushPayload {
  title: string; // « Flamme »
  body: string;
  /** Chemin relatif à ouvrir au clic, ex. « /flammes ». */
  url: string;
  tag: string;
}

// ───────────── Cartes de partage (image 1080×1920) ─────────────

/** Le FRONT fournit les composants JSX (src/lib/share-card/*), le BACK les rend via next/og. */
export interface FlameCardProps {
  question: string;
  promoLabel: string;
  flameCount: number;
  /** Lien court affiché sur la carte, ex. « flamme.app/j/ab12 ». */
  inviteLink: string;
  theme: "dark" | "light";
}

export interface PromoCounterCardProps {
  promoLabel: string;
  memberCount: number;
  openThreshold: number;
  inviteLink: string;
  theme: "dark" | "light";
}

// ───────────── Administration ─────────────

export interface AdminQuestion {
  id: string;
  text: string;
  theme: QuestionTheme;
  audience: QuestionAudience;
  active: boolean;
  createdAt: string;
}

export interface AdminPromoRow {
  id: string;
  label: string;
  memberCount: number;
  openThreshold: number;
  isOpen: boolean;
  scope: PromoScope;
  ambassadorName: string | null;
  createdAt: string;
}

export interface AdminReport {
  id: string;
  kind: ReportKind;
  status: "open" | "dismissed" | "actioned";
  promoId: string;
  targetUserId: string | null;
  targetDisplayName: string | null;
  targetPhotoUrl: string | null;
  reportCount: number; // nombre de signalements cumulés sur la cible
  createdAt: string;
}

export interface AdminSettings {
  openThreshold: number; // 20
  questionsPerSession: number; // 12
  pauseMinutes: number; // 60
  minHintGroupSize: number; // 10
  reportsBeforeRemoval: number; // 3
  newAccountVoteDelayHours: number; // 48
  hintRequiresNotifications: boolean; // option à tester
  flameDeliveryDelayHoursMin: number; // livraison par lots, plusieurs heures après le vote
  flameDeliveryDelayHoursMax: number;
  // Ajouts du back (optionnels, additifs) : voir Changelog de docs/CONTRACT.md
  /** Grille de livraison par lots, en minutes (les flammes tombent sur des créneaux communs). */
  flameBatchMinutes?: number; // 60
  /** Équité : nombre minimal d'apparitions dans les tirages, par semaine et par membre actif. */
  minDrawsPerWeek?: number; // 8
  /** Jours sous le seuil avant de proposer d'élargir la promo. */
  widenAfterDays?: number; // 7
  /** Flamme de bienvenue de l'équipe Flamme à l'inscription. */
  welcomeFlameEnabled?: boolean; // true
  /** Notification « Tu as reçu une nouvelle flamme ». */
  pushFlameEnabled?: boolean; // true
  /** Heures calmes des notifications (heure UTC = Abidjan, entier 0-23) : aucun envoi entre début (inclus) et fin (exclue). Début = fin : pas d'heures calmes. */
  pushQuietStartHour?: number; // 22
  pushQuietEndHour?: number; // 7
}

export interface Kpis {
  windowDays: number;
  promosOpen: { value: number; target: 10; stopBelow: 3 };
  sharersRate: { value: number; target: 0.2; stopBelow: 0.05 };
  newViaSharedLinkRate: { value: number; target: 0.5; stopBelow: 0.2 };
  d7Retention: { value: number; target: 0.3; stopBelow: 0.1 };
  viralCoefficient: { value: number; target: 0.5; stopBelow: 0.1 };
  medianSecondsClickToFirstVote: { value: number; target: 60; stopAbove: 180 };
  funnel: Record<FunnelEvent, number>;
  /** Ajout back (optionnel) : tailles d'échantillon (playersInWindow, playersTotal, joinsInWindow, d7Cohort, clickToFirstVote). */
  sampleSizes?: Record<string, number>;
}

// ───────────── Ajouts du front (additifs, cf. Changelog de docs/CONTRACT.md) ─────────────

/** Corps de `POST /api/admin/promos` (création d'une promo par un admin). */
export interface AdminPromoCreate {
  etablissement: string;
  filiere: string;
  niveau: string;
  annee: string;
  /** 20 par défaut si absent. */
  openThreshold?: number;
}

/** Ligne de `GET /api/admin/promos/{id}/members`. */
export interface AdminMember {
  userId: string;
  displayName: string;
  photoUrl: string | null;
  role: Role;
  joinedAt: string;
  /** Ajout back (optionnel) : `removed` = retiré (automatiquement ou par un modérateur). */
  status?: "active" | "removed";
}

/** Ajout back : actions de `POST /api/admin/reports/{id}/resolve` (`remove_photo` masque la photo). */
export type ReportResolveAction = "dismiss" | "remove_member" | "restore_member" | "remove_photo";

/**
 * Ajout back : photo de profil à vérifier — `GET /api/admin/photos?status=unchecked` (défaut ; `approved` pour revoir).
 * Admin : toutes les promos ; ambassadeur : sa promo. Interim sans modération automatique (docs/BACKEND.md).
 */
export interface AdminPhoto {
  userId: string;
  displayName: string;
  /** `/api/photos/{userId}?v=…` (cookies de session requis, l'admin et l'ambassadeur de la promo y ont accès). */
  photoUrl: string;
  promoId: string;
  /** Libellé de la promo (aide l'admin à situer la personne). */
  promoLabel?: string;
  /** Date d'envoi de la photo. */
  createdAt: string;
}

/** Ajout back : `POST /api/admin/photos/{userId}/review` `{ action }` → `204`. `approve` : statut `approved` ; `reject` : photo retirée (supprimée du stockage) et statut `rejected`. */
export type PhotoReviewAction = "approve" | "reject";

/** Mot interdit (filtre des prénoms) : `GET/POST /api/admin/forbidden-names`. */
export interface AdminForbiddenName {
  id: string;
  word: string;
}
