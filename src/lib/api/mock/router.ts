import type {
  AdminAuditEntry,
  AdminForbiddenName,
  AdminMember,
  AdminPromoCreate,
  AdminPromoRow,
  AdminQuestion,
  AdminReport,
  AdminSettings,
  AnswerRequest,
  Candidate,
  Flame,
  FlamesResponse,
  InviteInfo,
  Me,
  PromoPublic,
  QuestionPublic,
  Relation,
  ReportResolveAction,
  Role,
  SessionState,
} from "@/lib/contracts/types";
import { ApiError, siteUrl, type HttpMethod } from "../client";
import * as D from "./data";

/**
 * Routeur simulé : imite l'API HTTP de docs/CONTRACT.md (contrat v2 : mêmes chemins, mêmes erreurs, mêmes formes).
 * L'état est conservé dans localStorage (navigateur) pour survivre aux rechargements ; côté serveur il est
 * recréé à neuf (utile seulement pour les métadonnées / images OpenGraph).
 *
 * Aides de démonstration (jamais présentes en production) :
 *  - `?fl_role=player|ambassador|admin` : rôle simulé ;
 *  - `?fl_state=quarantined|removed|active` : état d'appartenance simulé (vérification de 24 h, retrait).
 */

const KEY = "fl_mock_db_v2";
const MY_INVITE_CODE = "k9x2";

interface MockMe {
  id: string;
  displayName: string;
  isAnonymous: boolean;
  notificationsEnabled: boolean;
  appInstalled: boolean;
  hiddenFromPolls: boolean;
  promoCode: string;
  /** Photo de profil simulée (data URL du JPEG recadré envoyé par l'écran). */
  photoUrl?: string;
  /** État de vérification de la photo par l'équipe (simulé). */
  photoStatus?: "unchecked" | "approved";
  /** Fin de la vérification de 24 h (ms), posée à la première lecture en état simulé « quarantined ». */
  quarantinedUntil?: number;
}

interface Db {
  v: 2;
  me: MockMe | null;
  joinedAt: number;
  openedPromos: string[];
  session: {
    counter: number;
    index: number;
    pauseUntil: number | null;
    shuffleNonce: number;
    shuffled: number[];
  };
  relations: Record<string, Relation>;
  blocked: string[];
  flames: Array<{ id: string; qId: string; receivedAt: number; seen: boolean; shared: boolean }>;
  arrivals: number;
  invitedCount: number;
  /** Cibles déjà signalées par le joueur (au plus 3 nouvelles cibles par 24 h côté serveur ; ici sur toute la démo). */
  reportedTargets: string[];
  admin: {
    questions: AdminQuestion[];
    promos: AdminPromoRow[];
    reports: AdminReport[];
    audit: AdminAuditEntry[];
    settings: AdminSettings;
    forbidden: AdminForbiddenName[];
    ambassadors: Record<string, string>;
  };
}

function freshDb(): Db {
  return {
    v: 2,
    me: null,
    joinedAt: 0,
    openedPromos: [],
    session: { counter: 0, index: 1, pauseUntil: null, shuffleNonce: 0, shuffled: [] },
    relations: {},
    blocked: [],
    flames: [],
    arrivals: 0,
    invitedCount: 0,
    reportedTargets: [],
    admin: {
      questions: D.seedAdminQuestions(),
      promos: D.ADMIN_PROMOS.map((p) => ({ ...p })),
      reports: D.seedAdminReports(),
      audit: D.seedAudit(),
      settings: { ...D.DEFAULT_SETTINGS },
      forbidden: D.SEED_FORBIDDEN.map((f) => ({ ...f })),
      ambassadors: {},
    },
  };
}

let serverDb: Db | null = null;

function load(): Db {
  if (typeof window === "undefined") return (serverDb ??= freshDb());
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const db = JSON.parse(raw) as Db;
      if (db.v === 2) return db;
    }
  } catch {
    /* état corrompu : on repart de zéro */
  }
  return freshDb();
}

function save(db: Db) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* quota : tant pis, la démo continue en mémoire */
  }
}

// ───────── Utilitaires ─────────

const iso = (ms: number) => new Date(ms).toISOString();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function roleOverride(): Role | "admin" | null {
  if (typeof window === "undefined") return null;
  try {
    const q = new URLSearchParams(location.search).get("fl_role");
    if (q) sessionStorage.setItem("fl_role", q);
    const v = sessionStorage.getItem("fl_role");
    return v === "ambassador" || v === "player" || v === "admin" ? v : null;
  } catch {
    return null;
  }
}

