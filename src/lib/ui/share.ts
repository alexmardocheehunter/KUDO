"use client";

/**
 * Partage : menu de partage natif avec l'image jointe (WhatsApp, TikTok, Instagram…).
 * Repli si le téléphone ne sait pas partager un fichier : téléchargement de l'image + lien `wa.me` avec un texte prêt.
 */

export type ShareOutcome = "shared" | "downloaded" | "copied" | "cancelled" | "error";

/** Télécharge l'image de la carte et la prépare en `File` (à faire AVANT le clic : le partage doit rester dans le geste). */
export async function prepareImageFile(url: string, filename: string): Promise<File> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Error(`image ${res.status}`);
  const blob = await res.blob();
  return new File([blob], filename, { type: blob.type || "image/png" });
}

export function canShareFile(file: File | null): boolean {
  if (!file || typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
  return typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
}

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Partage une image (carte 1080×1920) avec un texte. À appeler directement dans un gestionnaire de clic. */
export async function shareImageFile(file: File | null, text: string, title = "Flamme"): Promise<ShareOutcome> {
  try {
    if (file && canShareFile(file)) {
      await navigator.share({ files: [file], text, title });
      return "shared";
    }
    if (file) downloadFile(file);
    window.open(whatsappUrl(text), "_blank", "noopener,noreferrer");
    return "downloaded";
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return "cancelled";
    return "error";
  }
}

/** Partage un lien (invitation) : menu natif, sinon copie dans le presse-papiers. */
export async function shareLink(opts: { url: string; text: string; title?: string }): Promise<ShareOutcome> {
  try {
    if (typeof navigator.share === "function") {
      await navigator.share({ title: opts.title ?? "Flamme", text: opts.text, url: opts.url });
      return "shared";
    }
    return await copyText(`${opts.text} ${opts.url}`);
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return "cancelled";
    return "error";
  }
}

export async function copyText(text: string): Promise<ShareOutcome> {
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    // Repli ancien navigateur
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok ? "copied" : "error";
    } catch {
      return "error";
    }
  }
}

// ───────── Textes de partage ─────────

export function flameShareText(question: string, promoLabel: string, link: string): string {
  return `🔥 Quelqu'un de ma promo m'a choisi(e) : « ${question} »\nJoue avec nous sur Flamme (${promoLabel}) : ${link}`;
}

export function counterShareText(memberCount: number, threshold: number, promoLabel: string, link: string): string {
  return `On est ${memberCount}/${threshold} pour ouvrir ${promoLabel} sur Flamme 🔥 Rejoins-nous : ${link}`;
}

export function inviteShareText(promoLabel: string): string {
  return `Rejoins ${promoLabel} sur Flamme : des compliments anonymes, que du positif 🔥`;
}
