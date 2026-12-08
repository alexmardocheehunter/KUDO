"use client";

import Link from "next/link";
import { useState } from "react";
import { deleteMe, friendlyError, getMe } from "@/lib/api";
import { signOut } from "@/lib/api/auth";
import { Button } from "@/components/ui/Button";
import { Card, Skeleton } from "@/components/ui/Display";
import { useAsync } from "@/lib/ui/hooks";

/** Suppression en libre accès : si une session existe, on propose d'effacer ; sinon on explique comment faire. */
export function DeleteAccountPanel() {
  const session = useAsync(() => getMe().then(() => true, () => false), "legal-me");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onDelete() {
    setBusy(true);
    setError(null);
    try {
      await deleteMe();
      await signOut().catch(() => {});
      setDone(true);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="fl-card mt-3 p-4" role="status">
        <p className="text-[17px] font-bold text-fg">C&apos;est fait.</p>
        <p className="mt-1 text-[15px] text-muted">Ton compte et tes données ont été supprimés.</p>
      </div>
    );
  }

  if (session.loading) {
    return <Skeleton className="mt-3 h-24 w-full rounded-[18px]" />;
  }

  if (!session.data) {
    return (
      <Card className="mt-3">
        <p className="text-[16px] text-fg">Aucun compte n&apos;est ouvert sur cet appareil.</p>
        <p className="mt-1 text-[15px] text-muted">
          Ouvre Flamme sur le téléphone que tu utilises pour jouer, puis reviens sur cette page.
        </p>
        <div className="mt-4">
          <Button href="/sondage" variant="secondary" size="md">
            Ouvrir Flamme
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card className="mt-3">
      {!confirming ? (
        <>
          <p className="text-[16px] text-fg">Un compte Flamme est ouvert sur cet appareil.</p>
          <div className="mt-4">
            <Button variant="danger" size="md" icon="trash" onClick={() => setConfirming(true)}>
              Supprimer mon compte
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-[17px] font-bold text-fg">Tout effacer, pour de bon ?</p>
          <p className="mt-1 text-[15px] text-muted">Profil, photo, votes et flammes seront supprimés. Tu ne pourras plus les récupérer.</p>
          {error && (
            <p role="alert" className="mt-3 text-[15px] text-danger">
              {error}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="danger" size="md" loading={busy} onClick={onDelete}>
              Oui, supprimer
            </Button>
            <Button variant="ghost" size="md" onClick={() => setConfirming(false)}>
              Annuler
            </Button>
          </div>
        </>
      )}
      <p className="mt-4 text-[13px] text-muted">
        <Link href="/confidentialite" className="fl-link">
          Politique de confidentialité
        </Link>
      </p>
    </Card>
  );
}