function memberOverride(): "active" | "quarantined" | "removed" | null {
  if (typeof window === "undefined") return null;
  try {
    const q = new URLSearchParams(location.search).get("fl_state");
    if (q) sessionStorage.setItem("fl_state", q);
    const v = sessionStorage.getItem("fl_state");
    return v === "active" || v === "quarantined" || v === "removed" ? v : null;
  } catch {
    return null;
  }
}

function seedByCode(code: string): D.MockPromoSeed | null {
  const real = D.CODE_ALIASES[code] ?? code;
  return D.PROMOS.find((p) => p.code === real) ?? null;
}

function buildPromo(db: Db, seed: D.MockPromoSeed): PromoPublic {
  const joined = !!db.me && db.me.promoCode === seed.code;
  let count = seed.baseCount;
  if (joined) {
    count += 1 + db.invitedCount;
    if (seed.autoFill) count += Math.min(2, Math.floor((Date.now() - db.joinedAt) / 6000));
  }
  const open = count >= seed.openThreshold || db.openedPromos.includes(seed.id);
  if (open && joined && !db.openedPromos.includes(seed.id)) {
    db.openedPromos.push(seed.id);
    save(db);
  }
  return {
    id: seed.id,
    label: D.promoLabel(seed),
    etablissement: seed.etablissement,
    filiere: seed.filiere,
    niveau: seed.niveau,
    annee: seed.annee,
    memberCount: count,
    openThreshold: seed.openThreshold,
    isOpen: open,
    missing: open ? 0 : Math.max(0, seed.openThreshold - count),
    scope: "promo",
    // Démo : l'ambassadeur simulé voit toujours la proposition d'élargir (le back la déclenche après 7 jours sous le seuil).
    suggestWiden: roleOverride() === "ambassador",
    ambassadorName: seed.ambassadorName,
  };
}

function myPromo(db: Db): PromoPublic | null {
  if (!db.me) return null;
  const seed = seedByCode(db.me.promoCode);
  return seed ? buildPromo(db, seed) : null;
}

function requireMe(db: Db): MockMe {
  if (!db.me) throw new ApiError(401, "unauthenticated", "Pas de session.");
  return db.me;
}

function composeMe(db: Db): Me {
  const m = requireMe(db);
  const ro = roleOverride();
  const state = memberOverride() ?? "active";
  if (state === "quarantined" && !m.quarantinedUntil) {
    m.quarantinedUntil = Date.now() + 22 * 3_600_000;
    save(db);
  }
  return {
    id: m.id,
    displayName: m.displayName,
    photoUrl: m.photoUrl ?? null,
    classNickname: null,
    isAnonymous: m.isAnonymous,
    notificationsEnabled: m.notificationsEnabled,
    appInstalled: m.appInstalled,
    hiddenFromPolls: m.hiddenFromPolls,
    role: ro === "ambassador" ? "ambassador" : "player",
    isAdmin: ro === "player" || ro === "ambassador" ? false : true,
    promo: myPromo(db),
    flamesUnread: db.flames.filter((f) => !f.seen).length,
    flamesTotal: db.flames.length,
    ...(state === "quarantined" ? { membershipStatus: "quarantined" as const, quarantinedUntil: iso(m.quarantinedUntil ?? Date.now()) } : {}),
    ...(state === "removed" ? { membershipStatus: "removed" as const } : {}),
  };
}

/** Un membre en vérification ou retiré n'a plus accès aux interactions de jeu (contrat : `forbidden`). */
function requireActive(db: Db) {
  requireMe(db);
  const st = memberOverride();
  if (st === "quarantined" || st === "removed") {
    throw new ApiError(403, "forbidden", st === "quarantined" ? "Profil en vérification." : "Accès retiré.");
  }
}

function questionPublic(db: Db, qId: string): QuestionPublic {
  const q = db.admin.questions.find((x) => x.id === qId) ?? D.QUESTIONS.find((x) => x.id === qId) ?? D.QUESTIONS[0];
  return { id: q.id, text: q.text, theme: q.theme };
}

function inviteInfo(db: Db): InviteInfo {
  const promo = myPromo(db);
  if (!promo) throw new ApiError(404, "not_found", "Pas de promo.");
  return {
    code: MY_INVITE_CODE,
    url: `${siteUrl()}/j/${MY_INVITE_CODE}`,
    joinedCount: db.invitedCount,
    promo,
  };
}

