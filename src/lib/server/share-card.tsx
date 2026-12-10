import { ImageResponse } from "next/og";
import type { FlameCardProps, PromoCounterCardProps } from "@/lib/contracts/types";
import { CARD_HEIGHT, CARD_WIDTH, FlameCard, PromoCounterCard, loadShareCardFonts } from "@/lib/share-card";
import { FallbackFlameCard, FallbackPromoCounterCard } from "./share-card-fallback";
import { shortInviteLink } from "./mappers";

export type CardTheme = "dark" | "light";

/** Thème CLAIR (fond beige) par défaut ; `dark` seulement si demandé explicitement (`?theme=dark`). */
export const parseTheme = (v: string | null): CardTheme => (v === "dark" ? "dark" : "light");

/** Cache privé court : la carte dépend de la session et le nombre de flammes évolue. */
const CARD_HEADERS = {
  "Content-Type": "image/png",
  "Cache-Control": "private, max-age=300",
  "X-Content-Type-Options": "nosniff",
  "Content-Disposition": 'inline; filename="kudo.png"',
};

async function toPng(element: React.ReactElement, fonts: Awaited<ReturnType<typeof loadShareCardFonts>> | undefined) {
  const res = new ImageResponse(element, { width: CARD_WIDTH, height: CARD_HEIGHT, ...(fonts ? { fonts } : {}) });
  // On matérialise l'image ici : une erreur de rendu (police absente, élément non pris en charge)
  // est interceptée et déclenche le rendu provisoire plutôt qu'une réponse tronquée.
  return res.arrayBuffer();
}

async function renderWithFallback(primary: () => React.ReactElement, fallback: () => React.ReactElement): Promise<Response> {
  let png: ArrayBuffer;
  try {
    png = await toPng(primary(), await loadShareCardFonts());
  } catch (e) {
    console.error("[share-card] rendu du front impossible, rendu provisoire", (e as Error).message);
    png = await toPng(fallback(), undefined);
  }
  return new Response(png, { status: 200, headers: CARD_HEADERS });
}

export interface FlameCardData {
  question: string;
  promoLabel: string;
  flameCount: number;
  inviteCode: string;
}

export interface PromoCardData {
  promoLabel: string;
  memberCount: number;
  openThreshold: number;
  inviteCode: string;
}

export function buildFlameCardProps(data: FlameCardData, siteUrl: string, theme: CardTheme): FlameCardProps {
  return {
    question: data.question,
    promoLabel: data.promoLabel,
    flameCount: Number(data.flameCount),
    inviteLink: shortInviteLink(siteUrl, data.inviteCode),
    theme,
  };
}

export function buildPromoCounterCardProps(data: PromoCardData, siteUrl: string, theme: CardTheme): PromoCounterCardProps {
  return {
    promoLabel: data.promoLabel,
    memberCount: Number(data.memberCount),
    openThreshold: Number(data.openThreshold),
    inviteLink: shortInviteLink(siteUrl, data.inviteCode),
    theme,
  };
}

export function renderFlameCard(data: FlameCardData, siteUrl: string, theme: CardTheme, photoDataUrl: string | null = null): Promise<Response> {
  const props = buildFlameCardProps(data, siteUrl, theme);
  return renderWithFallback(
    () => <FlameCard {...props} photoDataUrl={photoDataUrl} />,
    () => <FallbackFlameCard {...props} />,
  );
}

export function renderPromoCounterCard(data: PromoCardData, siteUrl: string, theme: CardTheme): Promise<Response> {
  const props = buildPromoCounterCardProps(data, siteUrl, theme);
  return renderWithFallback(
    () => <PromoCounterCard {...props} />,
    () => <FallbackPromoCounterCard {...props} />,
  );
}
