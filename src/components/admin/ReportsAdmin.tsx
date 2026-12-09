"use client";

import { useState } from "react";
import type { AdminReport, ReportKind, ReportResolveAction } from "@/lib/contracts/types";
import { friendlyError } from "@/lib/api";
import { adminReports, adminResolveReport } from "@/lib/api/admin";
import { Button } from "@/components/ui/Button";
import { Avatar, Card, EmptyState, ErrorState, Pill, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { useAsync } from "@/lib/ui/hooks";
import { shortDateTime } from "@/lib/ui/format";
import { Chip } from "./fields";
import { AdminTitle, useAdmin } from "./AdminShell";

type Tab = "open" | "dismissed" | "actioned";

const KIND_LABEL: Record<ReportKind, string> = {
  fake_profile: "Faux profil",
  not_in_promo: "Pas de la promo",
  claim_name: "Réclame son nom",
  inappropriate_photo: "Photo déplacée",
};

const TABS: Array<{ value: Tab; label: string }> = [
  { value: "open", label: "À traiter" },
  { value: "actioned", label: "Traités" },
  { value: "dismissed", label: "Ignorés" },
];

function ReportRow({ r, onResolve, busy }: { r: AdminReport; onResolve: (a: ReportResolveAction) => void; busy: boolean }) {
  const name = r.targetDisplayName ?? "Profil supprimé";
  return (
    <li>
      <Card className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Avatar name={name} photoUrl={r.targetPhotoUrl} size={48} />
        <div className="min-w-0 flex-1 basis-48">
          <p className="truncate text-[17px] font-bold text-fg">{name}</p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
            <Pill tone="flame">{KIND_LABEL[r.kind] ?? r.kind}</Pill>
            <span>
              {r.reportCount} signalement{r.reportCount > 1 ? "s" : ""}
            </span>
            <span aria-hidden="true">·</span>
            <span>{shortDateTime(r.createdAt)}</span>
          </p>
        </div>
        {r.status === "open" ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="md" disabled={busy} onClick={() => onResolve("dismiss")}>
              Ignorer
            </Button>
            {r.kind === "inappropriate_photo" && (
              <Button variant="secondary" size="md" disabled={busy} onClick={() => onResolve("remove_photo")}>
                Masquer la photo
              </Button>
            )}
            <Button variant="danger" size="md" disabled={busy} onClick={() => onResolve("remove_member")}>
              Retirer des sondages
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Pill tone={r.status === "actioned" ? "success" : "default"}>{r.status === "actioned" ? "Traité" : "Ignoré"}</Pill>
            {r.status === "actioned" && (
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
  const { isAdmin, me } = useAdmin();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("open");
  const reports = useAsync(() => adminReports(tab), `reports-${tab}`);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function resolve(r: AdminReport, action: ReportResolveAction) {
    setBusyId(r.id);
    try {
      await adminResolveReport(r.id, action);
      reports.mutate((cur) => cur?.filter((x) => x.id !== r.id));
      toast(
        action === "dismiss"
          ? "Signalement ignoré"
          : action === "restore_member"
            ? "Profil rétabli"
            : action === "remove_photo"
              ? "Photo masquée"
              : "Profil retiré des sondages",
      );
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <AdminTitle
        title="Signalements"
        subtitle={isAdmin ? "Profils signalés dans toutes les promos. Trois signalements retirent un profil en attendant ta décision." : `Profils signalés dans ta promo${me.promo ? ` (${me.promo.label})` : ""}.`}
      />

      <div className="mb-4 flex gap-2" role="group" aria-label="État des signalements">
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
            <Skeleton key={i} className="h-20 rounded-[18px]" />
          ))}
        </div>
      ) : reports.data.length === 0 ? (
        <EmptyState icon="shield" title={tab === "open" ? "Rien à traiter" : "Rien ici"}>
          {tab === "open" ? "Aucun signalement en attente. La promo se tient bien." : "Aucun signalement dans cette liste."}
        </EmptyState>
      ) : (
        <ul className="space-y-2">
          {reports.data.map((r) => (
            <ReportRow key={r.id} r={r} busy={busyId === r.id} onResolve={(a) => resolve(r, a)} />
          ))}
        </ul>
      )}
    </>
  );
}
