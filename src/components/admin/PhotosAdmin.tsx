"use client";

import { useState } from "react";
import type { AdminPhoto } from "@/lib/contracts/types";
import { friendlyError } from "@/lib/api";
import { adminPhotos, adminReviewPhoto } from "@/lib/api/admin";
import { Button } from "@/components/ui/Button";
import { Card, EmptyState, ErrorState, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { useAsync } from "@/lib/ui/hooks";
import { shortDateTime } from "@/lib/ui/format";
import { AdminOnly, AdminTitle } from "./AdminShell";
import { Chip } from "./fields";

type Tab = "unchecked" | "approved";

function PhotoRow({ p, tab, busy, onReview }: { p: AdminPhoto; tab: Tab; busy: boolean; onReview: (a: "approve" | "reject") => void }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <li>
      <Card className="flex flex-wrap items-center gap-x-5 gap-y-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- photo privée servie par l'API (cookies de session) */}
        <img src={p.photoUrl} alt={`Photo de ${p.displayName}`} width={120} height={120} className="size-[120px] shrink-0 rounded-full bg-tint object-cover" />
        <div className="min-w-0 flex-1 basis-48">
          <p className="truncate text-[18px] font-bold text-fg">{p.displayName}</p>
          {p.promoLabel && <p className="mt-0.5 truncate text-[14px] text-muted">{p.promoLabel}</p>}
          <p className="mt-0.5 text-[13px] text-muted">Envoyée le {shortDateTime(p.createdAt)}</p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          {confirm ? (
            <>
              <Button variant="danger" size="sm" loading={busy} onClick={() => onReview("reject")}>
                Retirer la photo
              </Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm(false)}>
                Annuler
              </Button>
            </>
          ) : (
            <>
              {tab === "unchecked" && (
                <Button variant="primary" size="sm" loading={busy} onClick={() => onReview("approve")}>
                  Valider
                </Button>
              )}
              <Button variant="danger" size="sm" disabled={busy} onClick={() => setConfirm(true)}>
                Retirer
              </Button>
            </>
          )}
        </div>
      </Card>
    </li>
  );
}

export function PhotosAdmin() {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("unchecked");
  const list = useAsync(() => adminPhotos(tab), `admin-photos-${tab}`);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function review(p: AdminPhoto, action: "approve" | "reject") {
    setBusyId(p.userId);
    try {
      await adminReviewPhoto(p.userId, action);
      list.mutate((cur) => cur?.filter((x) => x.userId !== p.userId));
      toast(action === "approve" ? "Photo validée" : "Photo retirée");
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AdminOnly>
      <AdminTitle
        title="Photos"
        subtitle="Les photos s'affichent tout de suite à la communauté. Ici, l'équipe valide ou retire. Une photo retirée est supprimée du stockage, la personne peut en envoyer une autre. Chaque décision est inscrite au journal."
      />
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="État des photos">
        <Chip active={tab === "unchecked"} onClick={() => setTab("unchecked")}>À vérifier</Chip>
        <Chip active={tab === "approved"} onClick={() => setTab("approved")}>Validées</Chip>
      </div>

      {list.error && !list.data ? (
        <ErrorState message={friendlyError(list.error)} onRetry={list.reload} />
      ) : !list.data ? (
        <div className="space-y-2" aria-busy="true" aria-label="Chargement">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-36 rounded-[var(--r-lg)]" />
          ))}
        </div>
      ) : list.data.length === 0 ? (
        <EmptyState icon="check" title={tab === "unchecked" ? "Rien à vérifier" : "Aucune photo validée"}>
          {tab === "unchecked" ? "Les nouvelles photos apparaîtront ici." : "Les photos que vous validez apparaissent ici."}
        </EmptyState>
      ) : (
        <ul className="space-y-2">
          {list.data.map((p) => (
            <PhotoRow key={p.userId} p={p} tab={tab} busy={busyId === p.userId} onReview={(a) => void review(p, a)} />
          ))}
        </ul>
      )}
    </AdminOnly>
  );
}
