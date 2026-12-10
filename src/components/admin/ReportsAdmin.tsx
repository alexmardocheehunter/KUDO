"use client";

import { useState } from "react";
import type { AdminReport, ReportKind, ReportResolveAction } from "@/lib/contracts/types";
import { friendlyError } from "@/lib/api";
import { adminReports, adminResolveReport } from "@/lib/api/admin";
import { Button } from "@/components/ui/Button";
import { Avatar, Card, EmptyState, ErrorState, Pill, Skeleton } from "@/components/ui/Display";
import { Sheet, SheetBody } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { useAsync } from "@/lib/ui/hooks";
import { shortDateTime } from "@/lib/ui/format";
import { Chip } from "./fields";
import { AdminOnly, AdminTitle } from "./AdminShell";

type Tab = "open" | "dismissed" | "actioned";

const KIND_LABEL: Record<ReportKind, string> = {
  fake_profile: "Faux profil",
  not_in_promo: "Pas de la communauté",
  claim_name: "Réclame son nom",
  inappropriate_photo: "Photo inappropriée",
};

/** Seuls ces motifs comptent pour la mise en vérification automatique (règle côté serveur, affichée ici à titre d'information). */
const COUNTS_FOR_REVIEW: ReadonlySet<ReportKind> = new Set<ReportKind>(["fake_profile", "not_in_promo"]);

const TABS: Array<{ value: Tab; label: string }> = [
  { value: "open", label: "À traiter" },
  { value: "actioned", label: "Traités" },
  { value: "dismissed", label: "Classés sans suite" },
];

const DONE_TOAST: Record<ReportResolveAction, string> = {
  dismiss: "Signalement classé sans suite",
  restore_member: "Vérification levée : le membre est rétabli",
  remove_member: "Membre retiré",
};

function TargetState({ r }: { r: AdminReport }) {
  if (r.targetStatus === "quarantined") {
    return <Pill tone="flame">En vérification{r.quarantinedUntil ? ` jusqu'au ${shortDateTime(r.quarantinedUntil)}` : ""}</Pill>;
  }
  if (r.targetStatus === "removed") return <Pill tone="danger">Retiré</Pill>;
  return null;
}

