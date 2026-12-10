import { parseParam, rateLimit, requireUser, route } from "@/lib/server/http";
import { idSchema } from "@/lib/server/schemas";
import { parseTheme, renderFlameCard, type FlameCardData } from "@/lib/server/share-card";

/**
 * Durée maximale de la fonction Vercel : le rendu PNG 1080×1920 (polices comprises) prend quelques secondes,
 * démarrage à froid inclus. 30 s tiennent dans le plafond du plan Hobby, quelle que soit sa configuration.
 */
export const maxDuration = 30;

/** Carte de partage 1080×1920 d'une flamme. Propriétaire uniquement ; jamais le nom du votant. */
export const GET = route<{ params: Promise<{ id: string }> }>(async (req, { params }, deps) => {
  const user = await requireUser(req, deps);
  await rateLimit(deps, req, { name: "share-card", limit: 40, windowSeconds: 60 }, { userId: user.id });
  const { id } = await params;
  const data = await deps.db.rpc<FlameCardData>("fl_flame_card_data", {
    p_user: user.id,
    p_flame: parseParam(idSchema, id, "id"),
  });
  // La carte appartient à la personne choisie : on y met SA photo (si elle en a une et qu'elle n'a pas été retirée), jamais celle d'un autre.
  let photoDataUrl: string | null = null;
  if (deps.config.photosEnabled) {
    try {
      const info = await deps.db.rpc<{ path: string }>("fl_photo_info", { p_viewer: user.id, p_target: user.id, p_is_admin: false });
      const obj = await deps.storage.get(info.path);
      if (obj && obj.mime.startsWith("image/")) photoDataUrl = `data:${obj.mime};base64,${Buffer.from(obj.bytes).toString("base64")}`;
    } catch {
      photoDataUrl = null; // pas de photo, photo masquée ou stockage indisponible : la carte garde le symbole KUDO
    }
  }
  return renderFlameCard(data, deps.config.siteUrl, parseTheme(new URL(req.url).searchParams.get("theme")), photoDataUrl);
});
