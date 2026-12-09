"use client";

import { useState } from "react";
import type { FunnelEvent, Kpis } from "@/lib/contracts/types";
import { friendlyError } from "@/lib/api";
import { adminKpis } from "@/lib/api/admin";
import { Card, ErrorState, Pill, ScoreBar, SectionLabel, Skeleton } from "@/components/ui/Display";
import { Segmented } from "@/components/ui/Form";
import { useAsync } from "@/lib/ui/hooks";
import { percent } from "@/lib/ui/format";
import { AdminOnly, AdminTitle } from "./AdminShell";

type Status = "ok" | "mid" | "stop";

interface KpiDef {
  key: "promosOpen" | "sharersRate" | "newViaSharedLinkRate" | "d7Retention" | "viralCoefficient" | "medianSecondsClickToFirstVote";
  label: string;
  hint: string;
  lowerIsBetter?: boolean;
  fmt: (v: number) => string;
}

const KPI_DEFS: KpiDef[] = [
  { key: "promosOpen", label: "Promos ouvertes", hint: "Promos qui ont atteint le seuil d'ouverture.", fmt: (v) => String(Math.round(v)) },
  { key: "sharersRate", label: "Joueurs qui partagent", hint: "Part des joueurs qui partagent une carte ou leur lien.", fmt: percent },
  { key: "newViaSharedLinkRate", label: "Arrivées par un lien partagé", hint: "Part des nouveaux inscrits venus d'un lien d'un camarade.", fmt: percent },
  { key: "d7Retention", label: "Retour à 7 jours", hint: "Part des inscrits qui reviennent une semaine plus tard.", fmt: percent },
  { key: "viralCoefficient", label: "Coefficient viral", hint: "Nouveaux inscrits amenés en moyenne par chaque joueur.", fmt: (v) => v.toFixed(2).replace(".", ",") },
  {
    key: "medianSecondsClickToFirstVote",
    label: "Du clic au premier vote",
    hint: "Délai médian entre l'ouverture du lien et le premier choix.",
    lowerIsBetter: true,
    fmt: (v) => `${Math.round(v)} s`,
  },
];

const STATUS_TEXT: Record<Status, string> = { ok: "Objectif atteint", mid: "En route", stop: "Sous le seuil d'arrêt" };
const STATUS_TONE = { ok: "success", mid: "default", stop: "danger" } as const;

function kpiStatus(k: Kpis, d: KpiDef): { status: Status; value: number; target: number; stop: number } {
  const raw = k[d.key] as { value: number; target: number; stopBelow?: number; stopAbove?: number };
  const value = raw.value;
  if (d.lowerIsBetter) {
    const stop = raw.stopAbove ?? raw.target * 3;
    return { status: value <= raw.target ? "ok" : value > stop ? "stop" : "mid", value, target: raw.target, stop };
  }
  const stop = raw.stopBelow ?? 0;
  return { status: value >= raw.target ? "ok" : value < stop ? "stop" : "mid", value, target: raw.target, stop };
}

function KpiCard({ k, def }: { k: Kpis; def: KpiDef }) {
  const { status, value, target, stop } = kpiStatus(k, def);
  const barValue = def.lowerIsBetter ? Math.min(1, target / Math.max(value, 1)) : Math.min(1, value / target);
  return (
    <Card className="flex flex-col">
      <div className="flex items-start justify-between gap-2">
        <h3 className="!font-sans text-[15px] leading-snug font-medium text-fg">{def.label}</h3>
        <Pill tone={STATUS_TONE[status]} className="shrink-0">
          {STATUS_TEXT[status]}
        </Pill>
      </div>
      <p className="fl-tabular mt-3 font-serif text-[44px] leading-none text-fg">{def.fmt(value)}</p>
      <div className="mt-4">
        <ScoreBar value={barValue} max={1} className="h-2" label={`${def.label} : ${def.fmt(value)} pour un objectif de ${def.fmt(target)}`} />
      </div>
      <p className="mt-2 text-[13px] text-muted">
        Objectif {def.lowerIsBetter ? "≤ " : ""}
        {def.fmt(target)} · Arrêt {def.lowerIsBetter ? "au-delà de" : "sous"} {def.fmt(stop)}
      </p>
      <p className="mt-1 text-[13px] leading-snug text-muted">{def.hint}</p>
    </Card>
  );
}