function ReportRow({ r, onResolve, busy }: { r: AdminReport; onResolve: (a: ReportResolveAction) => void; busy: boolean }) {
  const name = r.targetDisplayName ?? "Profil supprimé";
  const quarantined = r.targetStatus === "quarantined";
  const removed = r.targetStatus === "removed";
  return (
    <li>
      <Card className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <Avatar name={name} photoUrl={r.targetPhotoUrl} size={48} />
        <div className="min-w-0 flex-1 basis-56">
          <p className="truncate text-[17px] font-bold text-fg">{name}</p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
            <Pill tone="flame">{KIND_LABEL[r.kind] ?? r.kind}</Pill>
            <TargetState r={r} />
            <span>
              {r.reportCount} signalement{r.reportCount > 1 ? "s" : ""}
            </span>
            {typeof r.eligibleReporters === "number" && (
              <>
                <span aria-hidden="true">·</span>
                <span title="Signaleurs distincts dont le compte a au moins 48 h">
                  {r.eligibleReporters} signaleur{r.eligibleReporters > 1 ? "s" : ""} éligible{r.eligibleReporters > 1 ? "s" : ""}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{shortDateTime(r.createdAt)}</span>
          </p>
          {r.kind === "inappropriate_photo" ? (
            <p className="mt-1 text-[13px] text-muted">Quand assez de personnes différentes la signalent, la photo est masquée (le profil reste actif).</p>
          ) : !COUNTS_FOR_REVIEW.has(r.kind) && (
            <p className="mt-1 text-[13px] text-muted">Ce motif ne déclenche pas de mise en vérification automatique.</p>
          )}
        </div>
        {r.status === "open" ? (
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <Button variant="secondary" size="md" disabled={busy} onClick={() => onResolve("dismiss")}>
              Classer sans suite
            </Button>
            {quarantined && (
              <Button variant="secondary" size="md" disabled={busy} onClick={() => onResolve("restore_member")}>
                Lever la vérification
              </Button>
            )}
            {!removed && (
              <Button variant="danger" size="md" disabled={busy} onClick={() => onResolve("remove_member")}>
                Retirer le membre
              </Button>
            )}
          </div>
        ) : (
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <Pill tone={r.status === "actioned" ? "success" : "default"}>{r.status === "actioned" ? "Traité" : "Classé sans suite"}</Pill>
            {(removed || quarantined) && (
              <Button variant="ghost" size="md" disabled={busy} onClick={() => onResolve("restore_member")}>
                Rétablir
              </Button>
            )}
          </div>
        )}
      </Card>
    </li>
  );
}

export function ReportsAdmin() {
  return (
    <AdminOnly>
      <ReportsContent />
    </AdminOnly>
  );
}

function ReportsContent() {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("open");
  const reports = useAsync(() => adminReports(tab), `reports-${tab}`);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<AdminReport | null>(null);

  async function resolve(r: AdminReport, action: ReportResolveAction) {
    setBusyId(r.id);
    try {
      await adminResolveReport(r.id, action);
      // Les décisions changent l'état de la cible : on relit la liste (le serveur reste la source de vérité).
      reports.reload();
      toast(DONE_TOAST[action]);
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setBusyId(null);
      setConfirm(null);
    }
  }

  return (
    <>
      <AdminTitle
        title="Signalements"
        subtitle="Réservé aux administrateurs. Plusieurs signaleurs différents (comptes de 48 h ou plus) mettent un profil en vérification pendant 24 h, sans rien supprimer. Chaque décision est inscrite au journal."
      />

      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="État des signalements">
        {TABS.map((t) => (
          <Chip key={t.value} active={tab === t.value} onClick={() => setTab(t.value)}>
            {t.label}
          </Chip>
        ))}
      </div>

      {reports.error && !reports.data ? (
        <ErrorState message={friendlyError(reports.error)} onRetry={reports.reload} />
      ) : !reports.data ? (
        <div className="space-y-2" aria-busy="true" aria-label="Chargement">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-20 rounded-[var(--r-lg)]" />
          ))}
        </div>
      ) : reports.data.length === 0 ? (
        <EmptyState icon="shield" title={tab === "open" ? "Rien à traiter" : "Rien ici"}>
          {tab === "open" ? "Aucun signalement en attente. La communauté se tient bien." : "Aucun signalement dans cette liste."}
        </EmptyState>
      ) : (
        <ul className="space-y-2">
          {reports.data.map((r) => (
            <ReportRow
              key={r.id}
              r={r}
              busy={busyId === r.id}
              onResolve={(a) => (a === "remove_member" ? setConfirm(r) : void resolve(r, a))}
            />
          ))}
        </ul>
      )}

      <Sheet open={!!confirm} onClose={() => setConfirm(null)} variant="bottom" label="Confirmer le retrait du membre">
        <SheetBody
          className="!pt-5"
          actions={
            <>
              <Button variant="danger" size="lg" fullWidth loading={!!confirm && busyId === confirm.id} onClick={() => confirm && void resolve(confirm, "remove_member")}>
                Oui, retirer le membre
              </Button>
              <Button variant="ghost" size="md" fullWidth onClick={() => setConfirm(null)}>
                Annuler
              </Button>
            </>
          }
        >
          <h2 className="text-[26px] leading-tight text-fg">Retirer {confirm?.targetDisplayName ?? "ce membre"} ?</h2>
          <p className="mt-3 text-[16px] leading-relaxed text-muted">
            C&apos;est une sanction : le membre n&apos;a plus accès aux sondages. Ses Kudos ne sont pas supprimés et la décision est inscrite au
            journal. Tu pourras le rétablir plus tard.
          </p>
        </SheetBody>
      </Sheet>
    </>
  );
}
