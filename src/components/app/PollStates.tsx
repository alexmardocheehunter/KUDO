"use client";

import Link from "next/link";
import { useEffect } from "react";
import type { InviteInfo, PromoPublic } from "@/lib/contracts/types";
import { promoCounterCardUrl } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Card, EmptyState, ScreenHeader } from "@/components/ui/Display";
import { FlameMark, Icon } from "@/components/ui/Icon";
import { ScoreBar } from "@/components/ui/ScoreBar";
import { useToast } from "@/components/ui/Toast";
import { useAsync, useInterval, useNow } from "@/lib/ui/hooks";
import { formatCountdown, plural, prettyLink } from "@/lib/ui/format";
import { counterShareText, prepareImageFile, shareImageFile } from "@/lib/ui/share";
import { track } from "@/lib/ui/track";
import { NotifBanner } from "./NotifBanner";
import { usePrompts } from "./PromptProvider";
import { SecureAccountCard } from "./SecureAccountCard";
import { useInviteShare } from "./useInviteShare";
import { useMe } from "./AppShell";

/* ───────── Promo sous le seuil : compteur « 17/20 pour ouvrir » ───────── */

export function LockedView({ promo, onPoll }: { promo: PromoPublic; onPoll: () => void }) {
  const toast = useToast();
  const { invite, share: shareInvite, sharing } = useInviteShare();
  useInterval(onPoll, 8000);

  const link = invite ? prettyLink(invite.url) : "flamme.app";
  const url = promoCounterCardUrl({
    promoLabel: promo.label,
    memberCount: promo.memberCount,
    openThreshold: promo.openThreshold,
    inviteLink: link,
  });
  const card = useAsync(() => prepareImageFile(url, "flamme-compteur.png"), url);

  async function onShareCounter() {
    track("share_clicked");
    const text = counterShareText(promo.memberCount, promo.openThreshold, promo.label, invite?.url ?? "");
    const r = await shareImageFile(card.data ?? null, text);
    if (r === "shared" || r === "downloaded") {
      track("share_completed");
      toast(r === "shared" ? "Compteur partagé. Plus que quelques inscrits !" : "Image téléchargée : poste-la en statut", "flame");
    }
  }

  return (
    <div className="a-fade flex min-h-[calc(100dvh-4rem)] flex-col">
      <ScreenHeader title="Ta promo s'ouvre bientôt" subtitle={promo.label} />
      <NotifBanner />
      <div className="flex-1 px-4 pt-2">
        <Card className="relative overflow-hidden px-5 py-7 text-center">
          <span aria-hidden="true" className="a-glow pointer-events-none absolute -top-10 left-1/2 size-48 -translate-x-1/2 rounded-full bg-flame/20 blur-3xl" />
          <div className="relative">
            <span className="a-flicker mx-auto mb-2 inline-block">
              <FlameMark size={56} />
            </span>
            <p key={promo.memberCount} className="a-count-pop fl-tabular font-serif text-[72px] leading-none font-medium text-fg">
              {promo.memberCount}
              <span className="text-muted">/{promo.openThreshold}</span>
            </p>
            <p className="mt-2 text-[17px] text-muted">inscrits pour ouvrir ta promo</p>
            <div className="mx-auto mt-5 max-w-[260px]">
              <ScoreBar value={promo.memberCount} max={promo.openThreshold} className="h-3" label="Inscrits de la promo" />
            </div>
            <p className="mt-4 text-[17px] leading-snug text-fg">
              Plus que <strong className="font-bold">{promo.missing}</strong> {plural(promo.missing, "camarade", "camarades")} et le sondage démarre.
            </p>
          </div>
        </Card>

        {promo.suggestWiden && (
          <Card className="mt-3">
            <p className="text-[15px] leading-snug text-muted">
              Ta promo est restée plus de 7 jours sous le seuil. Demande à ton ambassadeur d&apos;ouvrir le jeu à toute la filière.
            </p>
          </Card>
        )}

        <p className="mt-5 px-1 text-[15px] leading-snug text-muted">
          Poste le compteur en statut : plus vite ta promo est complète, plus vite tu votes et tu reçois des flammes.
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

/* ───────── Pause : compte à rebours + inviter pour débloquer ───────── */

export function PauseView({ resumeAt, invite, onPoll }: { resumeAt: string; invite: InviteInfo; onPoll: () => void }) {
  const me = useMe();
  const { markFirstSessionDone } = usePrompts();
  const { share, sharing } = useInviteShare(invite);
  const now = useNow();

  useEffect(() => {
    markFirstSessionDone();
  }, [markFirstSessionDone]);

  // Reprise automatique à l'heure dite + relecture régulière (un camarade inscrit débloque tout de suite).
  const resumeMs = new Date(resumeAt).getTime();
  useInterval(() => {
    if (Date.now() >= resumeMs) onPoll();
  }, 1000);
  useInterval(onPoll, 10_000);

  const remaining = now === 0 ? null : resumeMs - now;

  return (
    <div className="a-fade flex min-h-[calc(100dvh-4rem)] flex-col">
      <ScreenHeader title="Session terminée" subtitle="Bien joué : 12 flammes distribuées." />
      <NotifBanner />
      <div className="flex-1 space-y-3 px-4 pt-2">
        <Card className="relative overflow-hidden py-7 text-center">
          <span aria-hidden="true" className="a-glow pointer-events-none absolute -top-12 left-1/2 size-44 -translate-x-1/2 rounded-full bg-accent/15 blur-3xl" />
          <p className="fl-label relative">Prochaine session dans</p>
          <p
            className="fl-tabular relative mt-2 font-serif text-[64px] leading-none font-medium text-fg"
            role="timer"
            aria-live="off"
            aria-label={remaining === null ? "Compte à rebours" : `Prochaine session dans ${formatCountdown(remaining)}`}
          >
            {remaining === null ? "--:--" : formatCountdown(remaining)}
          </p>
          <p className="relative mt-3 flex items-center justify-center gap-2 text-[15px] text-muted">
            <Icon name="clock" size={16} /> On te prévient quand c&apos;est reparti
          </p>
        </Card>

        <Card>
          <h2 className="text-[22px] leading-tight text-fg">Débloque la suite tout de suite</h2>
          <p className="mt-1 text-[15px] leading-snug text-muted">
            Chaque camarade qui s&apos;inscrit avec ton lien te débloque une session immédiate.
          </p>
          {invite.joinedCount > 0 && (
            <p className="mt-3 flex items-center gap-2 text-[15px] font-medium text-fg">
              <Icon name="users" size={18} className="text-flame" />
              {invite.joinedCount} {plural(invite.joinedCount, "inscrit", "inscrits")} par ton lien
            </p>
          )}
          <div className="mt-4">
            <Button variant="primary" size="lg" fullWidth icon="user-plus" loading={sharing} onClick={share}>
              Inviter pour débloquer
            </Button>
          </div>
        </Card>

        {me.flamesTotal > 0 && (
          <Link href="/flammes" className="fl-card flex min-h-14 items-center gap-3 px-4 py-3 transition-transform active:scale-[0.99]">
            <span className="flex size-10 items-center justify-center rounded-full bg-flame/15 text-flame">
              <Icon name="flame" size={22} filled />
            </span>
            <span className="flex-1 text-[16px] font-medium text-fg">
              Voir mes flammes{me.flamesUnread > 0 ? ` (${me.flamesUnread} ${plural(me.flamesUnread, "nouvelle", "nouvelles")})` : ""}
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
            Inviter des camarades
          </Button>
        }
      >
        On n&apos;a pas assez de camarades actifs pour te proposer 4 prénoms. Invite-en quelques-uns et reviens dans un instant.
      </EmptyState>
    </div>
  );
}
