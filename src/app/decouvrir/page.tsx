import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { KudoLogo } from "@/components/ui/Brand";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Display";
import { PublicTracking } from "@/components/public/PublicTracking";

export const metadata: Metadata = {
  title: "Découvrir Kudo",
  description:
    "Découvre Kudo : rejoins ta promotion, vote anonymement pour tes camarades et partage les Kudos reçus. Réservé aux personnes de 18 ans et plus.",
  alternates: { canonical: "/decouvrir" },
  openGraph: {
    title: "La hype se vote ici. · Kudo",
    description: "Du positif pour ta promo : rejoins-la ou demande sa création sur Kudo.",
    url: "/decouvrir",
    type: "website",
  },
  twitter: { card: "summary_large_image" },
};

const steps = [
  ["01", "Rejoins ta promotion", "Cherche ton établissement, ta filière et ton niveau."],
  ["02", "Vote pour tes camarades", "Des questions positives, sans message libre."],
  ["03", "Découvre tes Kudos", "Reçois des compliments anonymes et partage ta carte."],
] as const;

export default function DiscoverPage() {
  return (
    <main className="min-h-dvh bg-bg px-5 py-6 sm:py-10">
      <PublicTracking />
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between">
          <KudoLogo size={42} animate />
          <Link className="fl-link inline-flex min-h-11 items-center text-[15px]" href="/">
            J&apos;ai déjà un compte
          </Link>
        </header>

        <section className="grid items-center gap-10 py-16 sm:py-24 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <p className="fl-label">Kudo · 18 ans et plus</p>
            <h1 className="mt-4 max-w-2xl text-[48px] leading-[1.02] text-balance text-fg-strong sm:text-[72px]">
              La hype se <em>vote</em> ici.
            </h1>
            <p className="mt-6 max-w-xl text-[18px] leading-8 text-fg sm:text-[20px]">
              Qui va devenir boss en premier ? Qui met l&apos;ambiance ? Qui est toujours là pour les autres ?
              Découvre ce que ta promo pense de toi sur Kudo.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button href="/rejoindre" variant="primary" size="lg" onClick={() => import("@/lib/ui/public-track").then(({ trackPublic }) => trackPublic("promo_join_intent"))}>Rejoindre ma promotion</Button>
              <Button href="/creer-promotion" variant="secondary" size="lg" onClick={() => import("@/lib/ui/public-track").then(({ trackPublic }) => trackPublic("promo_create_intent"))}>Créer ma promotion</Button>
            </div>
          </div>

          <Card className="p-6 sm:p-8">
            <p className="fl-label">Comment ça marche</p>
            <ol className="mt-5 space-y-5">
              {steps.map(([number, title, description]) => (
                <li key={number} className="flex gap-4">
                  <span className="fl-tabular flex size-10 shrink-0 items-center justify-center rounded-full bg-tint text-[15px] text-acc-text">{number}</span>
                  <div>
                    <h2 className="text-[18px] font-medium text-fg-strong">{title}</h2>
                    <p className="mt-1 text-[15px] leading-6 text-muted">{description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </section>

        <section aria-labelledby="kudo-promises" className="border-y border-line py-8 sm:py-10">
          <h2 id="kudo-promises" className="text-[25px] text-fg-strong">Une hype positive, avec des règles claires.</h2>
          <ul className="mt-5 grid gap-3 text-[16px] text-fg sm:grid-cols-2 lg:grid-cols-3">
            <li>✓ Les votes sont anonymes pour les autres membres.</li>
            <li>✓ Les questions sont positives.</li>
            <li>✓ Aucun message libre n&apos;est autorisé.</li>
            <li>✓ Aucun classement public n&apos;est affiché.</li>
            <li>✓ Kudo est réservé aux personnes de 18 ans et plus.</li>
          </ul>
        </section>

        <section className="grid gap-5 py-10 sm:grid-cols-2 sm:py-14">
          <Card className="flex flex-col justify-between gap-5 p-6">
            <div>
              <h2 className="text-[25px] text-fg-strong">Ta promotion est déjà sur Kudo ?</h2>
              <p className="mt-2 text-[16px] leading-6 text-muted">Retrouve-la et rejoins tes camarades.</p>
            </div>
            <Button href="/rejoindre" variant="primary" size="lg" onClick={() => import("@/lib/ui/public-track").then(({ trackPublic }) => trackPublic("promo_join_intent"))}>Rejoindre ma promotion</Button>
          </Card>
          <Card className="flex flex-col justify-between gap-5 p-6">
            <div>
              <h2 className="text-[25px] text-fg-strong">Elle n&apos;y est pas encore ?</h2>
              <p className="mt-2 text-[16px] leading-6 text-muted">Lance sa création et invite tes camarades.</p>
            </div>
            <Button href="/creer-promotion" variant="secondary" size="lg" onClick={() => import("@/lib/ui/public-track").then(({ trackPublic }) => trackPublic("promo_create_intent"))}>Créer ma promotion</Button>
          </Card>
        </section>

        <section aria-labelledby="public-qr-title" className="pb-10">
          <Card className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
            <Image src="/api/qr/public" alt="QR Code public pour découvrir Kudo" width={144} height={144} unoptimized className="rounded-[var(--r)] bg-white p-2" />
            <div>
              <h2 id="public-qr-title" className="text-[22px] text-fg-strong">Un QR Code public pour découvrir Kudo</h2>
              <p className="mt-1 max-w-xl text-[15px] leading-6 text-muted">Ce code reste le même pour tous les établissements : il conduit toujours vers la page de découverte.</p>
            </div>
          </Card>
        </section>

        <footer className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-5 text-[14px] text-muted">
          <Link className="fl-link" href="/conditions">Conditions</Link>
          <Link className="fl-link" href="/confidentialite">Confidentialité</Link>
          <Link className="fl-link" href="/suppression-donnees">Suppression des données</Link>
        </footer>
      </div>
    </main>
  );
}