function prettyLink(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

function flameToApi(db: Db, f: Db["flames"][number], invite: InviteInfo): Flame {
  const q = questionPublic(db, f.qId);
  const props = new URLSearchParams({
    q: q.text,
    label: invite.promo?.label ?? "Kudo",
    link: prettyLink(invite.url),
  });
  return {
    id: f.id,
    question: q,
    receivedAt: iso(f.receivedAt),
    shared: f.shared,
    seen: f.seen,
    cardUrl: `/mock/share/flame/${f.id}?${props.toString()}`,
  };
}

// ───────── Sondage ─────────

function activeQuestions(db: Db) {
  const list = db.admin.questions.filter((q) => q.active);
  return list.length ? list : db.admin.questions;
}

function candidatesFor(db: Db, nonce: number): Candidate[] {
  const pool = D.PEOPLE.filter((p) => db.relations[p.id] !== "unknown" && !db.blocked.includes(p.id));
  const rng = mulberry32(hash(`${db.session.counter}-${db.session.index}-${nonce}`));
  const weighted = [...pool].sort((a, b) => {
    const wa = (db.relations[a.id] === "know" ? 0.35 : 0) + rng();
    const wb = (db.relations[b.id] === "know" ? 0.35 : 0) + rng();
    return wb - wa;
  });
  return weighted.slice(0, 4).map((p) => ({
    userId: p.id,
    displayName: `${p.first} ${p.initial}.`,
    photoUrl: null,
    classNickname: null,
  }));
}

function sessionState(db: Db): SessionState {
  const promo = myPromo(db);
  if (!promo) throw new ApiError(401, "unauthenticated", "Pas de promo.");
  if (!promo.isOpen) return { status: "locked", promo };

  const s = db.session;
  if (s.pauseUntil) {
    // La pause ne se raccourcit que par l'écoulement du temps : inviter ou partager n'y change rien.
    if (Date.now() >= s.pauseUntil) {
      s.pauseUntil = null;
      s.counter += 1;
      s.index = 1;
      s.shuffled = [];
      s.shuffleNonce = 0;
      save(db);
    } else {
      return { status: "pause", resumeAt: iso(s.pauseUntil), invite: inviteInfo(db) };
    }
  }

  const list = activeQuestions(db);
  const q = list[(s.counter * db.admin.settings.questionsPerSession + s.index - 1) % list.length];
  const candidates = candidatesFor(db, s.shuffleNonce);
  if (candidates.length < 4) return { status: "no_candidates", promo };
  return {
    status: "active",
    sessionId: `s${s.counter}`,
    index: s.index,
    total: db.admin.settings.questionsPerSession,
    question: { id: q.id, text: q.text, theme: q.theme },
    candidates,
    shuffleAvailable: !s.shuffled.includes(s.index),
  };
}

function answer(db: Db, body: AnswerRequest): SessionState {
  const cur = sessionState(db);
  if (cur.status === "locked") throw new ApiError(403, "promo_not_open", "Promo pas ouverte.");
  if (cur.status === "pause") throw new ApiError(409, "pause_active", "Pause en cours.");
  if (cur.status !== "active") throw new ApiError(409, "conflict", "Pas de question.");
  if (body.sessionId !== cur.sessionId || body.questionId !== cur.question.id) {
    throw new ApiError(409, "conflict", "Cette question n'est plus d'actualité.");
  }
  const s = db.session;
  if (body.action === "shuffle") {
    if (s.shuffled.includes(s.index)) throw new ApiError(409, "shuffle_used", "Déjà mélangé.");
    s.shuffled.push(s.index);
    s.shuffleNonce += 1;
    save(db);
    return sessionState(db);
  }
  // vote ou passer : on avance
  if (s.index >= db.admin.settings.questionsPerSession) {
    s.pauseUntil = Date.now() + db.admin.settings.pauseMinutes * 60_000;
    // Démo : un Kudo « arrive » à la fin de chaque session.
    const arrival = D.ARRIVING_FLAMES[db.arrivals % D.ARRIVING_FLAMES.length];
    db.arrivals += 1;
    db.flames.push({ id: `fa${db.arrivals}`, qId: arrival.qId, receivedAt: Date.now(), seen: false, shared: false });
  } else {
    s.index += 1;
    s.shuffleNonce = 0;
  }
  save(db);
  return sessionState(db);
}

// ───────── Journal d'administration ─────────

/** Ajoute une entrée au journal (append-only, id croissant), comme le fait la base pour chaque action d'administration. */
function audit(db: Db, action: string, extra: Partial<Pick<AdminAuditEntry, "targetUserId" | "promoId" | "reportId" | "details">> = {}) {
  const id = Math.max(0, ...db.admin.audit.map((e) => e.id)) + 1;
  db.admin.audit.unshift({
    id,
    actorId: db.me?.id ?? null,
    actorEmail: "admin@kudo.example",
    action,
    targetUserId: extra.targetUserId ?? null,
    promoId: extra.promoId ?? null,
    reportId: extra.reportId ?? null,
    details: extra.details ?? {},
    createdAt: iso(Date.now()),
  });
}

/** Les signalements, la modération et le journal sont réservés aux administrateurs (pas aux ambassadeurs). */
function requireAdmin() {
  if (roleOverride() === "ambassador" || roleOverride() === "player") throw new ApiError(403, "forbidden", "Réservé aux administrateurs.");
}

// ───────── Table de routage ─────────

type Handler = (ctx: { db: Db; params: string[]; body: unknown; query: URLSearchParams }) => unknown | Promise<unknown>;

const routes: Array<[HttpMethod, RegExp, Handler]> = [];
const route = (m: HttpMethod, re: RegExp, h: Handler) => routes.push([m, re, h]);

route("GET", /^\/api\/promos\/by-invite\/([^/]+)$/, ({ params }) => {
  const db = load();
  const seed = seedByCode(decodeURIComponent(params[0]));
  if (!seed) throw new ApiError(404, "not_found", "Lien inconnu.");
  return buildPromo(db, seed);
});

route("POST", /^\/api\/join$/, ({ db, body }) => {
  const b = body as { inviteCode: string; displayName: string; isAdult: boolean };
  if (db.me) throw new ApiError(409, "already_member", "Déjà inscrit.");
  if (!b.isAdult) throw new ApiError(403, "adult_required", "18 ans requis.");
  const name = (b.displayName ?? "").trim();
  if (name.length < 2 || name.length > 24) throw new ApiError(422, "validation", "Prénom invalide.");
  if (D.FORBIDDEN_NAME_RE.test(name) || db.admin.forbidden.some((f) => name.toLowerCase().includes(f.word))) {
    throw new ApiError(422, "name_not_allowed", "Prénom refusé.");
  }
  const seed = seedByCode(b.inviteCode);
  if (!seed) throw new ApiError(404, "not_found", "Lien inconnu.");
  db.me = {
    id: "me_1",
    displayName: name,
    isAnonymous: true,
    notificationsEnabled: false,
    appInstalled: false,
    hiddenFromPolls: false,
    promoCode: seed.code,
  };
  db.joinedAt = Date.now();
  db.flames = D.SEED_FLAMES.map((f, i) => ({
    id: `f${i + 1}`,
    qId: f.qId,
    receivedAt: Date.now() - f.hoursAgo * 3_600_000,
    seen: f.seen,
    shared: false,
  }));
  save(db);
  return { me: composeMe(db) };
});

route("GET", /^\/api\/me$/, ({ db }) => composeMe(db));

route("PATCH", /^\/api\/me$/, ({ db, body }) => {
  const m = requireMe(db);
  const b = body as Partial<Pick<MockMe, "displayName" | "hiddenFromPolls" | "appInstalled" | "notificationsEnabled">>;
  if (b.displayName !== undefined) m.displayName = b.displayName.trim() || m.displayName;
  if (b.hiddenFromPolls !== undefined) m.hiddenFromPolls = b.hiddenFromPolls;
  if (b.appInstalled !== undefined) m.appInstalled = b.appInstalled;
  if (b.notificationsEnabled !== undefined) m.notificationsEnabled = b.notificationsEnabled;
  save(db);
  return composeMe(db);
});

/** Photo de profil (simulée) : mêmes contrôles de poids et de type que le serveur, stockée en data URL dans le navigateur. */
route("POST", /^\/api\/me\/photo$/, async ({ db, body }) => {
  const m = requireMe(db);
  const file = body instanceof FormData ? body.get("file") : null;
  if (!(file instanceof Blob)) throw new ApiError(400, "validation", "Champ « file » manquant.");
  if (file.size > 300 * 1024) throw new ApiError(400, "photo_rejected", "Photo trop lourde (300 Ko maximum).");
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new ApiError(400, "photo_rejected", "Format non accepté (JPEG, PNG ou WebP).");
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new ApiError(400, "photo_rejected", "Fichier image invalide."));
    r.readAsDataURL(file);
  });
  m.photoUrl = dataUrl;
  m.photoStatus = "unchecked";
  save(db);
  return { photoUrl: dataUrl };
});
route("DELETE", /^\/api\/me\/photo$/, ({ db }) => {
  const m = requireMe(db);
  delete m.photoUrl;
  delete m.photoStatus;
  save(db);
});

