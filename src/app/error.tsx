"use client";

/**
 * Erreur de dernier recours (boundary du layout racine). Volontairement autonome (aucun import de composants partagés) :
 * ce fichier fait partie du JS initial de TOUTES les pages, on n'y embarque donc ni Button, ni Display, ni Icon.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col justify-center px-4">
      <div role="alert" className="a-fade mx-auto flex max-w-sm flex-col items-center px-6 py-12 text-center">
        <span className="mb-5 flex size-14 items-center justify-center rounded-[var(--r-lg)] bg-danger-bg text-danger">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <path d="M12 9v4M12 17h.01" />
          </svg>
        </span>
        <h2 className="text-[24px] leading-[1.15] text-fg-strong">Petit souci</h2>
        <p className="mt-3 text-[17px] leading-relaxed text-muted">Quelque chose s&apos;est mal passé de notre côté. Réessaie dans un instant.</p>
        <button
          type="button"
          onClick={retry}
          className="mt-6 inline-flex h-12 items-center justify-center rounded-[var(--r)] border border-line px-6 text-[17px] text-fg"
        >
          Réessayer
        </button>
      </div>
    </main>
  );
}
