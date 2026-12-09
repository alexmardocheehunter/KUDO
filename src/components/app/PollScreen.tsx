"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { Candidate, ReportKind, SessionState } from "@/lib/contracts/types";
import { answer, block, friendlyError, getSession, report, setRelation } from "@/lib/api";
import { Button, IconButton } from "@/components/ui/Button";
import { Avatar, ErrorState, Pill, Skeleton } from "@/components/ui/Display";
import { Icon } from "@/components/ui/Icon";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { useAsync } from "@/lib/ui/hooks";
import { LockedView, NoCandidatesView, PauseView } from "./PollStates";
import { NotifBanner } from "./NotifBanner";

type Active = Extract<SessionState, { status: "active" }>;

const THEME_LABEL: Record<string, string> = {
  style: "Style",
  humour: "Humour",
  ambiance: "Ambiance",
  ambition: "Ambition",
  entraide: "Entraide",
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ───────── Écran de sondage ───────── */

export function PollScreen() {
  const toast = useToast();
  const session = useAsync(() => getSession(), "session");
  const { mutate, reload } = session;
  const state = session.data;
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  /** Relit l'état (sondage figé, promo qui s'ouvre, pause qui se termine) sans vider l'écran. */
  const poll = useCallback(async () => {
    try {
      const next = await getSession();
      const cur = stateRef.current;
      if (cur?.status === "pause" && next.status === "active") toast("C'est reparti ! Nouvelle session débloquée", "flame");
      if (cur?.status === "locked" && next.status === "active") toast("Ta promo est ouverte, à toi de jouer !", "flame");
      mutate(() => next);
    } catch {
      /* réseau coupé : on réessaiera au prochain tour */
    }
  }, [mutate, toast]);

  if (session.error && !state) {
    return <ErrorState message={friendlyError(session.error)} onRetry={reload} />;
  }
  if (!state) return <PollSkeleton />;

  switch (state.status) {
    case "locked":
      return <LockedView promo={state.promo} onPoll={poll} />;
    case "pause":
      return <PauseView resumeAt={state.resumeAt} invite={state.invite} onPoll={poll} />;
    case "no_candidates":
      return <NoCandidatesView promo={state.promo} />;
    case "active":
      return <QuestionView state={state} onState={(next) => mutate(() => next)} onResync={poll} />;
  }
}

function PollSkeleton() {
  return (
    <div aria-busy="true" aria-label="Chargement du sondage" className="px-4 pt-6">
      <Skeleton className="h-2 w-full rounded-full" />
      <Skeleton className="mt-6 h-24 w-full" />
      <div className="mt-6 grid grid-cols-2 gap-3">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[150px] rounded-[20px]" />
        ))}
      </div>
    </div>
  );
}

/* ───────── Question n/12 ───────── */

