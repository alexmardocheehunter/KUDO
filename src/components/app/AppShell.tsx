"use client";

import { Suspense, useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { TabBar } from "@/components/ui/TabBar";
import { ErrorState, Skeleton } from "@/components/ui/Display";
import { Icon } from "@/components/ui/Icon";
import type { Me } from "@/lib/contracts/types";
import { memberStatus } from "@/lib/ui/member";
import { captureAuthError } from "@/lib/ui/auth-return";
import { AppProvider, useApp } from "./AppProvider";
import { AuthErrorNotice, SecureReturn } from "./AuthReturn";
import { NotifBanner } from "./NotifBanner";
import { PromptProvider } from "./PromptProvider";

/** Joueur connecté (valable seulement sous <AppShell>, qui ne rend les écrans qu'une fois `me` chargé). */
export function useMe(): Me {
  const { me } = useApp();
  if (!me) throw new Error("useMe : profil non chargé");
  return me;
}

export function ScreenSkeleton() {
  return (
    <div aria-busy="true" aria-label="Chargement" className="px-4 pt-6">
      <Skeleton className="h-9 w-44" />
      <Skeleton className="mt-3 h-5 w-64" />
      <Skeleton className="mt-8 h-36 w-full rounded-[var(--r-lg)]" />
      <Skeleton className="mt-3 h-20 w-full rounded-[var(--r-lg)]" />
      <Skeleton className="mt-3 h-20 w-full rounded-[var(--r-lg)]" />
    </div>
  );
}

/**
 * Rappel neutre sur les écrans autres que le sondage (qui affiche déjà l'état complet) quand le profil est en vérification
 * ou retiré. Aucun détail du signalement : la vérité reste côté serveur.
 */
function MemberStatusBanner({ me }: { me: Me }) {
  const status = memberStatus(me);
  if (status.state === "active") return null;
  return (
    <div role="status" className="fl-card mx-4 mt-3 flex items-start gap-3 rounded-[var(--r-lg)] px-4 py-3">
      <Icon name="shield" size={20} className="mt-0.5 shrink-0 text-muted" />
      <p className="min-w-0 text-[15px] leading-snug text-fg">
        {status.state === "quarantined" ? (
          <>
            <strong className="font-bold">Ton profil est en vérification pendant 24 h.</strong> Tes Kudos restent lisibles.
          </>
        ) : (
          <>
            <strong className="font-bold">Tu n&apos;as plus accès aux sondages.</strong> Tes réglages restent disponibles.
          </>
        )}
      </p>
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { me, status, refreshMe } = useApp();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    // Retour de Google en échec (`?auth_error=`) : lu tout de suite, avant une éventuelle redirection vers l'accueil.
    captureAuthError();
  }, []);

  useEffect(() => {
    if (status === "guest") router.replace("/");
  }, [status, router]);

  if (status === "error") {
    return (
      <main className="mx-auto min-h-dvh max-w-[480px]">
        <ErrorState message="On n'arrive pas à charger ton profil. Vérifie ta connexion." onRetry={() => void refreshMe()} />
      </main>
    );
  }
  if (status !== "ready" || !me) {
    return (
      <main className="mx-auto min-h-dvh max-w-[480px]">
        <ScreenSkeleton />
      </main>
    );
  }

  return (
    <PromptProvider>
      <main className="mx-auto min-h-dvh w-full max-w-[480px] pb-[calc(4rem+env(safe-area-inset-bottom))]">
        {/* Pas de bannière sur les écrans de concentration : le sondage (il l'intègre lui-même) et la carte de partage. */}
        <SecureReturn />
        {/* Échec au retour de Google : visible sur toutes les routes (il n'apparaît qu'une fois, puis l'adresse est nettoyée). */}
        <AuthErrorNotice className="mx-4 mt-3" />
        {pathname !== "/sondage" && !pathname.startsWith("/flammes/") && (
          <>
            <MemberStatusBanner me={me} />
            <NotifBanner />
          </>
        )}
        {children}
      </main>
      {me.promo && <TabBar flamesUnread={me.flamesUnread} />}
    </PromptProvider>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <AppProvider>
      {/* `usePathname` dépend de l'adresse : sur les routes dynamiques (/flammes/[id]) il doit être sous Suspense. */}
      <Suspense
        fallback={
          <main className="mx-auto min-h-dvh max-w-[480px]">
            <ScreenSkeleton />
          </main>
        }
      >
        <Frame>{children}</Frame>
      </Suspense>
    </AppProvider>
  );
}
