"use client";

import { Suspense, useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { TabBar } from "@/components/ui/TabBar";
import { ErrorState, Skeleton } from "@/components/ui/Display";
import type { Me } from "@/lib/contracts/types";
import { AppProvider, useApp } from "./AppProvider";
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
      <Skeleton className="mt-8 h-36 w-full rounded-[18px]" />
      <Skeleton className="mt-3 h-20 w-full rounded-[18px]" />
      <Skeleton className="mt-3 h-20 w-full rounded-[18px]" />
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { me, status, refreshMe } = useApp();
  const router = useRouter();
  const pathname = usePathname();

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
        {pathname !== "/sondage" && !pathname.startsWith("/flammes/") && <NotifBanner />}
        {children}
      </main>
      <TabBar flamesUnread={me.flamesUnread} />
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
