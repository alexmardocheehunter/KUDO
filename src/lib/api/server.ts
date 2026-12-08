import { cacheLife } from "next/cache";
import type { PromoPublic } from "@/lib/contracts/types";
import { getPromoByInvite } from "./endpoints";

/**
 * Lecture côté serveur (metadata OpenGraph, image d'aperçu du lien, rendu de la page d'accueil de promo).
 * Mise en cache quelques minutes : un lien posté en statut est ouvert des dizaines de fois par les robots
 * d'aperçu (WhatsApp, TikTok) sans que le back soit sollicité à chaque fois.
 * `preview: true` demande au back de ne PAS compter ce chargement comme un clic sur le lien.
 */
export async function fetchPromoPreview(code: string): Promise<PromoPublic | null> {
  "use cache";
  cacheLife("minutes");
  try {
    return await getPromoByInvite(code, { preview: true });
  } catch {
    return null;
  }
}
