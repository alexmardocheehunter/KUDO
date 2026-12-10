import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { KudoLogo } from "@/components/ui/Brand";
import { PromoRequestForm } from "@/components/public/PromoRequestForm";

export const metadata: Metadata = {
  title: "Créer ma promotion",
  description: "Demande la création de ta communauté Kudo. L’équipe vérifie les informations avant son ouverture.",
  robots: { index: false, follow: false },
};

export default function CreatePromoPage() {
  return (
    <main className="min-h-dvh bg-bg px-5 py-6 sm:py-10">
      <div className="mx-auto max-w-2xl">
        <header className="flex items-center justify-between">
          <Link href="/decouvrir" aria-label="Retour à la présentation de Kudo"><KudoLogo size={38} /></Link>
          <Button href="/rejoindre" variant="ghost" size="md">Trouver ma promotion</Button>
        </header>
        <div className="mt-10">
          <p className="fl-label">Lancer une communauté</p>
          <h1 className="mt-2 text-[36px] leading-tight text-fg-strong">Demande la création de ta promotion.</h1>
          <p className="mt-3 text-[16px] leading-7 text-muted">L’équipe Kudo vérifie qu’elle n’existe pas déjà. Si elle est acceptée, tu en seras le premier ambassadeur.</p>
        </div>
        <div className="mt-7"><PromoRequestForm /></div>
      </div>
    </main>
  );
}
