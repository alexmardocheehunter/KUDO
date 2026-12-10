"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { Candidate, ReportKind, SessionState } from "@/lib/contracts/types";
import { answer, block, friendlyError, getSession, isApiError, report, setRelation } from "@/lib/api";
import { Button, IconButton } from "@/components/ui/Button";
import { Avatar, ErrorState, Pill, Skeleton } from "@/components/ui/Display";
import { Icon } from "@/components/ui/Icon";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { useAsync } from "@/lib/ui/hooks";
import { prefersReducedMotion } from "@/lib/ui/motion";
import { memberStatus } from "@/lib/ui/member";
import { LockedView, MemberStateView, NoCandidatesView, PauseView } from "./PollStates";
import { NotifBanner } from "./NotifBanner";
import { useMe } from "./AppShell";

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

/** Profil en vérification (24 h) ou retiré : on affiche l'état, sans appeler le sondage (le serveur reste l'autorité). */
export function PollScreen() {
  const me = useMe();
  const status = memberStatus(me);
  if (status.state !== "active") return <MemberStateView status={status} />;
  return <PollContent />;
}

function PollContent() {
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
      if (cur?.status === "pause" && next.status === "active") toast("C'est reparti ! Une nouvelle session est disponible", "flame");
      if (cur?.status === "locked" && next.status === "active") toast("Ta communauté est ouverte, à toi de jouer !", "flame");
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
      <div className="mt-6 flex flex-col gap-2.5">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-14 rounded-[var(--r)]" />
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
  /** Sortie de la question (350 ms) : elle part à gauche, la suivante arrive par la droite. */
  const [leaving, setLeaving] = useState(false);
  const lock = useRef(false);

  const { question, candidates, index, total, sessionId } = state;

  const send = useCallback(
    async (req: { action: "vote"; candidateId: string } | { action: "skip" } | { action: "shuffle" }) => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      try {
        const base = { sessionId, questionId: question.id };
        // Le vote laisse le temps au remplissage de l'option et au point qui s'allume (ondes) avant la question suivante.
        const reduced = prefersReducedMotion();
        const [next] = await Promise.all([
          answer({ ...base, ...req }),
          req.action === "vote" ? sleep(reduced ? 300 : 620) : req.action === "skip" ? sleep(120) : Promise.resolve(),
        ]);
        if (req.action === "shuffle") {
          setRemoved([]);
          setShuffleKey((k) => k + 1);
        } else if (!reduced) {
          setLeaving(true);
          await sleep(350);
        }
        onState(next);
        setLeaving(false);
        setSelected(null);
      } catch (e) {
        setSelected(null);
        setLeaving(false);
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
    // Retour tactile léger quand l'appareil le permet (jamais obligatoire).
    if (typeof navigator !== "undefined" && "vibrate" in navigator && !prefersReducedMotion()) navigator.vibrate(12);
    void send({ action: "vote", candidateId: c.userId });
  };

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] flex-col">
      <div className="px-4 pt-5">
        <div className="flex items-center justify-between">
          <p className="fl-label" aria-live="polite">
            Question {index}/{total}
          </p>
          {selected ? (
            <Pill tone="success">
              <Icon name="check" size={13} /> Vote enregistré
            </Pill>
          ) : (
            <Pill>{THEME_LABEL[question.theme] ?? question.theme}</Pill>
          )}
        </div>
        <ProgressTicks index={index} total={total} />
      </div>

      {/* La clé relance l'animation d'entrée à chaque nouvelle question. */}
      <div key={`${sessionId}-${index}`} className={`${leaving ? "a-q-out" : "a-q-in"} flex flex-1 flex-col`}>
        <h1 className="px-4 pt-6 pb-5 text-[28px] leading-[32px] text-balance text-fg-strong">{question.text}</h1>

        <div key={shuffleKey} className="flex flex-col gap-2.5 px-4" role="group" aria-label="Choisis un prénom">
          {candidates.map((c, i) => (
            <CandidateRow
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
      className="mt-3 flex gap-1.5"
    >
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={`h-1.5 flex-1 rounded-full transition-colors duration-[320ms] ${
            i + 1 < index ? "bg-ink" : i + 1 === index ? "bg-acc" : "bg-track"
          }`}
        />
      ))}
    </div>
  );
}