route("DELETE", /^\/api\/me$/, () => {
  if (typeof window !== "undefined") {
    localStorage.removeItem(KEY);
  } else {
    serverDb = freshDb();
  }
});

route("PUT", /^\/api\/me\/push-subscription$/, ({ db }) => {
  requireMe(db).notificationsEnabled = true;
  save(db);
});
route("DELETE", /^\/api\/me\/push-subscription$/, ({ db }) => {
  requireMe(db).notificationsEnabled = false;
  save(db);
});

route("GET", /^\/api\/me\/invite$/, ({ db }) => {
  requireMe(db);
  return inviteInfo(db);
});

route("GET", /^\/api\/promos\/([^/]+)$/, ({ db, params }) => {
  requireMe(db);
  const p = myPromo(db);
  if (!p || p.id !== params[0]) throw new ApiError(403, "forbidden", "Pas ta promo.");
  return p;
});

route("GET", /^\/api\/session$/, ({ db }) => {
  requireActive(db);
  return sessionState(db);
});
route("POST", /^\/api\/session\/answer$/, ({ db, body }) => {
  requireActive(db);
  return answer(db, body as AnswerRequest);
});

route("POST", /^\/api\/people\/([^/]+)\/relation$/, ({ db, params, body }) => {
  requireActive(db);
  db.relations[decodeURIComponent(params[0])] = (body as { relation: Relation }).relation;
  save(db);
});

