"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getMe } from "@/lib/api";
import { KudoLogo } from "@/components/ui/Brand";

/** La landing publique est l’entrée du site; les membres connectés reprennent leur session. */
export function HomeLanding() {
  const router = useRouter();

  useEffect(() => {
    let alive = true;
    getMe().then(
      (me) => { if (alive) router.replace(me.isAdmin ? "/admin" : me.promo ? "/sondage" : "/decouvrir"); },
      () => { if (alive) router.replace("/decouvrir"); },
    );
    return () => { alive = false; };
  }, [router]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-bg px-5 text-center">
      <KudoLogo size={52} animate rings />
      <p className="text-[15px] text-muted" role="status">Chargement de Kudo…</p>
    </main>
  );
}
