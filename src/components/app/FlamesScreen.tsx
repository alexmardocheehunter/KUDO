"use client";

import { Fragment, useEffect, type CSSProperties } from "react";
import type { Flame } from "@/lib/contracts/types";
import { friendlyError, getFlames, markFlameSeen } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Card, EmptyState, ErrorState, Pill, ScreenHeader, Skeleton } from "@/components/ui/Display";
import { Icon } from "@/components/ui/Icon";
import { useAsync, useInterval, useNowCoarse, useOnVisible } from "@/lib/ui/hooks";
import { plural, timeAgo } from "@/lib/ui/format";
import { useApp } from "./AppProvider";
import { useMe } from "./AppShell";
import { SecureAccountCard } from "./SecureAccountCard";

/** Mes Kudos : compliments reçus, prêts à partager. Aucun indice sur la personne qui a voté, aucun compteur public. */
export function FlamesScreen() {
  const me = useMe();
  const { refreshMe } = useApp();
  const flames = useAsync(() => getFlames(), "flames");
  const { reload } = flames;
  const items = flames.data?.items;
  const unread = flames.data?.unreadCount ?? 0;

  useOnVisible(reload);
  useInterval(reload, 30_000);

  // Les flammes non lues sont marquées « vues » après un court instant à l'écran (le temps de voir « Nouvelle »).
  useEffect(() => {
    if (!items || unread === 0) return;
    const toMark = items.filter((f, i) => (f.seen === undefined ? i < unread : !f.seen)).map((f) => f.id);
    const t = setTimeout(() => {
      Promise.all(toMark.map((id) => markFlameSeen(id).catch(() => {}))).then(() => refreshMe());
    }, 1800);
    return () => clearTimeout(t);
  }, [items, unread, refreshMe]);

  if (flames.error && !items) return <ErrorState message={friendlyError(flames.error)} onRetry={reload} />;

  return (
    <div>
      <ScreenHeader
        title="Mes Kudos"
        subtitle={
          items
            ? items.length > 0
              ? unread > 0
                ? `Tu fais sensation : ${unread} ${plural(unread, "nouveau", "nouveaux")}`
                : `${items.length} ${plural(items.length, "compliment reçu", "compliments reçus")}`
              : "Ils arrivent ici"
            : "Chargement…"
        }
      />
      {!items ? (
        <FlamesSkeleton />
      ) : (
        <div className="space-y-3 px-4 pb-6">
          {items.length === 0 ? (
            <EmptyState
              icon="flame"
              title="Pas encore de Kudo"
              action={
                <Button href="/sondage" variant="primary" size="lg" fullWidth icon="flame">
                  Aller voter
                </Button>
              }
            >
              Quand quelqu&apos;un te choisit, ton Kudo arrive ici. Jamais en direct : par lots, quelques heures après le vote.
            </EmptyState>
          ) : (
            <>
              {items.map((f, i) => (
                <Fragment key={f.id}>
                  <FlameItem flame={f} index={i} isNew={f.seen === undefined ? i < unread : !f.seen} primary={i === 0} />
                  {/* Dès le 1er Kudo : « Sécuriser mon compte » (Google, même compte). */}
                  {i === 0 && me.isAnonymous && <SecureAccountCard />}
                </Fragment>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function FlameItem({ flame, index, isNew, primary }: { flame: Flame; index: number; isNew: boolean; primary: boolean }) {
  const now = useNowCoarse();
  return (
    // Un Kudo qu'on découvre se révèle : la carte se retourne (1000 ms) puis un reflet traverse la couverture (1400 ms). Une seule fois.
    <div className={isNew ? "fl-flip-scene" : undefined}>
    <article
      className={`${isNew ? "a-flip a-shine" : "a-rise"} a-stagger fl-card relative overflow-hidden p-4`}
      style={{ "--i": Math.min(index, 6) } as CSSProperties}
      aria-label={`Kudo : ${flame.question.text}`}
    >
      {isNew && <span aria-hidden="true" className="a-glow pointer-events-none absolute -top-8 -right-8 size-28 rounded-full bg-dot/25 blur-2xl" />}
      <div className="relative flex items-center justify-between">
        {isNew ? (
          <Pill tone="flame">
            <Icon name="flame" size={13} /> Nouveau
          </Pill>
        ) : (
          <Pill>
            <Icon name="flame" size={13} /> Anonyme
          </Pill>
        )}
        <span className="text-[13px] text-muted">{now === 0 ? "" : timeAgo(flame.receivedAt, now)}</span>
      </div>

      <h2 className="relative mt-3 text-[22px] leading-[26px] text-balance text-fg-strong italic">« {flame.question.text} »</h2>

      <p className="relative mt-3 flex items-center gap-2 text-[16px] text-muted">
        <Icon name="user-plus" size={18} className="shrink-0" />
        <span>Choisi(e) par quelqu&apos;un de ta communauté</span>
      </p>

      <div className="relative mt-4">
        <Button
          href={`/flammes/${encodeURIComponent(flame.id)}`}
          variant={primary ? "primary" : "secondary"}
          size="md"
          fullWidth
          icon="share"
        >
          {flame.shared ? "Partager encore" : "Partager"}
        </Button>
      </div>
    </article>
    </div>
  );
}

function FlamesSkeleton() {
  return (
    <div aria-busy="true" aria-label="Chargement des Kudos" className="space-y-3 px-4">
      {[0, 1, 2].map((i) => (
        <Card key={i}>
          <Skeleton className="h-4 w-24" />
          <Skeleton className="mt-4 h-7 w-4/5" />
          <Skeleton className="mt-3 h-4 w-3/5" />
          <Skeleton className="mt-5 h-11 w-full rounded-[var(--r)]" />
        </Card>
      ))}
    </div>
  );
}