route("GET", /^\/api\/flames$/, ({ db }): FlamesResponse => {
  requireMe(db);
  const invite = inviteInfo(db);
  const items = [...db.flames].sort((a, b) => b.receivedAt - a.receivedAt).map((f) => flameToApi(db, f, invite));
  return { items, unreadCount: db.flames.filter((f) => !f.seen).length };
});
route("POST", /^\/api\/flames\/([^/]+)\/seen$/, ({ db, params }) => {
  const f = db.flames.find((x) => x.id === params[0]);
  if (f) f.seen = true;
  save(db);
});
route("POST", /^\/api\/flames\/([^/]+)\/shared$/, ({ db, params }) => {
  const f = db.flames.find((x) => x.id === params[0]);
  if (f) f.shared = true;
  save(db);
});

route("POST", /^\/api\/reports$/, ({ db, body }) => {
  requireActive(db);
  const b = body as { kind: AdminReport["kind"]; targetUserId: string };
  // Même cible : idempotent. 4e nouvelle cible : `rate_limited` (3 signalements par 24 h côté serveur).
  if (!db.reportedTargets.includes(b.targetUserId)) {
    if (db.reportedTargets.length >= 3) throw new ApiError(429, "rate_limited", "Trop de signalements.");
    db.reportedTargets.push(b.targetUserId);
  } else {
    return;
  }
  const p = D.PEOPLE.find((x) => x.id === b.targetUserId);
  db.admin.reports.unshift({
    id: `r${Date.now()}`,
    kind: b.kind,
    status: "open",
    promoId: myPromo(db)?.id ?? "",
    targetUserId: b.targetUserId,
    targetDisplayName: p ? `${p.first} ${p.initial}.` : null,
    targetPhotoUrl: null,
    targetStatus: "active",
    reportCount: 1,
    eligibleReporters: 0,
    quarantinedUntil: null,
    createdAt: iso(Date.now()),
  });
  save(db);
});
route("POST", /^\/api\/blocks$/, ({ db, body }) => {
  requireActive(db);
  db.blocked.push((body as { targetUserId: string }).targetUserId);
  save(db);
});
/** Événements que le navigateur peut déclarer ; les autres sont écrits par le serveur seul (`validation`, comme le contrat). */
const CLIENT_EVENTS = new Set([
  "install_prompt_shown",
  "install_accepted",
  "notif_prompt_shown",
  "notif_accepted",
  "share_intent",
  "share_clicked",
  "share_completed",
  "account_secured",
]);
route("POST", /^\/api\/events$/, ({ body }) => {
  const ev = (body as { event: string }).event;
  if (!CLIENT_EVENTS.has(ev)) throw new ApiError(422, "validation", "Événement réservé au serveur.");
  // Un partage est une intention : il ne débloque rien et ne change aucun état de la démo.
});
route("POST", /^\/api\/__mock\/admin-session$/, ({ db }) => {
  // Démo de l'espace d'administration : ouvre une session sans passer par le parcours joueur.
  if (!db.me) {
    db.me = {
      id: "me_admin",
      displayName: "Alex",
      isAnonymous: false,
      notificationsEnabled: false,
      appInstalled: false,
      hiddenFromPolls: true,
      promoCode: "fhb-droit-l3",
    };
    db.joinedAt = Date.now();
    save(db);
  }
});
route("POST", /^\/api\/__mock\/secure$/, ({ db }) => {
  requireMe(db).isAnonymous = false;
  save(db);
});

