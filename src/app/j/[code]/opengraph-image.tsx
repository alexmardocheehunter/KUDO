import { ImageResponse } from "next/og";
import { fetchPromoPreview } from "@/lib/api/server";
import { loadShareCardFonts } from "@/lib/share-card";
import { FlameGlyph } from "@/lib/share-card/Parts";
import { PALETTES } from "@/lib/share-card/tokens";

export const alt = "Kudo : les compliments anonymes de ta communauté";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Aperçu du lien d'invitation (WhatsApp, TikTok, iMessage…) : nom de la communauté et compteur « 17/20 ». */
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
          backgroundImage: `radial-gradient(circle at 88% 20%, ${p.glow} 0%, rgba(237,102,54,0) 45%)`,
          fontFamily: "Inter",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <FlameGlyph size={64} id="og" />
          <div style={{ display: "flex", fontFamily: "Source Serif 4", fontWeight: 500, fontSize: 56, color: p.text }}>Kudo</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", fontWeight: 700, fontSize: 28, letterSpacing: 4, textTransform: "uppercase", color: p.muted }}>
            {promo?.label ?? "Ta communauté t'attend"}
          </div>
          <div style={{ display: "flex", fontFamily: "Source Serif 4", fontWeight: 500, fontSize: 76, lineHeight: 1.1, color: p.text, maxWidth: 980 }}>
            {line}
          </div>
          <div style={{ display: "flex", width: RAIL, height: 26, borderRadius: 999, backgroundColor: p.track }}>
            <div style={{ display: "flex", width: Math.max(40, Math.round(RAIL * ratio)), height: 26, borderRadius: 999, backgroundColor: p.flame }} />
          </div>
        </div>
        <div style={{ display: "flex", fontWeight: 500, fontSize: 32, color: p.muted }}>Des compliments anonymes, que du positif. 18 ans et plus.</div>
      </div>
    ),
    { ...size, fonts: await loadShareCardFonts() },
  );
}
