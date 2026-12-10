import Link from "next/link";
import type { ReactNode } from "react";
import { KudoLogo } from "@/components/ui/Brand";
import { Icon } from "@/components/ui/Icon";

/** Gabarit des pages juridiques : sobre, lisible, avec bandeau « à valider par un juriste ». */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-[640px] px-4 pt-5 pb-16">
      <Link href="/" aria-label="Retour à l'accueil Kudo" className="inline-flex min-h-11 items-center gap-2 text-[15px] text-fg-strong">
        <Icon name="chevron-left" size={18} className="text-muted" />
        <KudoLogo size={26} />
      </Link>
      <h1 className="mt-3 text-[34px] leading-[1.1] text-fg-strong">{title}</h1>
      <p className="mt-2 text-[14px] text-muted">Dernière mise à jour : {updated}</p>
      <p role="note" className="mt-5 rounded-[var(--r)] border border-line bg-surface px-4 py-3 text-[14px] leading-snug text-muted">
        Texte provisoire de la version pilote, <strong className="text-fg">à valider par un juriste</strong> avant le lancement public.
      </p>
      <div className="legal mt-6">{children}</div>
    </main>
  );
}

export function H2({ children }: { children: ReactNode }) {
  return <h2 className="mt-8 mb-2 text-[22px] leading-[26px] text-fg-strong italic">{children}</h2>;
}

export function P({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-[16px] leading-relaxed text-fg/90">{children}</p>;
}

export function UL({ children }: { children: ReactNode }) {
  return <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[16px] leading-relaxed text-fg/90">{children}</ul>;
}
