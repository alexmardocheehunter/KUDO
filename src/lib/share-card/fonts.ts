import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Polices des cartes de partage : Gelasio (métrique de Georgia, la police de la marque), en fichiers .woff locaux copiés depuis
 * @fontsource/gelasio/files (satori ne lit pas le woff2) : 400 droit, 400 italique, 500, 700.
 * Chemins écrits en entier, en littéraux : c'est ce qui permet au traçage de fichiers de Next de les embarquer.
 * Chargées une seule fois par processus. À n'utiliser que côté serveur (routes `ImageResponse`).
 */

type FontWeight = 400 | 500 | 700;
export interface CardFont {
  name: string;
  data: ArrayBuffer;
  weight: FontWeight;
  style: "normal" | "italic";
}

async function toFont(file: Promise<Buffer>, name: string, weight: FontWeight, style: "normal" | "italic"): Promise<CardFont> {
  const buf = await file;
  const data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  return { name, data, weight, style };
}

let cache: Promise<CardFont[]> | null = null;

export function loadShareCardFonts(): Promise<CardFont[]> {
  cache ??= Promise.all([
    toFont(readFile(join(process.cwd(), "src/lib/share-card/fonts/gelasio-latin-400-normal.woff")), "Gelasio", 400, "normal"),
    toFont(readFile(join(process.cwd(), "src/lib/share-card/fonts/gelasio-latin-400-italic.woff")), "Gelasio", 400, "italic"),
    toFont(readFile(join(process.cwd(), "src/lib/share-card/fonts/gelasio-latin-500-normal.woff")), "Gelasio", 500, "normal"),
    toFont(readFile(join(process.cwd(), "src/lib/share-card/fonts/gelasio-latin-700-normal.woff")), "Gelasio", 700, "normal"),
  ]).catch((e) => {
    cache = null;
    throw e;
  });
  return cache;
}
