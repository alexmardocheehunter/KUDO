import type { FlameCardProps } from "@/lib/contracts/types";
import { Backdrop, FlameGlyph, LinkButton, PromoPill, Wordmark, palette, questionSize } from "./Parts";
import { CARD_HEIGHT, CARD_WIDTH, SAFE_BOTTOM, SAFE_TOP, SANS, SERIF } from "./tokens";

/**
 * Carte « flamme » 1080×1920 (statut WhatsApp / TikTok).
 * Anonymat : jamais le nom du votant ; on montre la question, la promo et le nombre de flammes du joueur.
 */
export function FlameCard({ question, promoLabel, flameCount, inviteLink, theme }: FlameCardProps) {
  const p = palette(theme);
  const count = Math.max(0, Math.round(flameCount));
  const countLabel = count <= 1 ? `${count} flamme` : `${count} flammes`;

  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
        paddingTop: SAFE_TOP,
        paddingBottom: SAFE_BOTTOM,
        paddingLeft: 84,
        paddingRight: 84,
        backgroundColor: p.bg,
        fontFamily: SANS,
      }}
    >
      <Backdrop p={p} />

      <Wordmark p={p} />

      <div style={{ display: "flex", flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center", width: "100%" }}>
        <FlameGlyph size={250} id="hero" />

        <div
          style={{
            display: "flex",
            marginTop: 40,
            fontFamily: SANS,
            fontWeight: 700,
            fontSize: 32,
            letterSpacing: 5,
            textTransform: "uppercase",
            color: p.muted,
            textAlign: "center",
          }}
        >
          Quelqu&apos;un de ma promo m&apos;a choisi(e)
        </div>

        <div
          style={{
            display: "flex",
            marginTop: 36,
            maxWidth: 912,
            textAlign: "center",
            justifyContent: "center",
            fontFamily: SERIF,
            fontWeight: 500,
            fontSize: questionSize(question),
            lineHeight: 1.14,
            color: p.text,
            letterSpacing: -1,
          }}
        >
          {question}
        </div>

        <div style={{ display: "flex", marginTop: 56 }}>
          <PromoPill p={p} label={promoLabel} size={promoLabel.length > 40 ? 30 : 38} />
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 36 }}>
          <FlameGlyph size={52} id="cnt" />
          <div style={{ display: "flex", fontFamily: SANS, fontWeight: 700, fontSize: 46, color: p.text }}>{countLabel}</div>
        </div>
      </div>

      <LinkButton p={p} link={inviteLink} caption="Et toi, qui te choisit ? Rejoins la promo" />
    </div>
  );
}
