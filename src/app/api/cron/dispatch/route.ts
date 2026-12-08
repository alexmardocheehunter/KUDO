import { timingSafeEqual } from "node:crypto";
import { ApiError, Errors } from "@/lib/server/errors";
import { runDispatch } from "@/lib/server/dispatch";
import { json, route } from "@/lib/server/http";

/** Ce dispatcher peut durer : 60 s au plus. Le reste est repris à la prochaine exécution. */
export const maxDuration = 60;

function authorized(header: string | null, secret: string): boolean {
  const m = /^Bearer (.+)$/.exec(header ?? "");
  if (!m) return false;
  const a = Buffer.from(m[1]);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Dispatcher des notifications et entretien. Protégé par `Authorization: Bearer ${CRON_SECRET}`.
 * Appelé par pg_cron + pg_net toutes les 15 minutes (supabase/cron/) et, en filet de sécurité,
 * par le cron quotidien de Vercel (vercel.json, qui envoie ce même en-tête).
 * La visibilité des flammes ne dépend PAS de ce dispatcher.
 */
const handle = route(
  async (req, _ctx, deps) => {
    if (!deps.config.cronSecret) throw new ApiError("unauthenticated", "Le dispatcher n'est pas configuré (CRON_SECRET).");
    if (!authorized(req.headers.get("authorization"), deps.config.cronSecret)) throw Errors.unauthenticated("Secret invalide.");
    return json(await runDispatch(deps));
  },
  { crossOrigin: true },
);

export const GET = handle;
export const POST = handle;
