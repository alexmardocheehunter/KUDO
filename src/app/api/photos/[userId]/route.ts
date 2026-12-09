import { Errors } from "@/lib/server/errors";
import { parseParam, photosDisabledResponse, requireUser, resolveStaff, route } from "@/lib/server/http";
import { idSchema } from "@/lib/server/schemas";

/**
 * Ajout au contrat : les photos sont dans un bucket PRIVÉ ; ce point d'accès les sert aux seuls membres
 * du périmètre de la personne (ou à l'admin). L'URL porte `?v=` (version) : le navigateur peut la garder
 * longtemps, un changement de photo change l'URL.
 */
export const GET = route<{ params: Promise<{ userId: string }> }>(async (req, { params }, deps) => {
  if (!deps.config.photosEnabled) return photosDisabledResponse();
  const { userId } = await params;
  const target = parseParam(idSchema, userId, "userId");
  const viewer = await requireUser(req, deps);
  // Un admin n'a pas forcément de profil joueur : on ne le confirme (mode strict) que s'il s'annonce comme tel.
  const staff = await resolveStaff(req, deps);
  const info = await deps.db.rpc<{ path: string; status: string; version: number }>("fl_photo_info", {
    p_viewer: viewer.id,
    p_target: target,
    p_is_admin: staff.isAdmin,
  });
  const obj = await deps.storage.get(info.path);
  if (!obj) throw Errors.notFound("Photo introuvable.");
  const requested = new URL(req.url).searchParams.get("v");
  const pinned = requested !== null && Number(requested) === Number(info.version);
  return new Response(obj.bytes as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": obj.mime.startsWith("image/") ? obj.mime : "application/octet-stream",
      "Cache-Control": pinned ? "private, max-age=86400" : "private, max-age=60",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      Vary: "Cookie",
    },
  });
});
