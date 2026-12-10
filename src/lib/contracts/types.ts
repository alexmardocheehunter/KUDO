/**
 * Contrat d'interface KUDO (v2) — types partagés front ↔ back.
 * Source de vérité : docs/CONTRACT.md (lire d'abord).
 * Règle : le lot « KUDO » a levé le « ajouts seulement » du v1 ; chaque suppression est consignée dans le Changelog de docs/CONTRACT.md.
 * Les dates sont des chaînes ISO 8601 UTC.
 */

// ───────────── Primitives ─────────────

export type QuestionTheme = "style" | "humour" | "ambiance" | "ambition" | "entraide";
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
  /** Toujours `null` tant que les photos sont désactivées (PHOTOS_ENABLED absent). */
  photoUrl: string | null;
  /** Colonne conservée, plus demandée à l'écran : `null` pour les nouveaux comptes. */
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
  /**
   * Absent = actif. `quarantined` = mis de côté 24 h (signalements) : plus tiré dans les sondages, mais lit ses Kudos et son profil.
   * `removed` = retiré par un administrateur.
   */
  membershipStatus?: "active" | "quarantined" | "removed";
  /** Fin de la quarantaine (ISO), présent seulement si `membershipStatus === "quarantined"`. */
  quarantinedUntil?: string;
}

