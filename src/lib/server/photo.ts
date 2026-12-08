import { ApiError } from "./errors";

/**
 * Validation des photos de profil (sans dépendance native) :
 *  - type déterminé par les OCTETS du fichier (JPEG, PNG, WebP), jamais par l'en-tête déclaré ;
 *  - poids ≤ 300 Ko (le front vise ~150 Ko) ;
 *  - dimensions lues dans l'en-tête, quasi carrées, de 64 à 1024 px (le front envoie ≤ 512 px) ;
 *  - WebP animé refusé ; JPEG : métadonnées EXIF/XMP/IPTC/commentaires retirées (position GPS).
 */
export const PHOTO_MAX_BYTES = 300 * 1024;
export const PHOTO_MIN_SIDE = 64;
export const PHOTO_MAX_SIDE = 1024;

export type PhotoMime = "image/jpeg" | "image/png" | "image/webp";

export interface ImageInfo {
  mime: PhotoMime;
  width: number;
  height: number;
}

const reject = (msg: string) => new ApiError("photo_rejected", msg);

export function sniffImage(b: Uint8Array): ImageInfo {
  if (b.length < 32) throw reject("Fichier image invalide.");
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);

  // PNG
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    if (b.length < 24) throw reject("Fichier image invalide.");
    return { mime: "image/png", width: dv.getUint32(16), height: dv.getUint32(20) };
  }

  // JPEG
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = dv.getUint16(i + 2);
      const isSof =
        marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) {
        return { mime: "image/jpeg", height: dv.getUint16(i + 5), width: dv.getUint16(i + 7) };
      }
      i += 2 + len;
    }
    throw reject("Fichier JPEG invalide.");
  }

  // WebP
  if (
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    const fourcc = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (fourcc === "VP8 ") {
      return {
        mime: "image/webp",
        width: dv.getUint16(26, true) & 0x3fff,
        height: dv.getUint16(28, true) & 0x3fff,
      };
    }
    if (fourcc === "VP8L") {
      const bits = dv.getUint32(21, true);
      return { mime: "image/webp", width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (fourcc === "VP8X") {
      if (b[20] & 0x02) throw reject("Les images animées ne sont pas acceptées.");
      const w = (b[24] | (b[25] << 8) | (b[26] << 16)) + 1;
      const h = (b[27] | (b[28] << 8) | (b[29] << 16)) + 1;
      return { mime: "image/webp", width: w, height: h };
    }
    throw reject("Fichier WebP invalide.");
  }

  throw reject("Format non accepté : envoie une photo JPEG, PNG ou WebP.");
}

/** Retire APP1 (EXIF/XMP), APP13 (IPTC) et COM d'un JPEG ; ne touche pas aux données image. */
export function stripJpegMetadata(b: Uint8Array): Uint8Array {
  if (b[0] !== 0xff || b[1] !== 0xd8) return b;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) break;
    const marker = b[i + 1];
    if (marker === 0xda) break; // début des données image : on garde tout le reste
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    const len = dv.getUint16(i + 2);
    const seg = b.subarray(i, i + 2 + len);
    if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) parts.push(seg);
    i += 2 + len;
  }
  parts.push(b.subarray(i));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export interface ValidatedPhoto {
  bytes: Uint8Array;
  info: ImageInfo;
  ext: "jpg" | "png" | "webp";
}

export function validatePhoto(input: Uint8Array): ValidatedPhoto {
  if (input.length > PHOTO_MAX_BYTES) {
    throw reject("Photo trop lourde (300 Ko maximum). Réessaie, elle sera compressée.");
  }
  const info = sniffImage(input);
  const { width, height } = info;
  if (!(width > 0 && height > 0)) throw reject("Dimensions de l'image invalides.");
  if (Math.min(width, height) < PHOTO_MIN_SIDE) throw reject("Photo trop petite (64 px minimum).");
  if (Math.max(width, height) > PHOTO_MAX_SIDE) throw reject("Photo trop grande (1024 px maximum).");
  const ratio = width / height;
  if (ratio < 0.85 || ratio > 1.18) throw reject("La photo doit être carrée.");
  const bytes = info.mime === "image/jpeg" ? stripJpegMetadata(input) : input;
  const ext = info.mime === "image/jpeg" ? "jpg" : info.mime === "image/png" ? "png" : "webp";
  return { bytes, info, ext };
}
