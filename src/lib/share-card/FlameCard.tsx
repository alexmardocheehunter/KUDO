import type { FlameCardProps } from "@/lib/contracts/types";
import { Backdrop, FlameGlyph, LinkButton, PromoPill, Wordmark, palette, questionSize } from "./Parts";
import { CARD_HEIGHT, CARD_WIDTH, SAFE_BOTTOM, SAFE_TOP, SANS, SERIF } from "./tokens";

/**
 * Carte « Kudo » 1080×1920 (statut WhatsApp / TikTok) : modèle graphique, sans photo.
 * Anonymat : jamais le nom du votant. On montre la question et la communauté, JAMAIS un décompte de Kudos reçus
 * (pas d'affichage public des votes) : `flameCount` du contrat est volontairement ignoré.
 */
export function FlameCard({ question, promoLabel, inviteLink, theme }: FlameCardProps) {
  const p = palette(theme);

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
          Quelqu&apos;un de ma communauté m&apos;a choisi(e)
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
      </div>

      <LinkButton p={p} link={inviteLink} caption="Et toi, qui te choisit ? Rejoins la communauté" />
    </div>
  );
}
