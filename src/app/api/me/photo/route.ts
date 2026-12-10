import { ApiError, Errors } from "@/lib/server/errors";
import { json, noContent, photosDisabledResponse, rateLimit, requireUser, route } from "@/lib/server/http";
import { photoUrl } from "@/lib/server/mappers";
import { PHOTO_MAX_BYTES, validatePhoto } from "@/lib/server/photo";

/** Marge pour l'enveloppe multipart autour d'une photo de 300 Ko au maximum. */
const MAX_REQUEST_BYTES = PHOTO_MAX_BYTES + 64 * 1024;

/**
 * Photo de profil : multipart, champ `file`. Type, poids et dimensions vérifiés sur les octets
 * (jamais sur l'en-tête déclaré), métadonnées JPEG retirées, puis modération (interface branchable).
 * Stockage privé : la photo n'est servie qu'aux membres du périmètre via GET /api/photos/{userId}.
 */
export const POST = route(async (req, _ctx, deps) => {
  if (!deps.config.photosEnabled) return photosDisabledResponse();
  const user = await requireUser(req, deps);
  await rateLimit(deps, req, { name: "photo", limit: 10, windowSeconds: 3600 }, { userId: user.id });
  await rateLimit(deps, req, { name: "photo-ip", limit: 150, windowSeconds: 3600 }, { ip: true });

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_REQUEST_BYTES) throw new ApiError("photo_rejected", "Photo trop lourde (300 Ko maximum).");
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    throw Errors.validation("Envoie la photo en multipart/form-data (champ « file »).");
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw Errors.validation("Formulaire invalide.");
  }
  const file = form.get("file");
  if (!(file instanceof Blob)) throw Errors.validation("Champ « file » manquant.");
  if (file.size > PHOTO_MAX_BYTES) throw new ApiError("photo_rejected", "Photo trop lourde (300 Ko maximum).");

  const validated = validatePhoto(new Uint8Array(await file.arrayBuffer()));
  const verdict = await deps.moderator.moderate({ bytes: validated.bytes, mime: validated.info.mime, userId: user.id });
  if (verdict.verdict === "rejected") throw new ApiError("photo_rejected", "Cette photo n'est pas acceptée. Choisis-en une autre.");

  const path = `${user.id}/avatar-${Date.now()}.${validated.ext}`;
  await deps.storage.put(path, validated.bytes, validated.info.mime);
  let result: { oldPath: string | null; version: number };
  try {
    result = await deps.db.rpc("fl_set_photo", {
      p_user: user.id,
      p_path: path,
      p_status: verdict.verdict === "approved" ? "approved" : "unchecked",
    });
  } catch (e) {
    await deps.storage.remove([path]).catch(() => undefined);
    throw e;
  }
  if (result.oldPath && result.oldPath !== path) await deps.storage.remove([result.oldPath]).catch(() => undefined);
  return json({ photoUrl: photoUrl(user.id, result.version) });
});

export const DELETE = route(async (req, _ctx, deps) => {
  if (!deps.config.photosEnabled) return photosDisabledResponse();
  const user = await requireUser(req, deps);
  const result = await deps.db.rpc<{ oldPath: string | null }>("fl_clear_photo", { p_user: user.id });
  if (result.oldPath) await deps.storage.remove([result.oldPath]).catch(() => undefined);
  return noContent();
});
