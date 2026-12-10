"use client";

import { Button } from "@/components/ui/Button";
import { trackPublic } from "@/lib/ui/public-track";

type Intent = "join" | "create";

export function PublicIntentButton({ intent }: { intent: Intent }) {
  const join = intent === "join";
  return (
    <Button
      href={join ? "/rejoindre" : "/creer-promotion"}
      variant={join ? "primary" : "secondary"}
      size="lg"
      onClick={() => trackPublic(join ? "promo_join_intent" : "promo_create_intent")}
    >
      {join ? "Rejoindre ma promotion" : "Créer ma promotion"}
    </Button>
  );
}
