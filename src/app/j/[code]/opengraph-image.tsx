import { ImageResponse } from "next/og";
import { fetchPromoPreview } from "@/lib/api/server";
import { loadShareCardFonts } from "@/lib/share-card";
import { Wordmark } from "@/lib/share-card/Parts";
import { PALETTES, SERIF } from "@/lib/share-card/tokens";

export const alt = "Kudo : la hype se vote ici.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Aperçu du lien d'invitation (WhatsApp, TikTok, iMessage…) : nom de la communauté et compteur « 17/20 ». Marque « La Voix », jour + corail. */
export default async function InviteImage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const promo = await fetchPromoPreview(code).catch(() => null);
  const p = PALETTES.light;
  const count = promo?.memberCount ?? 0;
  const threshold = promo?.openThreshold ?? 20;
  const open = promo?.isOpen ?? false;
  const ratio = Math.min(1, count / Math.max(1, threshold));
  const RAIL = 700;
  const line = !promo ? "Rejoins ta communauté" : open ? `${count} dans la communauté. Les sondages sont ouverts` : `${count}/${threshold} pour ouvrir les sondages`;

  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          width: 1200,
          height: 630,
          padding: 72,
          backgroundColor: p.bg,
          backgroundImage: `radial-gradient(circle at 92% 12%, ${p.glow} 0%, rgba(224,112,79,0) 46%)`,
          fontFamily: SERIF,
        }}
      >
        <Wordmark p={p} size={72} />
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", fontWeight: 400, fontSize: 26, letterSpacing: 3.6, textTransform: "uppercase", color: p.muted }}>
            {promo?.label ?? "Ta communauté t'attend"}
          </div>
          <div style={{ display: "flex", fontWeight: 400, fontSize: 72, lineHeight: 1.1, color: p.text, maxWidth: 980 }}>{line}</div>
          <div style={{ display: "flex", width: RAIL, height: 24, borderRadius: 999, backgroundColor: p.track }}>
            <div style={{ display: "flex", width: Math.max(40, Math.round(RAIL * ratio)), height: 24, borderRadius: 999, backgroundColor: p.acc }} />
          </div>
        </div>
        <div style={{ display: "flex", fontWeight: 400, fontStyle: "italic", fontSize: 32, color: p.muted }}>La hype se vote ici. Anonyme, que du positif. 18 ans et plus.</div>
      </div>
    ),
    { ...size, fonts: await loadShareCardFonts() },
  );
}