function QuestionView({
  state,
  onState,
  onResync,
}: {
  state: Active;
  onState: (s: SessionState) => void;
  onResync: () => void;
}) {
  const toast = useToast();
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);
  const [menuFor, setMenuFor] = useState<Candidate | null>(null);
  const [shuffleKey, setShuffleKey] = useState(0);
  const lock = useRef(false);

  const { question, candidates, index, total, sessionId } = state;

  const send = useCallback(
    async (req: { action: "vote"; candidateId: string } | { action: "skip" } | { action: "shuffle" }) => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      try {
        const base = { sessionId, questionId: question.id };
        // Le vote laisse le temps à l'animation (flamme qui s'envole) avant la question suivante.
        const [next] = await Promise.all([
          answer({ ...base, ...req }),
          req.action === "vote" ? sleep(750) : req.action === "skip" ? sleep(120) : Promise.resolve(),
        ]);
        if (req.action === "shuffle") {
          setRemoved([]);
          setShuffleKey((k) => k + 1);
        }
        onState(next);
        setSelected(null);
      } catch (e) {
        setSelected(null);
        toast(friendlyError(e));
        onResync();
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [sessionId, question.id, onState, onResync, toast],
  );

  const choose = (c: Candidate) => {
    if (lock.current || removed.includes(c.userId)) return;
    setSelected(c.userId);
    void send({ action: "vote", candidateId: c.userId });
  };

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] flex-col">
      <div className="px-4 pt-5">
        <div className="flex items-center justify-between">
          <p className="fl-label" aria-live="polite">
            Question {index}/{total}
          </p>
          <Pill>{THEME_LABEL[question.theme] ?? question.theme}</Pill>
        </div>
        <ProgressTicks index={index} total={total} />
      </div>

      {/* La clé relance l'animation d'entrée à chaque nouvelle question. */}
      <div key={`${sessionId}-${index}`} className="a-slide flex flex-1 flex-col">
        <h1 className="px-4 pt-5 pb-5 text-[30px] leading-[1.15] text-balance text-fg">{question.text}</h1>

        <div key={shuffleKey} className="grid grid-cols-2 gap-3 px-4" role="group" aria-label="Choisis un prénom">
          {candidates.map((c, i) => (
            <CandidateCard
              key={c.userId}
              candidate={c}
              index={i}
              state={removed.includes(c.userId) ? "removed" : selected === c.userId ? "selected" : selected ? "faded" : "idle"}
              disabled={busy}
              onChoose={() => choose(c)}
              onMenu={() => setMenuFor(c)}
            />
          ))}
        </div>

        <div className="mt-auto px-4 pt-6 pb-5">
          <NotifBanner />
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Button
              variant="secondary"
              size="md"
              icon="shuffle"
              disabled={busy || !state.shuffleAvailable}
              onClick={() => void send({ action: "shuffle" })}
              aria-label={state.shuffleAvailable ? "Mélanger les prénoms" : "Prénoms déjà mélangés pour cette question"}
            >
              {state.shuffleAvailable ? "Mélanger" : "Mélangé"}
            </Button>
            <Button variant="secondary" size="md" icon="skip" disabled={busy} onClick={() => void send({ action: "skip" })}>
              Passer
            </Button>
          </div>
        </div>
      </div>

      <CandidateSheet
        candidate={menuFor}
        onClose={() => setMenuFor(null)}
        onRemoved={(id) => setRemoved((r) => (r.includes(id) ? r : [...r, id]))}
      />
    </div>
  );
}

