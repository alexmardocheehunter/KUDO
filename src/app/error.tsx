"use client";

import { ErrorState } from "@/components/ui/Display";

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col justify-center px-4">
      <ErrorState message="Quelque chose s'est mal passé de notre côté. Réessaie dans un instant." onRetry={retry} />
    </main>
  );
}
