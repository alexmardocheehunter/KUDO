import type { Metadata } from "next";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Display";

export const metadata: Metadata = { title: "Page introuvable", robots: { index: false } };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col justify-center px-4">
      <EmptyState
        title="Cette page n'existe pas"
        action={
          <Button href="/" variant="primary" size="lg" fullWidth>
            Retour à l&apos;accueil
          </Button>
        }
      >
        Le lien est peut-être cassé. Redemande-le à la personne qui te l&apos;a envoyé.
      </EmptyState>
    </main>
  );
}
