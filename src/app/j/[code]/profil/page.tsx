import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfileForm } from "@/components/app/ProfileForm";
import { InviteSkeleton } from "@/components/app/InviteHero";
import { fetchPromoPreview } from "@/lib/api/server";

export const metadata: Metadata = { title: "Ton profil", robots: { index: false, follow: false } };

async function ProfileContent({ params }: { params: PageProps<"/j/[code]/profil">["params"] }) {
  const { code } = await params;
  const promo = await fetchPromoPreview(code);
  return <ProfileForm code={code} promo={promo} />;
}

export default function ProfilePage({ params }: PageProps<"/j/[code]/profil">) {
  return (
    <Suspense fallback={<InviteSkeleton />}>
      <ProfileContent params={params} />
    </Suspense>
  );
}
