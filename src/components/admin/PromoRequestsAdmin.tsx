"use client";

import { useState } from "react";
import type { AdminPromoRequest } from "@/lib/api/admin";
import { adminPromoRequests, adminReviewPromoRequest } from "@/lib/api/admin";
import { friendlyError } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Card, EmptyState, ErrorState, Pill, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { useAsync } from "@/lib/ui/hooks";
import { shortDate } from "@/lib/ui/format";
import { AdminTitle } from "./AdminShell";

const FILTERS = ["pending", "more_info", "accepted", "rejected"] as const;
const LABELS: Record<(typeof FILTERS)[number], string> = { pending: "En attente", more_info: "À compléter", accepted: "Acceptées", rejected: "Refusées" };

function RequestCard({ row, onChanged }: { row: AdminPromoRequest; onChanged: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const editable = row.status === "pending" || row.status === "more_info";

  async function review(action: "accept" | "reject" | "more_info") {
    if (action === "accept" && row.duplicatePromoId) { toast("Cette promotion existe déjà. Consulte le doublon avant toute création."); return; }
    if (action !== "accept" && note.trim().length < 3) { toast("Ajoute un motif ou une précision."); return; }
    if (action === "accept" && !window.confirm(`Créer ${row.etablissement} · ${row.filiere} · ${row.niveau} et nommer ${row.requesterFirstName} ambassadeur ?`)) return;
    setBusy(true);
    try {
      const result = await adminReviewPromoRequest(row.id, action, note.trim() || undefined);
      toast(result.status === "accepted" ? "Promotion créée ; demandeur nommé ambassadeur." : action === "reject" ? "Demande refusée." : "Précision demandée.");
      onChanged();
    } catch (e) { toast(friendlyError(e)); }
    finally { setBusy(false); }
  }

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[19px] font-medium text-fg-strong">{row.etablissement} · {row.filiere} · {row.niveau}</p>
          <p className="mt-1 text-[14px] text-muted">Année {row.annee} · envoyée le {shortDate(row.submittedAt)}</p>
        </div>
        <Pill>{LABELS[row.status]}</Pill>
      </div>
      <p className="text-[12px] text-muted">Demande {row.id}</p>
      {row.duplicatePromoId && <div role="status" className="rounded-[var(--r)] border border-line-strong bg-surface p-3 text-[14px] text-fg">
        Une promotion identique est déjà présente. Vérifie-la avant de traiter cette demande.
        {row.duplicateInviteCode && <a className="fl-link ml-2" href={`/j/${encodeURIComponent(row.duplicateInviteCode)}`} target="_blank" rel="noreferrer">Ouvrir la communauté</a>}
      </div>}
      <dl className="grid gap-x-4 gap-y-2 text-[14px] sm:grid-cols-2">
        <div><dt className="text-muted">Demandeur</dt><dd className="text-fg">{row.requesterFirstName}</dd></div>
        <div><dt className="text-muted">E-mail vérifié</dt><dd className="break-all text-fg">{row.requesterEmail}</dd></div>
        {row.decisionNote && <div className="sm:col-span-2"><dt className="text-muted">Dernière précision demandée</dt><dd className="text-fg">{row.decisionNote}</dd></div>}
      </dl>
      {editable && <div className="space-y-3 border-t border-line pt-3">
        <label className="block text-[14px] text-muted">Motif de refus ou informations à demander (facultatif pour accepter)<textarea maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 min-h-20 w-full rounded-[var(--r)] border border-line-strong bg-card p-3 text-[15px] text-fg" /></label>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" size="md" loading={busy} disabled={!!row.duplicatePromoId} onClick={() => void review("accept")}>Accepter et créer</Button>
          <Button variant="secondary" size="md" loading={busy} onClick={() => void review("more_info")}>Demander une précision</Button>
          <Button variant="danger" size="md" loading={busy} onClick={() => void review("reject")}>Refuser</Button>
        </div>
      </div>}
    </Card>
  );
}

export function PromoRequestsAdmin() {
  const [status, setStatus] = useState<(typeof FILTERS)[number]>("pending");
  const requests = useAsync(() => adminPromoRequests(status), status);
  return <div className="pb-10">
    <AdminTitle title="Demandes de promotions" subtitle="Vérifie les doublons avant d’accepter. L’acceptation crée la communauté et nomme le demandeur ambassadeur." />
    <div className="mt-5 flex flex-wrap gap-2">{FILTERS.map((s) => <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)} className={`min-h-11 rounded-full border px-4 text-[14px] ${status === s ? "border-ink bg-ink text-on-ink" : "border-line text-fg"}`}>{LABELS[s]}</button>)}</div>
    <div className="mt-5 space-y-3">
      {!!requests.error && !requests.data && <ErrorState message={friendlyError(requests.error)} onRetry={requests.reload} />}
      {!requests.data && !requests.error && <Skeleton className="h-48 rounded-[14px]" />}
      {requests.data?.length === 0 && <EmptyState title="Aucune demande dans cette file." />}
      {requests.data?.map((row) => <RequestCard key={row.id} row={row} onChanged={requests.reload} />)}
    </div>
  </div>;
}
