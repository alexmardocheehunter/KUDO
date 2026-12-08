"use client";

/**
 * Photo de profil : recadrage carré + compression côté téléphone (canvas) avant l'envoi.
 * Objectif : carré ≤ 512 px, JPEG/WebP ≤ ~150 Ko, EXIF orienté, métadonnées supprimées (le canvas ne les copie pas).
 */

export const PHOTO_MAX_SIDE = 512;
export const PHOTO_MAX_BYTES = 150 * 1024;

export type DecodedImage = { source: ImageBitmap | HTMLImageElement; width: number; height: number; revoke: () => void };

export async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, revoke: () => bmp.close() };
    } catch {
      /* on tente l'élément <img> */
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, revoke: () => URL.revokeObjectURL(url) };
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Découpe le carré (sx, sy, side) de l'image source, le redimensionne à `maxSide` et le compresse sous `maxBytes`.
 */
export async function exportSquare(
  img: DecodedImage,
  sx: number,
  sy: number,
  side: number,
  maxSide = PHOTO_MAX_SIDE,
  maxBytes = PHOTO_MAX_BYTES,
): Promise<Blob> {
  let out = Math.min(maxSide, Math.round(side));
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas indisponible");

  // WebP si le navigateur sait l'encoder (sinon toBlob retombe sur PNG : on le détecte), sinon JPEG.
  const probe = await toBlob(canvas, "image/webp", 0.8);
  const type = probe?.type === "image/webp" ? "image/webp" : "image/jpeg";

  for (let attempt = 0; attempt < 4; attempt++) {
    canvas.width = out;
    canvas.height = out;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, out, out);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img.source, sx, sy, side, side, 0, 0, out, out);
    let q = 0.86;
    while (q >= 0.5) {
      const blob = await toBlob(canvas, type, q);
      if (blob && blob.size <= maxBytes) return blob;
      q -= 0.12;
    }
    out = Math.round(out * 0.8); // encore trop lourd : on réduit la taille
  }
  const last = await toBlob(canvas, type, 0.5);
  if (!last) throw new Error("export impossible");
  return last;
}
