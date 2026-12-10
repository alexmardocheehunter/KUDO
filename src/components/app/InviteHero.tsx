"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import type { Me, PromoPublic } from "@/lib/contracts/types";
import { friendlyError, getMe, getPromoByInvite, isApiError } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Card, ErrorState, Pill } from "@/components/ui/Display";
import { KudoLogo, KudoMark } from "@/components/ui/Brand";
import { Icon } from "@/components/ui/Icon";
import { ScoreBar } from "@/components/ui/ScoreBar";
import { useAsync } from "@/lib/ui/hooks";
import { plural } from "@/lib/ui/format";

/**
 * Accueil de communauté (`/j/[code]`) : nom de la communauté, nombre d'inscrits, compteur avant ouverture, bouton « Rejoindre ».
 * Les données du serveur (aperçu de lien) s'affichent tout de suite ; le navigateur relit ensuite la promo,
 * ce qui enregistre la visite du lien (attribution calculée côté serveur).
 */
export function InviteHero({ code, initialPromo }: { code: string; initialPromo: PromoPublic | null }) {
  const fresh = useAsync(() => getPromoByInvite(code), code);
  const [me, setMe] = useState<Me | null>(null);

  // Déjà inscrit ? (session permanente : on propose de continuer au lieu de refaire le profil)
  useEffect(() => {
    let alive = true;
    getMe().then(
      (m) => alive && setMe(m),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);

  const promo = fresh.data ?? initialPromo;

  if (!promo) {
    if (fresh.loading) return <InviteSkeleton />;
    const notFound = isApiError(fresh.error) && fresh.error.code === "not_found";
    return (
      <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col justify-center px-5">
        <ErrorState
          message={notFound ? "Ce lien n'est plus valable. Demande-en un nouveau à ton ambassadeur." : friendlyError(fresh.error)}
          onRetry={notFound ? undefined : fresh.reload}
        />
      </main>
    );
  }

  const alreadyIn = !!me?.promo;
  const open = promo.isOpen;

  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col px-5 pt-8 pb-6">
      <div className="flex items-center">
        <KudoLogo size={34} animate />
      </div>

      <div className="a-rise a-stagger mt-9" style={{ "--i": 1 } as CSSProperties}>
        <p className="fl-label">Tu es invité(e) dans</p>
        <h1 className="mt-2 text-[40px] leading-[1.08] text-balance text-fg-strong">
          {promo.filiere} <em>{promo.niveau}</em>
        </h1>
        <p className="mt-2 text-[17px] text-muted">
          {promo.etablissement} · {promo.annee}
        </p>
        {promo.ambassadorName && (
          <p className="mt-3">
            <Pill tone="accent">
              <KudoMark size={14} ink="currentColor" /> Ambassadeur : {promo.ambassadorName}
            </Pill>
          </p>
        )}
      </div>

      <Card className="a-rise a-stagger relative mt-8 overflow-hidden px-5 py-6" style={{ "--i": 2 } as CSSProperties}>
        {open ? (
          <div className="flex items-center gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-[var(--r-lg)] bg-tint text-acc-text">
              <Icon name="users" size={28} />
            </span>
            <div>
              <p className="fl-tabular font-serif text-[40px] leading-none font-medium text-fg">{promo.memberCount}</p>
              <p className="mt-1 text-[16px] text-muted">{plural(promo.memberCount, "membre déjà inscrit", "membres déjà inscrits")}. Le sondage est ouvert.</p>
            </div>
          </div>
        ) : (
          <div>
            <div className="flex items-end justify-between">
              <p className="fl-tabular font-serif text-[56px] leading-none font-medium text-fg">
                {promo.memberCount}
                <span className="text-muted">/{promo.openThreshold}</span>
              </p>
              <span className="mb-1 text-fg-strong">
                <KudoMark size={40} rings animate />
              </span>
            </div>
            <div className="mt-4">
              <ScoreBar value={promo.memberCount} max={promo.openThreshold} className="h-3" label="Inscrits de la communauté" />
            </div>
            <p className="mt-3 text-[17px] leading-snug text-fg">
              Plus que <strong className="font-bold">{promo.missing}</strong> {plural(promo.missing, "inscrit", "inscrits")} pour ouvrir la communauté. Rejoins et invite des membres !
            </p>
          </div>
        )}
      </Card>

      <ul className="mt-7 space-y-3">
        {[
          ["shield", "Tes votes sont anonymes"],
          ["flame", "Que du positif, aucun message libre"],
          ["user-plus", "Réservé aux 18 ans et plus"],
        ].map(([icon, label], i) => (
          <li key={label} className="a-rise a-stagger flex items-center gap-3 text-[16px] text-fg" style={{ "--i": i + 3 } as CSSProperties}>
            <Icon name={icon as "shield" | "flame" | "user-plus"} size={20} className={`shrink-0 ${icon === "flame" ? "" : "text-acc-text"}`} />
            {label}
          </li>
        ))}
      </ul>

      <div className="mt-auto pt-8">
        {alreadyIn ? (
          <Button href="/sondage" variant="primary" size="lg" fullWidth icon="flame">
            Continuer à voter
          </Button>
        ) : (
          <Button href={`/j/${encodeURIComponent(code)}/profil`} variant="primary" size="lg" fullWidth icon="arrow-right">
            Rejoindre ma communauté
          </Button>
        )}
        <p className="mt-4 text-center text-[13px] leading-relaxed text-muted">
          En continuant, tu acceptes les{" "}
          <Link href="/conditions" className="fl-link">
            conditions
          </Link>{" "}
          et la{" "}
          <Link href="/confidentialite" className="fl-link">
            politique de confidentialité
          </Link>
          .
        </p>
      </div>
    </main>
  );
}

export function InviteSkeleton() {
  return (
    <main aria-busy="true" aria-label="Chargement" className="mx-auto flex min-h-dvh max-w-[480px] flex-col px-5 pt-8">
      <div className="fl-skeleton h-8 w-36" />
      <div className="fl-skeleton mt-10 h-5 w-40" />
      <div className="fl-skeleton mt-3 h-10 w-64" />
      <div className="fl-skeleton mt-3 h-5 w-52" />
      <div className="fl-skeleton mt-8 h-40 w-full rounded-[var(--r-lg)]" />
      <div className="mt-auto pb-6 pt-8">
        <div className="fl-skeleton h-12 w-full rounded-full" />
      </div>
    </main>
  );
}