// ───── Administration ─────

route("GET", /^\/api\/admin\/kpis$/, ({ query }) => D.mockKpis(Number(query.get("days") ?? 28)));

route("GET", /^\/api\/admin\/questions$/, ({ db }) => db.admin.questions);
route("POST", /^\/api\/admin\/questions$/, ({ db, body }) => {
  const b = body as { items?: Array<Omit<AdminQuestion, "id" | "createdAt">> } & Omit<AdminQuestion, "id" | "createdAt">;
  const mk = (x: Omit<AdminQuestion, "id" | "createdAt">, i = 0): AdminQuestion => ({
    ...x,
    id: `q${Date.now()}${i}`,
    createdAt: iso(Date.now()),
  });
  // Comme le serveur : les doublons (texte identique, casse et espaces ignorés) sont ignorés ; une question seule en doublon → conflit.
  const norm = (t: string) => t.trim().replace(/\s+/g, " ").toLowerCase();
  const known = new Set(db.admin.questions.map((q) => norm(q.text)));
  const fresh = (items: Array<Omit<AdminQuestion, "id" | "createdAt">>) =>
    items.filter((x) => (known.has(norm(x.text)) ? false : (known.add(norm(x.text)), true)));
  if (Array.isArray(b.items)) {
    const created = fresh(b.items).map(mk);
    db.admin.questions.unshift(...created);
    audit(db, "question_create", { details: { count: created.length } });
    save(db);
    return created;
  }
  const [only] = fresh([b]);
  if (!only) throw new ApiError(409, "conflict", "Cette question existe déjà.");
  const one = mk(only);
  db.admin.questions.unshift(one);
  audit(db, "question_create", { details: { count: 1 } });
  save(db);
  return one;
});
route("PATCH", /^\/api\/admin\/questions\/([^/]+)$/, ({ db, params, body }) => {
  const q = db.admin.questions.find((x) => x.id === params[0]);
  if (!q) throw new ApiError(404, "not_found", "Question inconnue.");
  Object.assign(q, body);
  audit(db, "question_update", { details: { id: q.id } });
  save(db);
  return q;
});
route("DELETE", /^\/api\/admin\/questions\/([^/]+)$/, ({ db, params }) => {
  db.admin.questions = db.admin.questions.filter((x) => x.id !== params[0]);
  audit(db, "question_delete", { details: { id: params[0] } });
  save(db);
});

