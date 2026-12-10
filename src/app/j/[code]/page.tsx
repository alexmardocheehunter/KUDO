import type { Metadata } from "next";
import { Suspense } from "react";
import { InviteHero, InviteSkeleton } from "@/components/app/InviteHero";
import { fetchPromoPreview } from "@/lib/api/server";

/** Aperçu du lien (WhatsApp, TikTok, Instagram) : communauté, inscrits et compteur avant ouverture. */
export async function generateMetadata({ params }: PageProps<"/j/[code]">): Promise<Metadata> {
  const { code } = await params;
  const promo = await fetchPromoPreview(code);
  if (!promo) return { title: { absolute: "Rejoins ta communauté sur Kudo" }, robots: { index: false } };
  const title = `${promo.filiere} ${promo.niveau} · ${promo.etablissement} sur Kudo`;
  // `absolute` : le titre contient déjà « Kudo » (pas de suffixe « · Kudo » du gabarit racine).
  const description = promo.isOpen
    ? `${promo.memberCount} membres sont déjà dedans. Vote pour les compliments de ta communauté, en anonyme et que du positif. 18 ans et plus.`
    : `${promo.memberCount}/${promo.openThreshold} pour ouvrir la communauté. Rejoins ${promo.label} !`;
  return {
    title: { absolute: title },
    description,
    robots: { index: false, follow: false },
    openGraph: { type: "website", siteName: "Kudo", locale: "fr_FR", title, description, url: `/j/${code}` },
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
