import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { API_MOCKS } from "@/lib/api/client";
import { FlameCard, CARD_HEIGHT, CARD_WIDTH, loadShareCardFonts } from "@/lib/share-card";

/** Aperçu de la carte « Kudo » en mode simulé (NEXT_PUBLIC_API_MOCKS=1). En production : 404. */
export async function GET(request: Request) {
  if (!API_MOCKS) notFound();
  const q = new URL(request.url).searchParams;
  const theme = q.get("theme") === "dark" ? "dark" : "light";
  const accent = q.get("accent") === "bleu" || q.get("accent") === "rose" ? (q.get("accent") as "bleu" | "rose") : "corail";
  return new ImageResponse(
    (
      <FlameCard
        theme={theme}
        accent={accent}
        question={q.get("q") ?? "Qui a le meilleur style ?"}
        promoLabel={q.get("label") ?? "FHB · Droit · L3"}
        flameCount={Number(q.get("n") ?? 3)}
        inviteLink={q.get("link") ?? "kudo.example/j/k9x2"}
      />
    ),
    { width: CARD_WIDTH, height: CARD_HEIGHT, fonts: await loadShareCardFonts() },
  );
}
