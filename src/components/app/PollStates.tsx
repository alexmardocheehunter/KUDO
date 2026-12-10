"use client";

import Link from "next/link";
import { useEffect } from "react";
import type { InviteInfo, PromoPublic } from "@/lib/contracts/types";
import { promoCounterCardUrl, siteUrl } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Card, EmptyState, ScreenHeader } from "@/components/ui/Display";
import { KudoMark } from "@/components/ui/Brand";
import { Icon } from "@/components/ui/Icon";
import { ScoreBar } from "@/components/ui/ScoreBar";
import { useToast } from "@/components/ui/Toast";
import { useAsync, useInterval, useNow } from "@/lib/ui/hooks";
import { formatCountdown, plural, prettyLink, shortDateTime } from "@/lib/ui/format";
import type { MemberStatus } from "@/lib/ui/member";
import { counterShareText, prepareImageFile, shareImageFile } from "@/lib/ui/share";
import { track } from "@/lib/ui/track";
import { NotifBanner } from "./NotifBanner";
import { usePrompts } from "./PromptProvider";
import { SecureAccountCard } from "./SecureAccountCard";
import { useInviteShare } from "./useInviteShare";
import { useMe } from "./AppShell";

/* ───────── Communauté sous le seuil : compteur « 17/20 pour ouvrir » ───────── */

export function LockedView({ promo, onPoll }: { promo: PromoPublic; onPoll: () => void }) {
  const toast = useToast();
  const { invite, share: shareInvite, sharing } = useInviteShare();
  useInterval(onPoll, 8000);

  const link = prettyLink(invite ? invite.url : siteUrl());
  const url = promoCounterCardUrl({
    promoLabel: promo.label,
    memberCount: promo.memberCount,
    openThreshold: promo.openThreshold,
    inviteLink: link,
  });
  const card = useAsync(() => prepareImageFile(url, "kudo-compteur.png"), url);

  async function onShareCounter() {
    // Intention seulement : le clic n'est jamais présenté comme une preuve de diffusion.
    track("share_intent");
    const text = counterShareText(promo.memberCount, promo.openThreshold, promo.label, invite?.url ?? "");
    const r = await shareImageFile(card.data ?? null, text);
    if (r === "shared") toast("Compteur envoyé vers ton appli de partage. Poste-le en statut !", "flame");
    else if (r === "downloaded") toast("Image téléchargée : poste-la en statut");
    else if (r === "error") toast("Le partage n'a pas marché. Télécharge l'image et poste-la à la main.");
  }

  return (
    <div className="a-fade flex min-h-[calc(100dvh-4rem)] flex-col">
      <ScreenHeader title="Ta communauté s'ouvre bientôt" subtitle={promo.label} />
      <NotifBanner />
      <div className="flex-1 px-4 pt-2">
        <Card className="relative overflow-hidden px-5 py-7 text-center">
          <span aria-hidden="true" className="a-glow pointer-events-none absolute -top-10 left-1/2 size-48 -translate-x-1/2 rounded-full bg-dot/20 blur-3xl" />
          <div className="relative">
            <span className="mx-auto mb-2 inline-block text-fg-strong">
              <KudoMark size={56} animate />
            </span>
            <p key={promo.memberCount} className="a-count-pop fl-tabular text-[72px] leading-none text-fg-strong">
              {promo.memberCount}
              <span className="text-muted">/{promo.openThreshold}</span>
            </p>
            <p className="mt-2 text-[17px] text-muted">membres pour ouvrir ta communauté</p>
            <div className="mx-auto mt-5 max-w-[260px]">
              <ScoreBar value={promo.memberCount} max={promo.openThreshold} className="h-3" label="Membres de la communauté" />
            </div>
            <p className="mt-4 text-[17px] leading-snug text-fg">
              Plus que <strong className="font-bold">{promo.missing}</strong> {plural(promo.missing, "membre", "membres")} et le sondage démarre.
            </p>
          </div>
        </Card>

        {promo.suggestWiden && (
          <Card className="mt-3">
            <p className="text-[15px] leading-snug text-muted">
              Ta communauté est restée plus de 7 jours sous le seuil. Demande à ton ambassadeur d&apos;élargir son ouverture.
            </p>
          </Card>
        )}

        <p className="mt-5 px-1 text-[15px] leading-snug text-muted">
          Poste le compteur en statut : plus vite ta communauté est complète, plus vite tu votes et tu reçois des Kudos.
        </p>
      </div>

      <div className="space-y-2 px-4 pt-4 pb-5">
        <Button variant="primary" size="lg" fullWidth icon="share" loading={card.loading} onClick={onShareCounter}>
          Partager le compteur
        </Button>
        <Button variant="secondary" size="md" fullWidth icon="link" loading={sharing} disabled={!invite} onClick={shareInvite}>
          Inviter avec mon lien
        </Button>
      </div>
    </div>
  );
}

