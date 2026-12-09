"use client";

import { useState } from "react";
import type { AdminAuditEntry } from "@/lib/contracts/types";
import { friendlyError } from "@/lib/api";
import { adminAudit } from "@/lib/api/admin";
import { Button } from "@/components/ui/Button";
import { Card, EmptyState, ErrorState, Pill, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { useAsync } from "@/lib/ui/hooks";
import { shortDateTime } from "@/lib/ui/format";
import { AdminOnly, AdminTitle } from "./AdminShell";

const PAGE = 50;

/** Libellés des actions journalisées par la base. Une action inconnue s'affiche telle quelle (jamais masquée). */
const ACTION_LABEL: Record<string, string> = {
  report_dismiss: "Signalement classé sans suite",
  report_restore_member: "Vérification levée, membre rétabli",
  report_remove_member: "Membre retiré (sanction)",
  report_remove_photo: "Ancienne action : photo masquée",
  quarantine_started: "Mise en vérification (24 h)",
  quarantine_expired: "Fin de la vérification (automatique)",
  question_create: "Question ajoutée",
  question_update: "Question modifiée",
  question_delete: "Question supprimée",
  promo_create: "Communauté créée",
  promo_update: "Communauté modifiée",
  promo_set_scope: "Périmètre de la communauté modifié",
  ambassador_set: "Ambassadeur nommé",
  ambassador_remove: "Ambassadeur retiré",
  invite_link_create: "Lien d'invitation créé",
  invite_link_rotate: "Lien d'invitation renouvelé",
  settings_update: "Réglages modifiés",
  forbidden_add: "Mot interdit ajouté",
  photo_approve: "Ancienne action : photo approuvée",
  photo_reject: "Ancienne action : photo refusée",
};

function short(id: string | null): string {
  return id ? id.slice(0, 8) : "";
}

function detailText(details: Record<string, unknown>): string {
  const parts = Object.entries(details ?? {})
    .map(([k, v]) => {
      const text = typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : JSON.stringify(v);
      return `${k} : ${text.length > 80 ? `${text.slice(0, 80)}…` : text}`;
    })
    .filter(Boolean);
  return parts.join(" · ");
}

function EntryRow({ e }: { e: AdminAuditEntry }) {
  const label = ACTION_LABEL[e.action] ?? e.action;
  const details = detailText(e.details);
  return (
    <li>
      <Card className="!py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-[16px] font-bold text-fg">{label}</p>
          <span className="text-[13px] text-muted">{shortDateTime(e.createdAt)}</span>
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
          <Pill>{e.actorEmail ?? (e.actorId ? `Admin ${short(e.actorId)}` : "Système")}</Pill>
          {e.targetUserId && <span>Membre {short(e.targetUserId)}</span>}
          {e.promoId && <span>Communauté {short(e.promoId)}</span>}
          {e.reportId && <span>Signalement {short(e.reportId)}</span>}
        </p>
        {details && <p className="mt-1 text-[13px] break-words text-muted">{details}</p>}
      </Card>
    </li>
  );
}

export function JournalAdmin() {
  return (
    <AdminOnly>
      <JournalContent />
    </AdminOnly>
  );
}

function JournalContent() {
  const toast = useToast();
  const first = useAsync(() => adminAudit(PAGE), "audit");
  const [more, setMore] = useState<AdminAuditEntry[]>([]);
  const [exhausted, setExhausted] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const items = [...(first.data ?? []), ...more];
  const last = items[items.length - 1];
  const canLoadMore = !!first.data && first.data.length >= PAGE && !exhausted && !!last;

  async function loadMore() {
    if (!last) return;
    setLoadingMore(true);
    try {
      const batch = await adminAudit(PAGE, last.id);
      setMore((cur) => [...cur, ...batch]);
      if (batch.length < PAGE) setExhausted(true);
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setLoadingMore(false);
    }
  }

  function refresh() {
    setMore([]);
    setExhausted(false);
    first.reload();
  }

  return (
    <>
      <AdminTitle
        title="Journal"
        subtitle="Actions de l'équipe d'administration, de la plus récente à la plus ancienne. Le journal est en lecture seule : on ne peut ni modifier ni supprimer une entrée."
        action={
          <Button variant="secondary" size="md" icon="refresh" onClick={refresh} loading={first.refreshing}>
            Actualiser
          </Button>
        }
      />

      {first.error && !first.data ? (
        <ErrorState message={friendlyError(first.error)} onRetry={refresh} />
      ) : !first.data ? (
        <div className="space-y-2" aria-busy="true" aria-label="Chargement">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20 rounded-[var(--r-lg)]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon="list" title="Journal vide">
          Aucune action d&apos;administration n&apos;a encore été enregistrée.
        </EmptyState>
      ) : (
        <>
          <ul className="space-y-2">
            {items.map((e) => (
              <EntryRow key={e.id} e={e} />
            ))}
          </ul>
          <div className="mt-4 flex justify-center">
            {canLoadMore ? (
              <Button variant="secondary" size="md" loading={loadingMore} onClick={loadMore}>
                Voir les entrées plus anciennes
              </Button>
            ) : (
              <p className="text-[13px] text-muted">Fin du journal.</p>
            )}
          </div>
        </>
      )}
    </>
  );
}
