"use client";

import { useState, type CSSProperties } from "react";
import type { LeaderboardEntry, LeaderboardResponse, QuestionTheme } from "@/lib/contracts/types";
import { friendlyError, getLeaderboard } from "@/lib/api";
import { Avatar, Card, EmptyState, ErrorState, ScoreRow, ScreenHeader, Skeleton } from "@/components/ui/Display";
import { Icon } from "@/components/ui/Icon";
import { useAsync, useNowCoarse } from "@/lib/ui/hooks";
import { daysUntil, plural } from "@/lib/ui/format";

const THEMES: Array<{ value: QuestionTheme | "all"; label: string }> = [
  { value: "all", label: "Tout" },
  { value: "style", label: "Style" },
  { value: "humour", label: "Humour" },
  { value: "ambiance", label: "Ambiance" },
  { value: "ambition", label: "Ambition" },
  { value: "entraide", label: "Entraide" },
];

/** Classement : top 3 de la semaine par question, remis à zéro le lundi. Jamais le bas du classement. */
export function LeaderboardScreen() {
  const board = useAsync(() => getLeaderboard(), "board");
  const now = useNowCoarse();
  const [theme, setTheme] = useState<QuestionTheme | "all">("all");
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);

  if (board.error && !board.data) return <ErrorState message={friendlyError(board.error)} onRetry={board.reload} />;

  const data = board.data;
  const days = data && now ? daysUntil(data.resetsAt, now) : null;
  const list = data?.questions.filter((q) => theme === "all" || q.question.theme === theme) ?? [];
  // Par défaut, la première question est dépliée.
  const effectiveOpen = openId === undefined ? list[0]?.question.id : openId;

  return (
    <div>
      <ScreenHeader
        title="Classement"
        subtitle={days === null ? "Top 3 de la semaine" : `Remis à zéro lundi, dans ${days === 0 ? "quelques heures" : `${days} ${plural(days, "jour", "jours")}`}`}
      />

      <div className="fl-scroll-x px-4 pb-3" role="radiogroup" aria-label="Filtrer par thème">
        <div className="flex w-max gap-2">
          {THEMES.map((t) => {
            const active = theme === t.value;
            return (
              <button
                key={t.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  setTheme(t.value);
                  setOpenId(undefined);
                }}
                className={`h-11 rounded-full border px-4 text-[15px] font-medium whitespace-nowrap transition-colors ${
                  active ? "border-transparent bg-accent text-on-accent" : "border-line text-muted hover:text-fg"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {!data ? (
        <LeaderboardSkeleton />
      ) : list.length === 0 ? (
        <EmptyState icon="trophy" title="Le classement se remplit">
          Les premiers résultats de la semaine arrivent dès que ta promo a voté. Reviens vite voir qui domine.
        </EmptyState>
      ) : (
        <div className="space-y-3 px-4 pb-6">
          {list.map((q, i) => (
            <QuestionBoard
              key={q.question.id}
              board={q}
              open={effectiveOpen === q.question.id}
              index={i}
              onToggle={() => setOpenId(effectiveOpen === q.question.id ? null : q.question.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function QuestionBoard({
  board,
  open,
  index,
  onToggle,
}: {
  board: LeaderboardResponse["questions"][number];
  open: boolean;
  index: number;
  onToggle: () => void;
}) {
  const top = board.top3[0];
  const max = Math.max(1, ...board.top3.map((e) => e.flames));
  const panelId = `lb-${board.question.id}`;
  return (
    <Card className="a-rise a-stagger !p-0 overflow-hidden" style={{ "--i": Math.min(index, 6) } as CSSProperties}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex min-h-16 w-full items-start gap-3 px-4 py-4 text-left"
      >
        <h2 className="flex-1 text-[21px] leading-[1.2] text-balance text-fg">{board.question.text}</h2>
        <Icon
          name="chevron-down"
          size={22}
          className={`mt-1 shrink-0 text-muted transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open ? (
        <div id={panelId} className="space-y-2 px-3 pb-3">
          {board.top3.map((e, i) => (
            <ScoreRow
              key={e.userId}
              index={i}
              title={e.displayName}
              value={e.flames}
              max={max}
              className="!shadow-none"
              leading={<RankAvatar entry={e} />}
            />
          ))}
        </div>
      ) : (
        <div id={panelId} className="flex items-center gap-3 border-t border-line px-4 py-3">
          {top && <Avatar name={top.displayName} photoUrl={top.photoUrl} size={32} />}
          <p className="min-w-0 flex-1 truncate text-[15px] text-muted">
            {top ? (
              <>
                En tête : <span className="font-bold text-fg">{top.displayName}</span> · {top.flames} flammes
              </>
            ) : (
              "Pas encore de résultat"
            )}
          </p>
          <button type="button" onClick={onToggle} className="fl-link min-h-11 shrink-0 text-[15px] font-medium">
            Voir la question
          </button>
        </div>
      )}
    </Card>
  );
}

function RankAvatar({ entry }: { entry: LeaderboardEntry }) {
  return (
    <span className="relative shrink-0">
      <Avatar name={entry.displayName} photoUrl={entry.photoUrl} size={40} />
      <span
        aria-label={`Rang ${entry.rank}`}
        className={`absolute -bottom-1 -left-1 flex size-5 items-center justify-center rounded-full border text-[11px] font-bold ${
          entry.rank === 1 ? "border-transparent bg-accent text-on-accent" : "border-line bg-surface text-fg"
        }`}
      >
        {entry.rank}
      </span>
    </span>
  );
}

function LeaderboardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Chargement du classement" className="space-y-3 px-4">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-40 rounded-[18px]" />
      ))}
    </div>
  );
}
