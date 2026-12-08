import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Polices des cartes de partage (fichiers .woff locaux, copiés depuis @fontsource : satori ne lit pas le woff2).
 * Chemins écrits en entier, en littéraux : c'est ce qui permet au traçage de fichiers de Next de les embarquer.
 * Chargées une seule fois par processus. À n'utiliser que côté serveur (routes `ImageResponse`).
 */

type FontWeight = 400 | 500 | 700;
export interface CardFont {
  name: string;
  data: ArrayBuffer;
  weight: FontWeight;
  style: "normal";
}

async function toFont(file: Promise<Buffer>, name: string, weight: FontWeight): Promise<CardFont> {
  const buf = await file;
  const data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  return { name, data, weight, style: "normal" };
}

let cache: Promise<CardFont[]> | null = null;

export function loadShareCardFonts(): Promise<CardFont[]> {
  cache ??= Promise.all([
    toFont(readFile(join(process.cwd(), "src/lib/share-card/fonts/inter-latin-400-normal.woff")), "Inter", 400),
    toFont(readFile(join(process.cwd(), "src/lib/share-card/fonts/inter-latin-500-normal.woff")), "Inter", 500),
    toFont(readFile(join(process.cwd(), "src/lib/share-card/fonts/inter-latin-700-normal.woff")), "Inter", 700),
    toFont(readFile(join(process.cwd(), "src/lib/share-card/fonts/source-serif-4-latin-500-normal.woff")), "Source Serif 4", 500),
  ]).catch((e) => {
    cache = null;
    throw e;
  });
  return cache;
}