route("GET", /^\/api\/admin\/promos$/, ({ db }) =>
  roleOverride() === "ambassador" ? db.admin.promos.filter((p) => p.id === "p_droit_l3") : db.admin.promos,
);
route("POST", /^\/api\/admin\/promos$/, ({ db, body }) => {
  const b = body as AdminPromoCreate;
  const row: AdminPromoRow = {
    id: `p${Date.now()}`,
    label: `${b.etablissement} · ${b.filiere} · ${b.niveau} · ${b.annee}`,
    memberCount: 0,
    openThreshold: b.openThreshold ?? db.admin.settings.openThreshold,
    isOpen: false,
    scope: "promo",
    ambassadorName: null,
    createdAt: iso(Date.now()),
  };
  db.admin.promos.unshift(row);
  audit(db, "promo_create", { promoId: row.id, details: { label: row.label } });
  save(db);
  return row;
});
route("PATCH", /^\/api\/admin\/promos\/([^/]+)$/, ({ db, params, body }) => {
  const p = db.admin.promos.find((x) => x.id === params[0]);
  if (!p) throw new ApiError(404, "not_found", "Promo inconnue.");
  if (roleOverride() === "ambassador" && (body as { openThreshold?: number }).openThreshold !== undefined) {
    throw new ApiError(403, "forbidden", "Le seuil d'ouverture est réservé à l'administrateur.");
  }
  Object.assign(p, body);
  p.isOpen = p.memberCount >= p.openThreshold;
  audit(db, (body as { scope?: string }).scope ? "promo_set_scope" : "promo_update", { promoId: p.id, details: body as Record<string, unknown> });
  save(db);
  return p;
});
route("GET", /^\/api\/admin\/promos\/([^/]+)\/members$/, ({ db, params }): AdminMember[] => {
  const amb = db.admin.ambassadors[params[0]];
  return D.PEOPLE.slice(0, 12).map((p, i) => ({
    userId: p.id,
    displayName: `${p.first} ${p.initial}.`,
    photoUrl: null,
    role: amb === p.id ? "ambassador" : "player",
    joinedAt: iso(Date.now() - (i + 1) * 86_400_000 * 0.8),
    ...(p.id === "u_cedric" ? { status: "quarantined" as const } : p.id === "u_moussa" ? { status: "removed" as const } : {}),
  }));
});
route("POST", /^\/api\/admin\/promos\/([^/]+)\/ambassador$/, ({ db, params, body }) => {
  const userId = (body as { userId: string }).userId;
  db.admin.ambassadors[params[0]] = userId;
  const p = db.admin.promos.find((x) => x.id === params[0]);
  const person = D.PEOPLE.find((x) => x.id === userId);
  if (p && person) p.ambassadorName = person.first;
  audit(db, "ambassador_set", { targetUserId: userId, promoId: params[0] });
  save(db);
});
route("DELETE", /^\/api\/admin\/promos\/([^/]+)\/ambassador$/, ({ db, params }) => {
  const removed = db.admin.ambassadors[params[0]];
  delete db.admin.ambassadors[params[0]];
  const p = db.admin.promos.find((x) => x.id === params[0]);
  if (p) p.ambassadorName = null;
  audit(db, "ambassador_remove", { targetUserId: removed ?? null, promoId: params[0] });
  save(db);
});
route("POST", /^\/api\/admin\/promos\/([^/]+)\/invite-link$/, ({ db, params }) => {
  audit(db, "invite_link_create", { promoId: params[0], details: { kind: "community" } });
  save(db);
  const code = `${params[0].replace(/^p_?/, "").slice(0, 8) || "promo"}-${(hash(params[0]) % 9000) + 1000}`;
  return { code, url: `${siteUrl()}/j/${code}` };
});

route("GET", /^\/api\/admin\/reports$/, ({ db, query }) => {
  requireAdmin();
  const status = query.get("status") ?? "open";
  return db.admin.reports.filter((r) => r.status === status);
});
route("POST", /^\/api\/admin\/reports\/([^/]+)\/resolve$/, ({ db, params, body }) => {
  requireAdmin();
  const r = db.admin.reports.find((x) => x.id === params[0]);
  if (!r) throw new ApiError(404, "not_found", "Signalement inconnu.");
  const action = (body as { action: ReportResolveAction }).action;
  r.status = action === "dismiss" ? "dismissed" : "actioned";
  // La décision agit sur la cible (tous ses dossiers) : lever la vérification, ou retirer le membre (sanction).
  if (action === "restore_member" || action === "remove_member") {
    for (const x of db.admin.reports) {
      if (x.targetUserId !== r.targetUserId) continue;
      x.targetStatus = action === "restore_member" ? "active" : "removed";
      x.quarantinedUntil = null;
    }
  }
  audit(db, `report_${action}`, { targetUserId: r.targetUserId, promoId: r.promoId, reportId: r.id, details: { reportKind: r.kind } });
  save(db);
});

route("GET", /^\/api\/admin\/audit$/, ({ db, query }) => {
  requireAdmin();
  const limit = Math.min(200, Math.max(1, Number(query.get("limit") ?? 50) || 50));
  const beforeRaw = query.get("before");
  const before = beforeRaw === null ? Infinity : Number(beforeRaw);
  return [...db.admin.audit].sort((a, b) => b.id - a.id).filter((e) => e.id < before).slice(0, limit);
});

