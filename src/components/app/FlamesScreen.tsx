"use client";

import Link from "next/link";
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
import { usePrompts } from "./PromptProvider";
import { SecureAccountCard } from "./SecureAccountCard";

/** Mes flammes : compliments reçus avec leur indice (jamais le nom du votant), prêts à partager. */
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
        title="Mes flammes"
        subtitle={
          items ? (items.length > 0 ? `${items.length} ${plural(items.length, "compliment reçu", "compliments reçus")}` : "Elles arrivent ici") : "Chargement…"
        }
      />
      {!items ? (
        <FlamesSkeleton />
      ) : (
        <div className="space-y-3 px-4 pb-6">
          {items.length === 0 ? (
            <EmptyState
              icon="flame"
              title="Pas encore de flamme"
              action={
                <Button href="/sondage" variant="primary" size="lg" fullWidth icon="flame">
                  Aller voter
                </Button>
              }
            >
              Quand quelqu&apos;un te choisit, ta flamme arrive ici. Jamais en direct : par lots, quelques heures après le vote.
            </EmptyState>
          ) : (
            <>
              {items.map((f, i) => (
                <Fragment key={f.id}>
                  <FlameItem flame={f} index={i} isNew={f.seen === undefined ? i < unread : !f.seen} primary={i === 0} />
                  {/* Dès la 1re flamme : « Ne perds pas tes flammes » (Google) puis l'invitation à ajouter une photo. */}
                  {i === 0 && (
                    <>
                      {me.isAnonymous && <SecureAccountCard />}
                      {!me.photoUrl && (
                        <Link href="/reglages" className="fl-card flex min-h-14 items-center gap-3 px-4 py-3">
                          <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-line text-muted">
                            <Icon name="camera" size={20} />
                          </span>
                          <span className="flex-1 text-[15px] leading-snug text-fg">
                            <strong className="font-bold">Avec une photo, on te choisit plus.</strong> Ajoute la tienne.
                          </span>
                          <Icon name="chevron-right" size={20} className="text-muted" />
                        </Link>
                      )}
                    </>
                  )}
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
  const { openNotifs } = usePrompts();
  return (
    <article
      className="a-arrive a-stagger fl-card relative overflow-hidden p-4"
      style={{ "--i": Math.min(index, 6) } as CSSProperties}
      aria-label={`Flamme : ${flame.question.text}`}
    >
      {isNew && <span aria-hidden="true" className="a-glow pointer-events-none absolute -top-8 -right-8 size-28 rounded-full bg-flame/25 blur-2xl" />}
      <div className="relative flex items-center justify-between">
        {isNew ? (
          <Pill tone="flame">
            <Icon name="flame" size={13} filled className="text-flame" /> Nouvelle
          </Pill>
        ) : (
          <span className="flex items-center gap-1.5 text-[13px] text-muted">
            <Icon name="flame" size={14} filled className="text-flame" /> Flamme
          </span>
        )}
        <span className="text-[13px] text-muted">{now === 0 ? "" : timeAgo(flame.receivedAt, now)}</span>
      </div>

      <h2 className="relative mt-3 text-[23px] leading-[1.2] text-balance text-fg">« {flame.question.text} »</h2>

      {flame.hintLocked ? (
        <button
          type="button"
          onClick={openNotifs}
          className="relative mt-3 flex min-h-11 w-full items-center gap-2 rounded-full border border-dashed border-line px-4 text-left text-[15px] text-muted"
        >
          <Icon name="lock" size={16} /> Indice caché. Active les notifs pour le voir
        </button>
      ) : (
        <p className="relative mt-3 flex items-center gap-2 text-[16px] text-muted">
          <Icon name="user-plus" size={18} className="shrink-0" />
          <span>
            Choisi(e) par <span className="font-medium text-fg">{flame.hint ?? "quelqu'un de ta promo"}</span>
          </span>
        </p>
      )}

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
  );
}

function FlamesSkeleton() {
  return (
    <div aria-busy="true" aria-label="Chargement des flammes" className="space-y-3 px-4">
      {[0, 1, 2].map((i) => (
        <Card key={i}>
          <Skeleton className="h-4 w-24" />
          <Skeleton className="mt-4 h-7 w-4/5" />
          <Skeleton className="mt-3 h-4 w-3/5" />
          <Skeleton className="mt-5 h-11 w-full rounded-full" />
        </Card>
      ))}
    </div>
  );
}
