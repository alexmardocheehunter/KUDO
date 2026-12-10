import type { Deps } from "./deps";
import { buildPushPayload, normalizePushKind } from "./push-messages";
import type { PushTarget } from "./push";

/** Un message proposé par `fl_push_plan` (au plus un par joueur). */
interface PlanItem {
  userId: string;
  kind: string;
  tag: string;
  count: number;
}

export interface DispatchSummary {
  /** Notifications push possibles : false si les clés VAPID ne sont pas configurées. */
  pushEnabled: boolean;
  housekeeping: unknown;
  planned: number;
  /** Messages réellement envoyés (au moins un appareil a répondu « ok »). */
  sent: number;
  /** Messages écartés : plafond de 2 par jour atteint ou déjà envoyé (dédoublonnage). */
  skipped: number;
  /** Réservés mais aucun appareil n'a accepté (abonnements morts ou erreur transitoire). */
  failed: number;
  /** Arrêt anticipé faute de temps : le reste sera repris à la prochaine exécution. */
  truncated: boolean;
}

export interface DispatchOptions {
  now?: Date;
  /** Budget de temps en millisecondes (la fonction Vercel du dispatcher est limitée à `maxDuration` = 60 s ; 45 s par défaut). */
  budgetMs?: number;
  concurrency?: number;
  limit?: number;
}

/**
 * Dispatcher de notifications, appelé par pg_cron (toutes les 15 min) ou par le cron
 * quotidien de Vercel (filet de sécurité). Sans conséquence sur la visibilité des flammes :
 * elles sont visibles dès `deliver_at`, calculé à la lecture.
 *
 *  1. entretien (ouverture des promos, purge des compteurs) ;
 *  2. plan (`fl_push_plan`) : au plus un message par joueur éligible. La base applique le plafond de 2 par jour toutes
 *     catégories confondues (jour civil Africa/Abidjan), les heures calmes (22 h – 7 h Africa/Abidjan par défaut,
 *     réglables), l'opt-in « Nouveau Kudo » (notifications activées + abonnement) et un seul envoi par lot livré ;
 *  3. pour chaque message : réservation atomique (`fl_push_reserve`, qui revérifie plafond et heures calmes et renvoie
 *     `false` sinon), puis envoi aux appareils du joueur. Aucun envoi sans réservation acceptée.
 *
 * Sans VAPID, on s'arrête après l'entretien : on ne « consomme » aucun message.
 */
export async function runDispatch(deps: Deps, opts: DispatchOptions = {}): Promise<DispatchSummary> {
  const started = Date.now();
  const now = opts.now ?? new Date();
  const budgetMs = opts.budgetMs ?? 45_000;
  const nowIso = now.toISOString();

  const housekeeping = await deps.db.rpc("fl_housekeeping", { p_now: nowIso });
  const summary: DispatchSummary = {
    pushEnabled: deps.config.vapid !== null,
    housekeeping,
    planned: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    truncated: false,
  };
  if (!deps.config.vapid) return summary;

  const plan = await deps.db.rpc<PlanItem[]>("fl_push_plan", { p_now: nowIso, p_limit: opts.limit ?? 300 });
  summary.planned = plan.length;

  // Défense en profondeur : un seul message par joueur et par passage, même si le plan en contenait deux.
  const seenUsers = new Set<string>();
  const queue = plan.filter((p) => !seenUsers.has(p.userId) && !!seenUsers.add(p.userId));
  const worker = async () => {
    for (;;) {
      if (Date.now() - started > budgetMs) {
        summary.truncated = true;
        return;
      }
      const item = queue.shift();
      if (!item) return;
      await deliverOne(deps, item, nowIso, summary);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency ?? 8) }, worker));
  if (queue.length > 0) summary.truncated = true;
  return summary;
}

async function deliverOne(deps: Deps, item: PlanItem, nowIso: string, summary: DispatchSummary): Promise<void> {
  // Catégorie inconnue ou supprimée (ex. ancien classement) : rien n'est envoyé ni réservé.
  const kind = normalizePushKind(item.kind);
  if (!kind) {
    summary.skipped++;
    return;
  }
  try {
    const reserved = await deps.db.rpc<boolean>("fl_push_reserve", {
      p_user: item.userId,
      p_kind: item.kind,
      p_tag: item.tag,
      p_now: nowIso,
    });
    if (!reserved) {
      summary.skipped++;
      return;
    }
    const targets = await deps.db.rpc<PushTarget[]>("fl_push_subscriptions", { p_user: item.userId });
    const payload = buildPushPayload(kind, item.count, item.tag);
    let delivered = false;
    for (const target of targets) {
      const outcome = await deps.push.send(target, payload);
      await deps.db.rpc("fl_push_mark", { p_endpoint: target.endpoint, p_outcome: outcome, p_now: nowIso });
      if (outcome === "ok") delivered = true;
    }
    if (delivered) summary.sent++;
    else summary.failed++;
  } catch (e) {
    console.error("[dispatch] envoi impossible", { kind: item.kind, error: (e as Error).message });
    summary.failed++;
  }
}