function ProgressTicks({ index, total }: { index: number; total: number }) {
  return (
    <div
      role="progressbar"
      aria-label={`Question ${index} sur ${total}`}
      aria-valuemin={1}
      aria-valuemax={total}
      aria-valuenow={index}
      className="mt-3 flex gap-1"
    >
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${
            i + 1 < index ? "bg-flame" : i + 1 === index ? "bg-fg" : "bg-track"
          }`}
        />
      ))}
    </div>
  );
}

/* ───────── Carte d'un prénom ───────── */

function CandidateCard({
  candidate,
  index,
  state,
  disabled,
  onChoose,
  onMenu,
}: {
  candidate: Candidate;
  index: number;
  state: "idle" | "selected" | "faded" | "removed";
  disabled: boolean;
  onChoose: () => void;
  onMenu: () => void;
}) {
  if (state === "removed") {
    return (
      <div className="a-fade flex min-h-[150px] flex-col items-center justify-center rounded-[20px] border border-dashed border-line px-3 text-center text-[14px] text-muted">
        <Icon name="check" size={20} className="mb-1" />
        Plus dans tes tirages
      </div>
    );
  }
  return (
    <div className="a-pop a-stagger relative" style={{ "--i": index } as CSSProperties}>
      <button
        type="button"
        onClick={onChoose}
        disabled={disabled}
        aria-label={`Choisir ${candidate.displayName}${candidate.classNickname ? `, surnommé ${candidate.classNickname}` : ""}`}
        className={`fl-card relative flex min-h-[150px] w-full flex-col items-center justify-center overflow-hidden px-2 pt-4 pb-3 text-center transition-[opacity,border-color,background-color] duration-200 active:scale-[0.98] ${
          state === "selected" ? "a-choose !border-accent bg-accent/10" : ""
        } ${state === "faded" ? "opacity-40" : ""}`}
      >
        <Avatar name={candidate.displayName} photoUrl={candidate.photoUrl} size={68} />
        <span className="mt-2.5 max-w-full truncate text-[17px] leading-tight font-bold text-fg">{candidate.displayName}</span>
        <span className="mt-0.5 h-[18px] max-w-full truncate text-[13px] leading-[18px] text-muted">
          {candidate.classNickname ? `« ${candidate.classNickname} »` : ""}
        </span>
        {state === "selected" && (
          <span aria-hidden="true" className="a-fly pointer-events-none absolute top-1/2 left-1/2 -ml-5 -mt-5 text-flame">
            <Icon name="flame" size={40} filled />
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={onMenu}
        disabled={disabled}
        aria-label={`Options pour ${candidate.displayName} : je connais, je ne connais pas, signaler`}
        className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-full text-muted active:text-fg"
      >
        <Icon name="more" size={20} />
      </button>
    </div>
  );
}

/* ───────── Je connais / Je ne connais pas / Signaler / Bloquer ───────── */

const REPORTS: Array<{ kind: ReportKind; label: string }> = [
  { kind: "not_in_promo", label: "Cette personne n'est pas de ma promo" },
  { kind: "fake_profile", label: "Faux profil" },
  // La vraie personne peut réclamer son nom (SPEC : usurpation) : signalement traité en priorité côté modération.
  { kind: "claim_name", label: "Ce profil utilise mon nom, ce n'est pas moi" },
  { kind: "inappropriate_photo", label: "Photo inappropriée" },
];

function CandidateSheet({
  candidate,
  onClose,
  onRemoved,
}: {
  candidate: Candidate | null;
  onClose: () => void;
  onRemoved: (id: string) => void;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<"menu" | "report">("menu");
  const [busy, setBusy] = useState(false);

  const close = () => {
    setMode("menu");
    onClose();
  };

  async function run(fn: () => Promise<void>, okMessage: string, removeAfter = false) {
    if (!candidate) return;
    setBusy(true);
    try {
      await fn();
      toast(okMessage);
      if (removeAfter) onRemoved(candidate.userId);
      close();
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={!!candidate} onClose={close} variant="bottom" label={candidate ? `Options pour ${candidate.displayName}` : "Options"}>
      {candidate && (
        <div className="px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center gap-3">
            <Avatar name={candidate.displayName} photoUrl={candidate.photoUrl} size={52} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[20px] font-bold text-fg">{candidate.displayName}</p>
              {candidate.classNickname && <p className="truncate text-[14px] text-muted">« {candidate.classNickname} »</p>}
            </div>
            <IconButton icon="x" label="Fermer" onClick={close} />
          </div>

          {mode === "menu" ? (
            <div className="mt-5 space-y-2">
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                icon="check"
                disabled={busy}
                onClick={() => run(() => setRelation(candidate.userId, "know"), "Noté ! On te la proposera plus souvent.")}
              >
                Je connais
              </Button>
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                icon="ban"
                disabled={busy}
                onClick={() => run(() => setRelation(candidate.userId, "unknown"), "OK, on ne te la proposera plus.", true)}
              >
                Je ne connais pas
              </Button>
              <Button variant="ghost" size="md" fullWidth icon="flag" onClick={() => setMode("report")}>
                Signaler ou bloquer
              </Button>
            </div>
          ) : (
            <div className="mt-5 space-y-2">
              <p className="fl-label mb-1">Pourquoi ?</p>
              {REPORTS.map((r) => (
                <Button
                  key={r.kind}
                  variant="secondary"
                  size="md"
                  fullWidth
                  disabled={busy}
                  onClick={() => run(() => report(r.kind, candidate.userId), "Merci, on s'en occupe.", true)}
                >
                  {r.label}
                </Button>
              ))}
              <Button
                variant="danger"
                size="md"
                fullWidth
                icon="ban"
                disabled={busy}
                onClick={() => run(() => block(candidate.userId), "Bloquée : tu ne la verras plus.", true)}
              >
                Bloquer cette personne
              </Button>
              <Button variant="ghost" size="md" fullWidth onClick={() => setMode("menu")}>
                Retour
              </Button>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