route("GET", /^\/api\/admin\/settings$/, ({ db }) => {
  db.admin.settings = { ...D.DEFAULT_SETTINGS, ...db.admin.settings };
  return db.admin.settings;
});
/** Mêmes bornes que `settingsPatchSchema` côté serveur (src/lib/server/schemas.ts) : le mode simulé refuse comme le vrai serveur. */
const SETTINGS_BOUNDS: Record<string, [number, number]> = {
  openThreshold: [2, 10000],
  questionsPerSession: [1, 50],
  pauseMinutes: [0, 10080],
  reportsBeforeRemoval: [1, 50],
  flameDeliveryDelayHoursMin: [1, 72],
  flameDeliveryDelayHoursMax: [1, 72],
  flameBatchMinutes: [15, 1440],
  minDrawsPerWeek: [0, 500],
  widenAfterDays: [1, 365],
  pushQuietStartHour: [0, 23],
  pushQuietEndHour: [0, 23],
};
function checkSettingsPatch(next: Record<string, unknown>, patch: Record<string, unknown>) {
  for (const [k, v] of Object.entries(patch)) {
    const b = SETTINGS_BOUNDS[k];
    if (b && (typeof v !== "number" || !Number.isFinite(v) || v < b[0] || v > b[1])) throw new ApiError(400, "validation", "Valeur hors des limites autorisées.");
  }
  if (Number(next.flameDeliveryDelayHoursMax) < Number(next.flameDeliveryDelayHoursMin)) throw new ApiError(400, "validation", "Le délai maximal doit être supérieur ou égal au délai minimal.");
}
route("PATCH", /^\/api\/admin\/settings$/, ({ db, body }) => {
  const next = { ...D.DEFAULT_SETTINGS, ...db.admin.settings, ...(body as Partial<AdminSettings>) };
  checkSettingsPatch(next as unknown as Record<string, unknown>, body as Record<string, unknown>);
  db.admin.settings = next;
  audit(db, "settings_update", { details: { patch: body as Record<string, unknown> } });
  save(db);
  return db.admin.settings;
});

route("GET", /^\/api\/admin\/photos$/, ({ db, query }) => {
  requireAdmin();
  const status = query.get("status") === "approved" ? "approved" : "unchecked";
  const m = db.me;
  if (!m?.photoUrl || (m.photoStatus ?? "unchecked") !== status) return [];
  return [{ userId: m.id, displayName: m.displayName, photoUrl: m.photoUrl, promoId: db.admin.promos[0]?.id ?? "p", promoLabel: myPromo(db)?.label, createdAt: iso(Date.now()) }];
});
route("POST", /^\/api\/admin\/photos\/([^/]+)\/review$/, ({ db, params, body }) => {
  requireAdmin();
  const m = db.me;
  if (!m || m.id !== params[0] || !m.photoUrl) throw new ApiError(404, "not_found", "Photo introuvable.");
  if ((body as { action?: string }).action === "approve") {
    m.photoStatus = "approved";
    audit(db, "photo_approve", { targetUserId: m.id });
  } else {
    delete m.photoUrl;
    delete m.photoStatus;
    audit(db, "photo_reject", { targetUserId: m.id });
  }
  save(db);
});

route("GET", /^\/api\/admin\/forbidden-names$/, ({ db }) => db.admin.forbidden);
route("POST", /^\/api\/admin\/forbidden-names$/, ({ db, body }) => {
  const word = String((body as { word: string }).word).trim().toLowerCase();
  if (!word) throw new ApiError(422, "validation", "Mot vide.");
  const row = { id: `fw${Date.now()}`, word };
  db.admin.forbidden.push(row);
  audit(db, "forbidden_add", { details: { words: 1 } });
  save(db);
  return row;
});

// ───────── Point d'entrée ─────────

export async function mockRequest<T>(method: HttpMethod, path: string, body?: unknown): Promise<T> {
  if (typeof window !== "undefined") await sleep(50 + Math.random() * 110);
  const [pathname, search = ""] = path.split("?");
  const query = new URLSearchParams(search);
  const db = load();
  for (const [m, re, handler] of routes) {
    if (m !== method) continue;
    const match = re.exec(pathname);
    if (!match) continue;
    const out = await handler({ db, params: match.slice(1), body, query });
    return (out === undefined ? undefined : JSON.parse(JSON.stringify(out))) as T;
  }
  throw new ApiError(404, "not_found", `Route simulée inconnue : ${method} ${pathname}`);
}

if (typeof window !== "undefined") {
  // Aides de test (Playwright, démonstration) : window.__flMock
  (window as unknown as { __flMock: unknown }).__flMock = {
    reset() {
      localStorage.removeItem(KEY);
      try {
        sessionStorage.removeItem("fl_state");
        sessionStorage.removeItem("fl_role");
      } catch {
        /* ignore */
      }
    },
    db: () => load(),
  };
}