export interface InviteInfo {
  /** Code du lien personnel. */
  code: string;
  /** URL complète à partager : `${SITE_URL}/j/${code}`. */
  url: string;
  /** Nombre d'inscrits venus par ce lien. */
  joinedCount: number;
  /** Mesure du lien personnel, sans identité des personnes invitées. */
  visitCount?: number;
  signupCount?: number;
  eligibleCount?: number;
  activatedCount?: number;
  promo: PromoPublic | null;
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
  /** Toujours `null` tant que les photos sont désactivées. */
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

// ───────────── Kudos reçus ─────────────

/** Un Kudo reçu. Aucun identifiant ni indice sur la personne qui l'a donné (anonymat réel). */
export interface Flame {
  id: string;
  question: QuestionPublic;
  /** Heure de livraison du lot (jamais l'heure du vote). */
  receivedAt: string;
  /** `welcome` = Kudo de bienvenue de l'équipe (présenté comme tel, pas un vote) ; absent = Kudo d'un camarade. */
  kind?: "vote" | "welcome";
  shared: boolean;
  /** Kudo déjà vu. Absent = le front suppose que les `unreadCount` plus récents sont non lus. */
  seen?: boolean;
  /** URL de l'image de partage 1080×1920 (PNG, modèle graphique sans photo), cookies de session requis. */
  cardUrl: string;
}

export interface FlamesResponse {
  items: Flame[];
  unreadCount: number;
}

// ───────────── Signalements, blocages ─────────────

export type ReportKind =
  | "fake_profile"
  | "not_in_promo" // « Cette personne n'est pas de ma promo »
  | "claim_name" // la vraie personne réclame son nom
  | "inappropriate_photo";

// ───────────── Suivi des étapes (entonnoir) ─────────────

export type FunnelEvent =
  | "invite_click" // ancien nom (lecture seule) : remplacé par `referral_visit`
  | "join"
  | "first_vote"
  | "install_prompt_shown"
  | "install_accepted"
  | "notif_prompt_shown"
  | "notif_accepted"
  | "share_clicked" // ancien nom (lecture seule) : remplacé par `share_intent`
  | "share_completed"
  | "account_secured"
  | "return_d7" // ancien nom (lecture seule) : voir `Kpis.retention`
  // ── v2 (attribution et croissance) ──
  | "share_intent" // clic de partage dans l'app : une intention, JAMAIS une preuve de diffusion
  | "referral_visit" // visite via un lien (serveur), avec `link_kind`
  | "signup_attributed" // inscription attribuée à un lien (serveur, dans l'inscription)
  | "session_completed" // 1re session terminée (serveur)
  | "referral_qualified" // nouvel utilisateur activé : inscription attribuée + 1re session terminée (serveur)
  | "landing_view" | "promo_join_intent" | "promo_create_intent" | "promo_search" | "public_qr_open"
  | "personal_qr_open" | "promo_request_started" | "promo_request_submitted" | "promo_request_accepted"
  | "promo_request_rejected" | "promo_opened";

/** Événements que le CLIENT peut déclarer par `POST /api/events` (les autres sont écrits par le serveur seul). */
export type ClientFunnelEvent =
  | "install_prompt_shown"
  | "install_accepted"
  | "notif_prompt_shown"
  | "notif_accepted"
  | "share_intent"
  | "share_clicked" // ancien nom, enregistré comme `share_intent`
  | "share_completed"
  | "account_secured";

/** Type de lien d'invitation : `personal` (lien d'un joueur) ou `community` (lien de la communauté : ambassadeur, admin). */
export type LinkKind = "personal" | "community";

// ───────────── Notifications push ─────────────

/** Charge utile JSON envoyée en Web Push et lue par public/sw.js. Toujours signée « Kudo », texte générique. */
export interface PushPayload {
  title: string; // « Kudo »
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
  /** Lien court affiché sur la carte, ex. « kudo.app/j/ab12 ». */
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
  /** Toujours `null` tant que les photos sont désactivées. */
  targetPhotoUrl: string | null;
  /** État actuel de la cible. */
  targetStatus?: "active" | "quarantined" | "removed";
  reportCount: number; // nombre de signalements cumulés sur la cible
  /** Signaleurs distincts dont le compte a au moins 48 h (seuls ceux-là comptent pour la quarantaine). Admin seulement. */
  eligibleReporters?: number;
  /** Fin de la quarantaine de la cible (ISO), si elle est en quarantaine. */
  quarantinedUntil?: string | null;
  createdAt: string;
}

export interface AdminSettings {
  openThreshold: number; // 20
  questionsPerSession: number; // 12
  pauseMinutes: number; // 60
  /** Signaleurs distincts éligibles qui déclenchent la quarantaine (3). */
  reportsBeforeRemoval: number;
  flameDeliveryDelayHoursMin: number; // livraison par lots, plusieurs heures après le vote
  flameDeliveryDelayHoursMax: number;
  /** Grille de livraison par lots, en minutes (les Kudos tombent sur des créneaux communs). */
  flameBatchMinutes?: number; // 60
  /** Équité : nombre minimal d'apparitions dans les tirages, par semaine et par membre actif. */
  minDrawsPerWeek?: number; // 8
  /** Jours sous le seuil avant de proposer d'élargir la communauté. */
  widenAfterDays?: number; // 7
  /** Kudo de bienvenue de l'équipe à l'inscription. */
  welcomeFlameEnabled?: boolean; // true
  /** Notification « Nouveau Kudo ». */
  pushFlameEnabled?: boolean; // true
  /** Heures calmes des notifications (heure UTC = Abidjan, entier 0-23) : aucun envoi entre début (inclus) et fin (exclue). Début = fin : pas d'heures calmes. */
  pushQuietStartHour?: number; // 22
  pushQuietEndHour?: number; // 7
}

/** Ventilation par type de lien (personnel / communauté). */
export interface GrowthBreakdown {
  /** Visites via un lien (`referral_visit`, une par visiteur et par lien). */
  visits: number;
  /** Inscriptions attribuées (`signup_attributed`). */
  signupsAttributed: number;
  /** Nouveaux utilisateurs activés (`referral_qualified`). */
  activated: number;
}

/** KPI de croissance : `activatedReferrals / activeUsers` (utilisateurs actifs = ≥ 1 action significative sur la période). */
export interface KpiGrowth {
  /** KPI principal : `activatedReferrals / activeUsers` (0 si aucun utilisateur actif). */
  activationRate: number;
  /** Nouveaux utilisateurs activés dans la fenêtre (inscription attribuée ET 1re session terminée). */
  activatedReferrals: number;
  /** Utilisateurs distincts avec au moins une action significative dans la fenêtre. */
  activeUsers: number;
  /** Clics de partage dans l'app (des intentions, jamais une preuve de diffusion). */
  shareIntents: number;
  personal: GrowthBreakdown;
  community: GrowthBreakdown;
}

/** Rétention (jours civils en Africa/Abidjan ; action significative = vote, session terminée ou Kudo consulté). */
export interface RetentionRate {
  /** Inscrits de la fenêtre dont la période mesurée est entièrement écoulée. */
  cohort: number;
  /** Parmi eux, ceux qui ont agi pendant la période mesurée. */
  retained: number;
  /** `retained / cohort` (0 si la cohorte est vide). */
  rate: number;
}

export interface KpiRetention {
  /** Fuseau des jours civils (toujours « Africa/Abidjan »). */
  timezone: string;
  /** D7 strict : au moins une action exactement le 7e jour civil après l'inscription. */
  d7Strict: RetentionRate;
  /** D7–D13 : au moins une action entre le 7e et le 13e jour civil inclus. */
  d7to13: RetentionRate;
}

export interface KpiAcquisition {
  landingVisits: number;
  requestsPending: number;
  requestsAccepted: number;
  requestsRejected: number;
  promosOpen: number;
  promosWaiting: number;
  usersActivated: number;
  cardShares: number;
  personalSignups: number;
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
  /** Tailles d'échantillon (playersInWindow, playersTotal, joinsInWindow, d7Cohort, clickToFirstVote). */
  sampleSizes?: Record<string, number>;
  /** v2 : KPI principal de croissance et ventilation par type de lien. */
  growth?: KpiGrowth;
  /** v2 : rétention D7 strict et D7–D13. */
  retention?: KpiRetention;
  acquisition?: KpiAcquisition;
}

/** Entrée du journal admin (append-only) : `GET /api/admin/audit`. Admin seulement. */
export interface AdminAuditEntry {
  /** Curseur de pagination (décroissant) : passer le dernier `id` reçu dans `?before=`. */
  id: number;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  targetUserId: string | null;
  promoId: string | null;
  reportId: string | null;
  /** Détails non sensibles de l'action (jamais d'identité de votant). */
  details: Record<string, unknown>;
  createdAt: string;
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
  /** `quarantined` = en quarantaine (signalements), `removed` = retiré par un administrateur. */
  status?: "active" | "quarantined" | "removed";
}

/** Actions de `POST /api/admin/reports/{id}/resolve` (admin seulement) : classer, lever la quarantaine, retirer le membre. */
export type ReportResolveAction = "dismiss" | "restore_member" | "remove_member";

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
