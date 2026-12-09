"use client";

import Link from "next/link";
import { useState } from "react";
import { friendlyError, getFlames, markFlameShared } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/Display";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { useAsync } from "@/lib/ui/hooks";
import { prettyLink } from "@/lib/ui/format";
import { downloadFile, flameShareText, prepareImageFile, shareImageFile, whatsappUrl } from "@/lib/ui/share";
import { track } from "@/lib/ui/track";
import { useMe } from "./AppShell";
import { useInviteShare } from "./useInviteShare";

/**
 * Carte de partage : l'image 1080×1920 générée par le serveur, au format statut.
 * Action principale : « Partager en statut » (menu natif avec l'image jointe).
 * Repli : téléchargement de l'image + lien wa.me avec un texte prêt.
 */
export function ShareCardScreen({ id }: { id: string }) {
  const me = useMe();
  const toast = useToast();
  const flames = useAsync(() => getFlames(), "flames");
  const { invite } = useInviteShare();
  const flame = flames.data?.items.find((f) => f.id === id);

  // On prépare le fichier AVANT le clic : le partage natif doit partir directement du geste de l'utilisateur.
  const file = useAsync(
    () => (flame ? prepareImageFile(flame.cardUrl, "kudo.png") : new Promise<File>(() => {})),
    flame?.cardUrl ?? "none",
  );
  const [imgLoaded, setImgLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  if (flames.error && !flames.data) return <ErrorState message={friendlyError(flames.error)} onRetry={flames.reload} />;
  if (flames.data && !flame) {
    return (
      <>
        <Header />
        <EmptyState icon="flame" title="Kudo introuvable" action={<Button href="/flammes" variant="primary" size="lg" fullWidth>Retour à mes Kudos</Button>}>
          Ce Kudo n&apos;existe plus ou n&apos;est pas à toi.
        </EmptyState>
      </>
    );
  }

  const link = invite ? invite.url : "";
  const text = flame ? flameShareText(flame.question.text, me.promo?.label ?? "ma communauté", link) : "";
  const ready = !!flame && !file.loading;

  async function onShare() {
    if (!flame) return;
    setBusy(true);
    // Intention seulement : ouvrir le menu de partage ne prouve pas que la carte a été publiée.
    track("share_intent");
    const r = await shareImageFile(file.data ?? null, text);
    if (r === "shared" || r === "downloaded") {
      await markFlameShared(flame.id).catch(() => {});
      toast(r === "shared" ? "Carte envoyée vers ton appli de partage. Poste-la en statut !" : "Image téléchargée : poste-la en statut", "flame");
    } else if (r === "error") {
      toast("Le partage n'a pas marché. Télécharge l'image et poste-la à la main.");
    }
    setBusy(false);
  }

  function onDownload() {
    if (!file.data || !flame) return;
    downloadFile(file.data);
    track("share_intent");
    void markFlameShared(flame.id).catch(() => {});
    toast("Image téléchargée");
  }

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] flex-col">
      <Header />

      <div className="flex flex-1 items-center justify-center px-8 py-2">
        {flame ? (
          <div className="a-pop relative w-full max-w-[240px]">
            <span aria-hidden="true" className="a-glow absolute inset-6 -z-10 rounded-[32px] bg-dot/25 blur-3xl" />
            <div className="relative aspect-[9/16] overflow-hidden rounded-[var(--r-xl)] border border-line bg-surface shadow-[var(--shadow-pop)]">
              {!imgLoaded && <Skeleton className="absolute inset-0 rounded-none" />}
              {/* eslint-disable-next-line @next/next/no-img-element -- image générée par le serveur (1080×1920), pas un fichier statique */}
              <img
                src={flame.cardUrl}
                alt={`Carte de partage Kudo : « ${flame.question.text} »`}
                width={1080}
                height={1920}
                decoding="async"
                onLoad={() => setImgLoaded(true)}
                className={`size-full object-cover transition-opacity duration-300 ${imgLoaded ? "opacity-100" : "opacity-0"}`}
              />
            </div>
          </div>
        ) : (
          <Skeleton className="aspect-[9/16] w-full max-w-[240px] rounded-[var(--r-xl)]" />
        )}
      </div>

      <div className="space-y-2 px-4 pt-3 pb-5">
        <Button variant="primary" size="lg" fullWidth icon="share" loading={busy || !ready} onClick={onShare}>
          Partager en statut
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" size="md" icon="download" disabled={!file.data} onClick={onDownload}>
            Télécharger
          </Button>
          <Button
            variant="secondary"
            size="md"
            icon="message"
            href={whatsappUrl(text)}
            onClick={() => track("share_intent")}
            aria-label="Envoyer sur WhatsApp avec un texte prêt"
          >
            WhatsApp
          </Button>
        </div>
        {invite && (
          <p className="pt-1 text-center text-[13px] text-muted">
            Ton lien sur la carte : <span className="font-medium text-fg">{prettyLink(invite.url)}</span>
          </p>
        )}
      </div>
    </div>
  );
}

function Header() {
  return (
    <header className="flex items-center gap-1 px-2 pt-3">
      <Link href="/flammes" aria-label="Retour à mes Kudos" className="flex size-11 items-center justify-center rounded-full text-muted hover:text-fg">
        <Icon name="chevron-left" size={24} />
      </Link>
      <h1 className="text-[24px] leading-tight text-fg">Partager mon Kudo</h1>
    </header>
  );
}
