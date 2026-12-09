"use client";

import { useState } from "react";
import type { AdminPhoto, PhotoReviewAction } from "@/lib/contracts/types";
import { friendlyError } from "@/lib/api";
import { adminPhotos, adminReviewPhoto } from "@/lib/api/admin";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { useAsync } from "@/lib/ui/hooks";
import { shortDateTime } from "@/lib/ui/format";
import { Chip } from "./fields";
import { AdminTitle, useAdmin } from "./AdminShell";

type Tab = "unchecked" | "approved";

const TABS: Array<{ value: Tab; label: string }> = [
  { value: "unchecked", label: "À vérifier" },
  { value: "approved", label: "Approuvées" },
];

function PhotoCard({ p, tab, busy, onReview }: { p: AdminPhoto; tab: Tab; busy: boolean; onReview: (a: PhotoReviewAction) => void }) {
  return (
    <li>
      <div className="fl-card flex h-full flex-col overflow-hidden">
        <div className="aspect-square w-full bg-track">
          {/* eslint-disable-next-line @next/next/no-img-element -- photo déjà compressée (≤ 512 px), servie par /api/photos */}
          <img
            src={p.photoUrl}
            alt={`Photo de profil de ${p.displayName}`}
            width={512}
            height={512}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="size-full object-cover"
          />
        </div>
        <div className="flex flex-1 flex-col p-3">
          <p className="truncate text-[16px] font-bold text-fg">{p.displayName}</p>
          <p className="mt-0.5 truncate text-[13px] text-muted">{p.promoLabel ?? "Promo inconnue"}</p>
          <p className="text-[13px] text-muted">{shortDateTime(p.createdAt)}</p>
          <div className="mt-3 grid grid-cols-1 gap-2">
            {tab === "unchecked" && (
              <Button variant="secondary" size="md" icon="check" className="px-3!" disabled={busy} onClick={() => onReview("approve")}>
                Approuver
              </Button>
            )}
            <Button variant="danger" size="md" icon="trash" className="px-3!" disabled={busy} onClick={() => onReview("reject")}>
              Refuser
            </Button>
          </div>
        </div>
      </div>
    </li>
  );
}

export function PhotosAdmin() {
  const { isAdmin, me } = useAdmin();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("unchecked");
  const photos = useAsync(() => adminPhotos(tab), `photos-${tab}`);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function review(p: AdminPhoto, action: PhotoReviewAction) {
    setBusyId(p.userId);
    try {
      await adminReviewPhoto(p.userId, action);
      photos.mutate((cur) => cur?.filter((x) => x.userId !== p.userId));
      toast(action === "approve" ? "Photo approuvée" : "Photo refusée et supprimée");
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <AdminTitle
        title="Photos"
        subtitle={
          isAdmin
            ? "Photos de profil envoyées dans toutes les promos, les plus anciennes d'abord. Refuse celles qui sont déplacées ou qui ne montrent pas la personne."
            : `Photos de profil de ta promo${me.promo ? ` (${me.promo.label})` : ""}. Refuse celles qui sont déplacées ou qui ne montrent pas la personne.`
        }
      />

      <div className="mb-4 flex gap-2" role="group" aria-label="État des photos">
        {TABS.map((t) => (
          <Chip key={t.value} active={tab === t.value} onClick={() => setTab(t.value)}>
            {t.label}
          </Chip>
        ))}
      </div>

      {photos.error && !photos.data ? (
        <ErrorState message={friendlyError(photos.error)} onRetry={photos.reload} />
      ) : !photos.data ? (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4" aria-busy="true" aria-label="Chargement">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i}>
              <Skeleton className="aspect-[3/4] rounded-[18px]" />
            </li>
          ))}
        </ul>
      ) : photos.data.length === 0 ? (
        <EmptyState icon="camera" title={tab === "unchecked" ? "Aucune photo à vérifier" : "Aucune photo approuvée"}>
          {tab === "unchecked" ? "Tout est à jour. Les nouvelles photos apparaîtront ici." : "Les photos que tu approuves apparaissent ici, pour les revoir."}
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
          {photos.data.map((p) => (
            <PhotoCard key={p.userId} p={p} tab={tab} busy={busyId === p.userId} onReview={(a) => review(p, a)} />
          ))}
        </ul>
      )}
    </>
  );
}
