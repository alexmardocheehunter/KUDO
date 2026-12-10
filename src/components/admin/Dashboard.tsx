"use client";

import { useState, type ReactNode } from "react";
import type { FunnelEvent, GrowthBreakdown, Kpis, RetentionRate } from "@/lib/contracts/types";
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
  { key: "promosOpen", label: "Communautés ouvertes", hint: "Communautés qui ont atteint le seuil d'ouverture.", fmt: (v) => String(Math.round(v)) },
  {
    key: "medianSecondsClickToFirstVote",
    label: "Du clic au premier vote",
    hint: "Délai médian entre l'ouverture du lien et le premier choix.",
    lowerIsBetter: true,
    fmt: (v) => `${Math.round(v)} s`,
  },
];

/** Anciens indicateurs (v1), conservés dans le contrat : repliés, car le partage n'est plus présenté comme une preuve de diffusion. */
const LEGACY_DEFS: KpiDef[] = [
  { key: "sharersRate", label: "Joueurs qui partagent", hint: "Mesuré à partir des clics de partage : une intention, pas une preuve.", fmt: percent },
  { key: "newViaSharedLinkRate", label: "Arrivées par un lien partagé", hint: "Part des nouveaux inscrits venus d'un lien.", fmt: percent },
  { key: "d7Retention", label: "Retour à 7 jours (ancien calcul)", hint: "Remplacé par la rétention stricte ci-dessus.", fmt: percent },
  { key: "viralCoefficient", label: "Coefficient viral", hint: "Nouveaux inscrits amenés en moyenne par chaque joueur.", fmt: (v) => v.toFixed(2).replace(".", ",") },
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

/** Étapes affichées (l'ordre suit le parcours). `base` = étape de référence du pourcentage. */
const FUNNEL_LABELS: Array<{ key: FunnelEvent; label: string; base: FunnelEvent; note?: string }> = [
  { key: "referral_visit", label: "Visites via un lien", base: "referral_visit" },
  { key: "signup_attributed", label: "Inscriptions attribuées à un lien", base: "referral_visit" },
  { key: "join", label: "Inscrits", base: "referral_visit" },
  { key: "first_vote", label: "Premier vote", base: "join" },
  { key: "session_completed", label: "1re session terminée", base: "join" },
  { key: "referral_qualified", label: "Nouveaux utilisateurs activés", base: "join" },
  { key: "install_prompt_shown", label: "Installation proposée", base: "join" },
  { key: "install_accepted", label: "Installation acceptée", base: "join" },
  { key: "notif_prompt_shown", label: "Notifications proposées", base: "join" },
  { key: "notif_accepted", label: "Notifications activées", base: "join" },
  { key: "share_intent", label: "Clics de partage", base: "join", note: "Une intention, pas une preuve de diffusion." },
  { key: "account_secured", label: "Compte sécurisé", base: "join" },
  { key: "landing_view", label: "Visites de la page publique", base: "landing_view" },
  { key: "public_qr_open", label: "Ouvertures du QR Code public", base: "landing_view" },
  { key: "promo_join_intent", label: "Clics pour rejoindre une promotion", base: "landing_view" },
  { key: "promo_create_intent", label: "Clics pour créer une promotion", base: "landing_view" },
  { key: "promo_request_started", label: "Formulaires commencés", base: "promo_create_intent" },
  { key: "promo_request_submitted", label: "Demandes envoyées", base: "promo_request_started" },
  { key: "promo_request_accepted", label: "Demandes acceptées", base: "promo_request_submitted" },
  { key: "promo_request_rejected", label: "Demandes refusées", base: "promo_request_submitted" },
  { key: "promo_opened", label: "Promotions ouvertes", base: "join" },
];

function Funnel({ funnel }: { funnel: Record<FunnelEvent, number> }) {
  const top = Math.max(1, ...FUNNEL_LABELS.map((f) => funnel[f.key] ?? 0));
  return (
    <Card className="!p-0">
      <ul className="divide-y divide-line">
        {FUNNEL_LABELS.map((f) => {
          const n = funnel[f.key] ?? 0;
          const base = funnel[f.base] || 0;
          const rate = base > 0 ? n / base : 0;
          return (
            <li key={f.key} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 px-4 py-3 md:grid-cols-[240px_1fr_130px]">
              <span className="text-[15px] text-fg">
                {f.label}
                {f.note && <span className="block text-[12px] leading-snug text-muted">{f.note}</span>}
              </span>
              <span className="fl-tabular text-right text-[15px] font-bold text-fg md:order-3">
                {n.toLocaleString("fr-FR")}
                <span className="ml-2 text-[13px] font-normal text-muted">{f.key === f.base ? "" : percent(rate)}</span>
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

/* ───────── Croissance (liens personnels / communauté) et rétention ───────── */

function BreakdownCard({ title, note, b }: { title: string; note: string; b: GrowthBreakdown }) {
  return (
    <Card>
      <h3 className="!font-sans text-[15px] leading-snug font-medium text-fg">{title}</h3>
      <p className="mt-0.5 text-[13px] leading-snug text-muted">{note}</p>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        {[
          ["Visites", b.visits],
          ["Inscrits", b.signupsAttributed],
          ["Activés", b.activated],
        ].map(([label, n]) => (
          <div key={label as string}>
            <dd className="fl-tabular font-serif text-[30px] leading-none text-fg">{(n as number).toLocaleString("fr-FR")}</dd>
            <dt className="mt-1 text-[12px] text-muted">{label as string}</dt>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function Growth({ k }: { k: Kpis }) {
  const g = k.growth;
  if (!g) return <Notice>Le serveur n&apos;a pas encore fourni les indicateurs de croissance.</Notice>;
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Card className="flex flex-col">
        <h3 className="!font-sans text-[15px] leading-snug font-medium text-fg">Nouveaux utilisateurs activés / utilisateurs actifs</h3>
        <p className="fl-tabular mt-3 font-serif text-[44px] leading-none text-fg">{percent(g.activationRate)}</p>
        <div className="mt-4">
          <ScoreBar value={Math.min(1, g.activationRate)} max={1} className="h-2" label={`Croissance : ${percent(g.activationRate)}`} />
        </div>
        <p className="mt-2 text-[13px] leading-snug text-muted">
          {g.activatedReferrals.toLocaleString("fr-FR")} activé{g.activatedReferrals > 1 ? "s" : ""} pour {g.activeUsers.toLocaleString("fr-FR")} actif
          {g.activeUsers > 1 ? "s" : ""}. Un utilisateur est activé quand son inscription est attribuée à un lien et qu&apos;il termine sa première session.
        </p>
      </Card>
      <BreakdownCard title="Liens personnels" note="Le lien d'un membre, partagé à ses proches." b={g.personal} />
      <BreakdownCard title="Lien de communauté" note="Le lien de la communauté (ambassadeur, équipe)." b={g.community} />
    </div>
  );
}

function RetentionCard({ title, note, r }: { title: string; note: string; r: RetentionRate }) {
  return (
    <Card className="flex flex-col">
      <h3 className="!font-sans text-[15px] leading-snug font-medium text-fg">{title}</h3>
      <p className="fl-tabular mt-3 font-serif text-[44px] leading-none text-fg">{r.cohort > 0 ? percent(r.rate) : "–"}</p>
      <div className="mt-4">
        <ScoreBar value={Math.min(1, r.rate)} max={1} className="h-2" label={`${title} : ${percent(r.rate)}`} />
      </div>
      <p className="mt-2 text-[13px] leading-snug text-muted">
        Cohorte : {r.cohort.toLocaleString("fr-FR")} inscrit{r.cohort > 1 ? "s" : ""}, dont {r.retained.toLocaleString("fr-FR")} revenu{r.retained > 1 ? "s" : ""}. {note}
      </p>
    </Card>
  );
}

function Retention({ k }: { k: Kpis }) {
  const r = k.retention;
  if (!r) return <Notice>Le serveur n&apos;a pas encore fourni la rétention.</Notice>;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <RetentionCard title="D7 strict" note="Au moins une action exactement le 7e jour après l'inscription." r={r.d7Strict} />
      <RetentionCard title="D7 à D13" note="Au moins une action entre le 7e et le 13e jour inclus." r={r.d7to13} />
    </div>
  );
}

function Acquisition({ k }: { k: Kpis }) {
  const a = k.acquisition;
  if (!a) return <Notice>Le serveur n&apos;a pas encore fourni les indicateurs d&apos;acquisition.</Notice>;
  const rows = [
    ["Visites de la page découverte", a.landingVisits],
    ["Demandes en attente", a.requestsPending],
    ["Promotions acceptées", a.requestsAccepted],
    ["Promotions refusées", a.requestsRejected],
    ["Communautés ouvertes", a.promosOpen],
    ["Communautés en attente", a.promosWaiting],
    ["Utilisateurs activés · 1re séance terminée", a.usersActivated],
    ["Partages de cartes Kudo", a.cardShares],
    ["Inscriptions via lien personnel", a.personalSignups],
  ] as const;
  return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rows.map(([label, value]) => (
    <Card key={label}>
      <p className="text-[14px] leading-snug text-muted">{label}</p>
      <p className="fl-tabular mt-2 font-serif text-[38px] leading-none text-fg">{value.toLocaleString("fr-FR")}</p>
    </Card>
  ))}</div>;
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p role="note" className="rounded-[14px] border border-line px-4 py-3 text-[14px] leading-snug text-muted">
      {children}
    </p>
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
        subtitle="Croissance par liens, rétention (jours civils, heure d'Abidjan) et parcours de l'ouverture du lien jusqu'à la première session. Action = vote, session terminée ou Kudo consulté."
        action={<Segmented<number> label="Période" size="sm" value={days} onChange={setDays} options={WINDOWS} />}
      />

      {kpis.error && !kpis.data ? (
        <ErrorState message={friendlyError(kpis.error)} onRetry={kpis.reload} />
      ) : !kpis.data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Chargement">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-52 rounded-[var(--r-lg)]" />
          ))}
        </div>
      ) : (
        <div className={kpis.refreshing ? "opacity-60 transition-opacity" : "transition-opacity"}>
          <SectionLabel className="mb-3 px-1">Croissance · {kpis.data.windowDays} derniers jours</SectionLabel>
          <Growth k={kpis.data} />

          <SectionLabel className="mt-10 mb-3 px-1">Acquisition et communautés</SectionLabel>
          <Acquisition k={kpis.data} />

          <SectionLabel className="mt-10 mb-3 px-1">Rétention</SectionLabel>
          <Retention k={kpis.data} />

          <SectionLabel className="mt-10 mb-3 px-1">Pilotage</SectionLabel>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {KPI_DEFS.map((d) => (
              <KpiCard key={d.key} k={kpis.data!} def={d} />
            ))}
          </div>

          <SectionLabel className="mt-10 mb-3 px-1">Parcours · {kpis.data.windowDays} derniers jours</SectionLabel>
          <Funnel funnel={kpis.data.funnel} />

          <details className="mt-10">
            <summary className="flex min-h-11 cursor-pointer items-center px-1 text-[15px] font-medium text-muted">Anciens indicateurs (v1)</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {LEGACY_DEFS.map((d) => (
                <KpiCard key={d.key} k={kpis.data!} def={d} />
              ))}
            </div>
          </details>

          {kpis.data.sampleSizes && (
            <p className="mt-6 px-1 text-[13px] leading-relaxed text-muted">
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