/* ───────── Pause : compte à rebours (la vérité reste côté serveur) + invitation de partage ───────── */

export function PauseView({ resumeAt, invite, onPoll }: { resumeAt: string; invite: InviteInfo; onPoll: () => void }) {
  const me = useMe();
  const { markFirstSessionDone } = usePrompts();
  const { share, sharing } = useInviteShare(invite);
  const now = useNow();

  useEffect(() => {
    markFirstSessionDone();
  }, [markFirstSessionDone]);

  // Le compte à rebours n'est qu'un affichage de `resumeAt` (donné par le serveur) : à l'heure dite, puis toutes les 10 s,
  // on relit l'état. Seul le serveur décide si la prochaine session est disponible.
  const resumeMs = new Date(resumeAt).getTime();
  useInterval(() => {
    if (Date.now() >= resumeMs) onPoll();
  }, 5000);
  useInterval(onPoll, 15_000);

  const remaining = now === 0 ? null : resumeMs - now;
  const waiting = remaining !== null && remaining <= 0;

  return (
    <div className="a-fade flex min-h-[calc(100dvh-4rem)] flex-col">
      <ScreenHeader title="Séance terminée" subtitle="Tu fais sensation. Tes votes sont enregistrés." />
      <NotifBanner />
      <div className="flex-1 space-y-3 px-4 pt-2">
        <Card className="relative overflow-hidden py-7 text-center">
          <span aria-hidden="true" className="a-glow pointer-events-none absolute -top-12 left-1/2 size-44 -translate-x-1/2 rounded-full bg-dot/20 blur-3xl" />
          <span className="relative mx-auto mb-3 inline-block text-fg-strong">
            <KudoMark size={44} animate rings />
          </span>
          <p className="fl-label relative">Prochaine séance dans</p>
          <p
            className="fl-tabular relative mt-2 text-[64px] leading-none text-fg-strong"
            role="timer"
            aria-live="off"
            aria-label={remaining === null ? "Compte à rebours" : `Prochaine session dans ${formatCountdown(remaining)}`}
          >
            {remaining === null ? "--:--" : formatCountdown(remaining)}
          </p>
          <p className="relative mt-3 flex items-center justify-center gap-2 text-[15px] text-muted">
            <Icon name="clock" size={16} /> {waiting ? "On vérifie que la séance est prête…" : "Reviens ici à la fin du compte à rebours"}
          </p>
        </Card>

        <Card>
          <h2 className="text-[22px] leading-[26px] text-fg-strong italic">Invite ta communauté</h2>
          <p className="mt-1 text-[15px] leading-snug text-muted">
            Plus ta communauté est active, plus il y a de Kudos à donner et à recevoir. Inviter ne raccourcit pas l&apos;attente.
          </p>
          {invite.joinedCount > 0 && (
            <p className="mt-3 flex items-center gap-2 text-[15px] font-medium text-fg">
              <Icon name="users" size={18} className="text-acc-text" />
              {invite.joinedCount} {plural(invite.joinedCount, "inscrit", "inscrits")} avec ton lien
            </p>
          )}
          <div className="mt-4">
            <Button variant="secondary" size="lg" fullWidth icon="user-plus" loading={sharing} onClick={share}>
              Inviter avec mon lien
            </Button>
          </div>
        </Card>

        {me.flamesTotal > 0 && (
          <Link href="/flammes" className="fl-card flex min-h-14 items-center gap-3 px-4 py-3 transition-transform active:scale-[0.99]">
            <span className="flex size-10 items-center justify-center rounded-[var(--r)] bg-tint text-fg-strong">
              <Icon name="flame" size={22} />
            </span>
            <span className="flex-1 text-[16px] font-medium text-fg">
              Voir mes Kudos{me.flamesUnread > 0 ? ` (${me.flamesUnread} ${plural(me.flamesUnread, "nouveau", "nouveaux")})` : ""}
            </span>
            <Icon name="chevron-right" size={20} className="text-muted" />
          </Link>
        )}

        {me.isAnonymous && me.flamesTotal > 0 && <SecureAccountCard />}
      </div>
    </div>
  );
}

