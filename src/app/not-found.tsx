import type { Metadata } from "next";

export const metadata: Metadata = { title: "Page introuvable", robots: { index: false } };

/**
 * 404. Rendu 100 % serveur et volontairement autonome (pas de Button, Icon ni Display) : ces composants client
 * seraient sinon chargés par TOUTES les pages, le fallback 404 faisant partie de leur arbre.
 */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col justify-center px-4">
      <div className="a-fade mx-auto flex max-w-sm flex-col items-center px-6 py-12 text-center">
        <span className="mb-5 flex size-14 items-center justify-center rounded-full border border-line text-flame">
          <svg width="28" height="28" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
            <path d="M16.6 2.2c.5 4.1 2.7 6.9 5.2 9.5 2.4 2.5 4.4 5 4.4 8.6 0 5.6-4.3 9.7-10.2 9.7S5.8 25.9 5.8 20.4c0-2.7 1.1-4.9 2.6-6.6.4 1.7 1.5 3 3.1 3.4-.9-3.5-.1-7.3 2.2-10.6 1.1-1.6 2.1-3 2.9-4.4z" />
          </svg>
        </span>
        <h2 className="text-[26px] leading-[1.15] text-fg">Cette page n&apos;existe pas</h2>
        <p className="mt-3 text-[17px] leading-relaxed text-muted">Le lien est peut-être cassé. Redemande-le à la personne qui te l&apos;a envoyé.</p>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- lien natif voulu : next/link embarquerait son code client dans toutes les pages */}
        <a
          href="/"
          className="mt-6 inline-flex h-14 w-full items-center justify-center rounded-full border border-transparent bg-accent px-6 text-[18px] font-medium text-on-accent"
        >
          Retour à l&apos;accueil
        </a>
      </div>
    </main>
  );
}
