import type { Metadata } from "next";
import { Suspense } from "react";
import { InviteHero, InviteSkeleton } from "@/components/app/InviteHero";
import { fetchPromoPreview } from "@/lib/api/server";

/** Aperçu du lien (WhatsApp, TikTok, Instagram) : promo, inscrits et compteur avant ouverture. */
export async function generateMetadata({ params }: PageProps<"/j/[code]">): Promise<Metadata> {
  const { code } = await params;
  const promo = await fetchPromoPreview(code);
  if (!promo) return { title: "Rejoins ta promo sur Flamme", robots: { index: false } };
  const title = `${promo.filiere} ${promo.niveau} · ${promo.etablissement} sur Flamme`;
  const description = promo.isOpen
    ? `${promo.memberCount} camarades sont déjà dedans. Vote pour les compliments de ta promo, en anonyme et que du positif.`
    : `${promo.memberCount}/${promo.openThreshold} pour ouvrir la promo. Rejoins ${promo.label} et invite tes camarades !`;
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { type: "website", siteName: "Flamme", locale: "fr_FR", title, description, url: `/j/${code}` },
    twitter: { card: "summary_large_image", title, description },
  };
}

async function InviteContent({ params }: { params: PageProps<"/j/[code]">["params"] }) {
  const { code } = await params;
  const promo = await fetchPromoPreview(code);
  return <InviteHero code={code} initialPromo={promo} />;
}

export default function InvitePage({ params }: PageProps<"/j/[code]">) {
  return (
    <Suspense fallback={<InviteSkeleton />}>
      <InviteContent params={params} />
    </Suspense>
  );
}