/* ───────── Pas assez de monde pour tirer 4 prénoms ───────── */

export function NoCandidatesView({ promo }: { promo: PromoPublic }) {
  const { share, sharing } = useInviteShare();
  return (
    <div className="a-fade">
      <ScreenHeader title="Sondage" subtitle={promo.label} />
      <EmptyState
        icon="users"
        title="Pas encore assez de monde"
        action={
          <Button variant="primary" size="lg" fullWidth icon="user-plus" loading={sharing} onClick={share}>
            Inviter des membres
          </Button>
        }
      >
        On n&apos;a pas assez de membres actifs pour te proposer 4 prénoms. Invites-en quelques-uns et reviens dans un instant.
      </EmptyState>
    </div>
  );
}

/* ───────── Profil en vérification (24 h) ou retiré ───────── */

/**
 * Textes volontairement neutres : ni accusation, ni détail du signalement (nombre, motif, auteurs).
 * Les Kudos restent lisibles pendant la vérification.
 */
export function MemberStateView({ status }: { status: MemberStatus }) {
  const now = useNow();
  if (status.state === "removed") {
    return (
      <div className="a-fade">
        <ScreenHeader title="Sondage" />
        <EmptyState
          icon="shield"
          title="Tu n'as plus accès aux sondages"
          action={
            <div className="space-y-2">
              <Button href="/reglages" variant="primary" size="lg" fullWidth icon="sliders">
                Ouvrir les réglages
              </Button>
              <Button href="/flammes" variant="secondary" size="md" fullWidth icon="star">
                Voir mes Kudos
              </Button>
            </div>
          }
        >
          <p>Ton profil a été retiré de cette communauté après examen par l&apos;équipe Kudo.</p>
          <p className="mt-3 text-[15px]">
            Une question ou une erreur ? Les coordonnées de l&apos;équipe sont dans les{" "}
            <Link href="/conditions" className="fl-link">
              conditions d&apos;utilisation
            </Link>
            .
          </p>
        </EmptyState>
      </div>
    );
  }

  const untilMs = status.until ? new Date(status.until).getTime() : null;
  const hoursLeft = untilMs && now ? Math.max(1, Math.ceil((untilMs - now) / 3_600_000)) : null;
  return (
    <div className="a-fade">
      <ScreenHeader title="Sondage" />
      <EmptyState
        icon="shield"
        title="Ton profil est en vérification pendant 24 h"
        action={
          <Button href="/flammes" variant="primary" size="lg" fullWidth icon="star">
            Voir mes Kudos
          </Button>
        }
      >
        <p>Pendant cette vérification, le sondage est en pause pour toi et tu n&apos;apparais pas dans ceux des autres membres. Tes Kudos restent lisibles.</p>
        <p className="mt-3 text-[15px]">Aucune action n&apos;est demandée de ta part.</p>
        {status.until && (
          <p className="mt-3 text-[15px] font-medium text-fg">
            Fin prévue : {shortDateTime(status.until)}
            {hoursLeft !== null && ` (environ ${hoursLeft} h)`}
          </p>
        )}
      </EmptyState>
    </div>
  );
}
