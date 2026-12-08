"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { completeAuthCallback } from "@/lib/api/auth";
import { Button } from "@/components/ui/Button";
import { ErrorState, Skeleton } from "@/components/ui/Display";
import { useAsync } from "@/lib/ui/hooks";
import { track } from "@/lib/ui/track";

/** N'accepte que des chemins internes (jamais `//hote` ni une URL absolue). */
function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/sondage";
  return raw;
}

/** Retour de Google : le client Supabase échange le code, puis on repart vers l'écran d'origine. */
export function AuthCallback() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const { data: ok, error } = useAsync(completeAuthCallback, "auth-callback");

  useEffect(() => {
    if (ok === true) {
      if (!next.startsWith("/admin")) track("account_secured");
      router.replace(next);
    }
  }, [ok, next, router]);

  if (error || ok === false) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col justify-center px-4">
        <ErrorState message="Google ne nous a pas renvoyé de session. Tu peux réessayer." />
        <div className="mx-auto">
          <Button href={next.startsWith("/admin") ? "/admin" : "/reglages"} variant="primary" size="lg">
            Revenir
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-dvh max-w-[480px] px-4 pt-24" aria-busy="true" aria-live="polite">
      <p className="sr-only">Connexion en cours</p>
      <Skeleton className="mx-auto h-10 w-56" />
      <Skeleton className="mx-auto mt-4 h-5 w-72" />
    </main>
  );
}