/* ───────── Option : une ligne par prénom (remplissage de gauche à droite, coche qui rebondit, ondes au vote) ───────── */

function CandidateRow({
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
      <div className="a-fade flex h-14 items-center gap-2 rounded-[var(--r)] border border-dashed border-line px-4 text-[15px] text-muted">
        <Icon name="check" size={18} />
        Plus dans tes tirages
      </div>
    );
  }
  return (
    <div className="a-rise a-stagger relative flex items-center gap-2" style={{ "--i": index } as CSSProperties}>
      <button
        type="button"
        onClick={onChoose}
        disabled={disabled}
        aria-pressed={state === "selected"}
        aria-label={`Choisir ${candidate.displayName}`}
        className={`fl-opt flex h-14 min-w-0 flex-1 items-center gap-3 rounded-[var(--r)] px-3.5 text-left text-[17px] text-fg-strong ${
          state === "faded" ? "opacity-50" : ""
        }`}
      >
        <Avatar name={candidate.displayName} photoUrl={candidate.photoUrl} size={40} />
        <span className="min-w-0 flex-1 truncate">{candidate.displayName}</span>
        <span aria-hidden="true" className="fl-opt-chk flex size-6 shrink-0 items-center justify-center rounded-full bg-acc text-white">
          <Icon name="check" size={14} strokeWidth={2.8} />
        </span>
      </button>
      {/* Vote confirmé : le point s'allume au niveau de la coche et 3 ondes concentriques s'en échappent (une seule fois). */}
      {state === "selected" && (
        <span aria-hidden="true" className="pointer-events-none absolute top-1/2 -mt-[60px]" style={{ right: 18 }}>
          <span className="fl-burst go block">
            <i className="wv" />
            <i className="wv" />
            <i className="wv" />
          </span>
        </span>
      )}
      <button
        type="button"
        onClick={onMenu}
        disabled={disabled}
        aria-label={`Options pour ${candidate.displayName} : je connais, je ne connais pas, signaler`}
        className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:text-fg active:text-fg"
      >
        <Icon name="more" size={20} />
      </button>
    </div>
  );
}

/* ───────── Je connais / Je ne connais pas / Signaler / Bloquer ───────── */

/** Motifs prédéfinis uniquement (aucun texte libre). Les deux premiers comptent pour la mise en vérification ; le serveur décide. */
const REPORTS: Array<{ kind: ReportKind; label: string }> = [
  { kind: "not_in_promo", label: "Cette personne n'est pas de ma communauté" },
  { kind: "fake_profile", label: "Faux profil" },
  { kind: "inappropriate_photo", label: "Photo inappropriée" },
  // La vraie personne peut réclamer son nom (usurpation) : motif enregistré et lu par l'équipe.
  { kind: "claim_name", label: "Ce profil utilise mon nom, ce n'est pas moi" },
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

  async function run(fn: () => Promise<void>, okMessage: string, removeAfter = false, limitMessage?: string) {
    if (!candidate) return;
    setBusy(true);
    try {
      await fn();
      toast(okMessage);
      if (removeAfter) onRemoved(candidate.userId);
      close();
    } catch (e) {
      toast(limitMessage && isApiError(e) && e.code === "rate_limited" ? limitMessage : friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={!!candidate} onClose={close} variant="bottom" label={candidate ? `Options pour ${candidate.displayName}` : "Options"}>
      {candidate && (
        <div className="px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center gap-3">
            <Avatar name={candidate.displayName} photoUrl={candidate.photoUrl} size={64} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[20px] font-bold text-fg">{candidate.displayName}</p>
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
                onClick={() => run(() => setRelation(candidate.userId, "know"), "Noté ! On te proposera cette personne plus souvent.")}
              >
                Je connais
              </Button>
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                icon="ban"
                disabled={busy}
                onClick={() => run(() => setRelation(candidate.userId, "unknown"), "OK, on ne te proposera plus cette personne.", true)}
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
                  onClick={() =>
                    run(
                      () => report(r.kind, candidate.userId),
                      "Merci, ton signalement est enregistré.",
                      true,
                      "Tu as atteint la limite de 3 signalements par 24 h. Réessaie plus tard.",
                    )
                  }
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
                onClick={() => run(() => block(candidate.userId), "Bloqué(e) : tu ne verras plus cette personne.", true)}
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
