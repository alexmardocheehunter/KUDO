import type { Metadata } from "next";
import { KudoMark } from "@/components/ui/Brand";

export const metadata: Metadata = { title: "Page introuvable", robots: { index: false } };

/**
 * 404. Rendu 100 % serveur et volontairement autonome (pas de Button, Icon ni Display) : ces composants client
 * seraient sinon chargés par TOUTES les pages, le fallback 404 faisant partie de leur arbre.
 */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col justify-center px-4">
      <div className="a-fade mx-auto flex max-w-sm flex-col items-center px-6 py-12 text-center">
        <span className="mb-5 flex size-14 items-center justify-center rounded-[var(--r-lg)] bg-tint text-fg-strong">
          <KudoMark size={28} />
        </span>
        <h2 className="text-[28px] leading-[1.15] text-fg-strong">Cette page n&apos;existe pas</h2>
        <p className="mt-3 text-[17px] leading-relaxed text-muted">Le lien est peut-être cassé. Redemande-le à la personne qui te l&apos;a envoyé.</p>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- lien natif voulu : next/link embarquerait son code client dans toutes les pages */}
        <a
          href="/"
          className="mt-6 inline-flex h-[52px] w-full items-center justify-center rounded-[var(--r)] bg-ink px-6 text-[17px] text-on-ink"
        >
          Retour à l&apos;accueil
        </a>
      </div>
    </main>
  );
}
