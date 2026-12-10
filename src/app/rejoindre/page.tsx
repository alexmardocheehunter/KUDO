import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { KudoLogo } from "@/components/ui/Brand";
import { PublicPromoSearch } from "@/components/public/PublicPromoSearch";
import { PromoInviteLinkForm } from "@/components/public/PromoInviteLinkForm";

export const metadata: Metadata = {
  title: "Rejoindre une promotion",
  description: "Retrouve ta communauté Kudo par établissement, filière et niveau.",
  robots: { index: false, follow: false },
};

export default function JoinPromoPage() {
  return (
    <main className="min-h-dvh bg-bg px-5 py-6 sm:py-10">
      <div className="mx-auto max-w-3xl">
        <header className="flex items-center justify-between">
          <Link href="/decouvrir" aria-label="Retour à la présentation de Kudo"><KudoLogo size={38} /></Link>
          <Button href="/creer-promotion" variant="ghost" size="md">Créer ma promotion</Button>
        </header>
        <div className="mt-10">
          <p className="fl-label">Trouver ma communauté</p>
          <h1 className="mt-2 text-[36px] leading-tight text-fg-strong">Ta promotion est déjà sur Kudo ?</h1>
          <p className="mt-3 max-w-2xl text-[16px] leading-7 text-muted">Choisis ton établissement, ta filière et ton niveau pour voir les communautés disponibles et leur progression.</p>
        </div>
        <div className="mt-7">
          <PromoInviteLinkForm />
        </div>
        <div className="my-7 flex items-center gap-3 text-[13px] text-muted" aria-hidden="true">
          <span className="h-px flex-1 bg-line" />
          <span>ou retrouve ta promo</span>
          <span className="h-px flex-1 bg-line" />
        </div>
        <div className="mt-7"><PublicPromoSearch /></div>
        <footer className="mt-10 text-[14px] text-muted"><Link className="fl-link" href="/decouvrir">Retour à Kudo</Link></footer>
      </div>
    </main>
  );
}