const FUNNEL_LABELS: Array<{ key: FunnelEvent; label: string }> = [
  { key: "invite_click", label: "Lien ouvert" },
  { key: "join", label: "Inscrits" },
  { key: "first_vote", label: "Premier vote" },
  { key: "install_prompt_shown", label: "Installation proposée" },
  { key: "install_accepted", label: "Installation acceptée" },
  { key: "notif_prompt_shown", label: "Notifs proposées" },
  { key: "notif_accepted", label: "Notifs acceptées" },
  { key: "share_clicked", label: "Partage ouvert" },
  { key: "share_completed", label: "Partage terminé" },
  { key: "account_secured", label: "Compte sécurisé" },
  { key: "return_d7", label: "Retour à 7 jours" },
];

function Funnel({ funnel }: { funnel: Record<FunnelEvent, number> }) {
  const top = Math.max(1, ...FUNNEL_LABELS.map((f) => funnel[f.key] ?? 0));
  const clicks = funnel.invite_click || 0;
  return (
    <Card className="!p-0">
      <ul className="divide-y divide-line">
        {FUNNEL_LABELS.map((f) => {
          const n = funnel[f.key] ?? 0;
          const rate = clicks > 0 ? n / clicks : 0;
          return (
            <li key={f.key} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 px-4 py-3 md:grid-cols-[200px_1fr_120px]">
              <span className="text-[15px] text-fg">{f.label}</span>
              <span className="fl-tabular text-right text-[15px] font-bold text-fg md:order-3">
                {n.toLocaleString("fr-FR")}
                <span className="ml-2 text-[13px] font-normal text-muted">{percent(rate)}</span>
              </span>
              <div className="col-span-2 md:order-2 md:col-span-1">
                <ScoreBar value={n} max={top} className="h-2" />
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

const WINDOWS = [
  { value: 7, label: "7 jours" },
  { value: 28, label: "28 jours" },
  { value: 90, label: "90 jours" },
];

export function Dashboard() {
  const [days, setDays] = useState(28);
  const kpis = useAsync(() => adminKpis(days), `kpis-${days}`);

  return (
    <AdminOnly>
      <AdminTitle
        title="Tableau de bord"
        subtitle="Six indicateurs pour décider si le pilote continue, et l'entonnoir de l'ouverture du lien jusqu'au retour à 7 jours."
        action={<Segmented<number> label="Période" size="sm" value={days} onChange={setDays} options={WINDOWS} />}
      />

      {kpis.error && !kpis.data ? (
        <ErrorState message={friendlyError(kpis.error)} onRetry={kpis.reload} />
      ) : !kpis.data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Chargement">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-52 rounded-[18px]" />
          ))}
        </div>
      ) : (
        <div className={kpis.refreshing ? "opacity-60 transition-opacity" : "transition-opacity"}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {KPI_DEFS.map((d) => (
              <KpiCard key={d.key} k={kpis.data!} def={d} />
            ))}
          </div>

          <SectionLabel className="mt-10 mb-3 px-1">Entonnoir · {kpis.data.windowDays} derniers jours</SectionLabel>
          <Funnel funnel={kpis.data.funnel} />

          {kpis.data.sampleSizes && (
            <p className="mt-4 px-1 text-[13px] leading-relaxed text-muted">
              Échantillons :{" "}
              {Object.entries(kpis.data.sampleSizes)
                .map(([k, v]) => `${k} ${v.toLocaleString("fr-FR")}`)
                .join(" · ")}
              . Sous 30 personnes, les pourcentages bougent beaucoup : à lire avec prudence.
            </p>
          )}
        </div>
      )}
    </AdminOnly>
  );
}
