import type { PromoCounterCardProps } from "@/lib/contracts/types";
import { Backdrop, LinkButton, Wordmark, palette } from "./Parts";
import { CARD_HEIGHT, CARD_WIDTH, SAFE_BOTTOM, SAFE_TOP, SANS, SERIF } from "./tokens";

const RAIL = 912;

/** Carte « compteur de communauté » 1080×1920 : « 17/20 pour ouvrir », à poster pour faire venir des personnes de 18 ans et plus. Sans promesse de déblocage. */
export function PromoCounterCard({ promoLabel, memberCount, openThreshold, inviteLink, theme }: PromoCounterCardProps) {
  const p = palette(theme);
  const threshold = Math.max(1, openThreshold);
  const count = Math.max(0, memberCount);
  const missing = Math.max(0, threshold - count);
  const ratio = Math.min(1, count / threshold);
  const open = missing === 0;
  const fill = Math.max(open ? RAIL : 64, Math.round(RAIL * ratio));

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
        <div
          style={{
            display: "flex",
            fontFamily: SANS,
            fontWeight: 700,
            fontSize: 32,
            letterSpacing: 5,
            textTransform: "uppercase",
            color: p.muted,
            textAlign: "center",
          }}
        >
          {promoLabel}
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", marginTop: 40 }}>
          <div style={{ display: "flex", fontFamily: SERIF, fontWeight: 500, fontSize: 330, lineHeight: 1, color: p.text, letterSpacing: -8 }}>{count}</div>
          <div style={{ display: "flex", fontFamily: SERIF, fontWeight: 500, fontSize: 150, lineHeight: 1.2, color: p.muted, marginLeft: 12 }}>
            {`/${threshold}`}
          </div>
        </div>

        <div style={{ display: "flex", marginTop: 56, width: RAIL, height: 40, borderRadius: 999, backgroundColor: p.track }}>
          <div style={{ display: "flex", width: fill, height: 40, borderRadius: 999, backgroundColor: p.flame }} />
        </div>

        <div
          style={{
            display: "flex",
            marginTop: 64,
            maxWidth: 912,
            textAlign: "center",
            justifyContent: "center",
            fontFamily: SERIF,
            fontWeight: 500,
            fontSize: 84,
            lineHeight: 1.12,
            color: p.text,
            letterSpacing: -1,
          }}
        >
          {open ? "La communauté est ouverte !" : missing === 1 ? "Plus qu'une personne pour ouvrir !" : `Encore ${missing} personnes pour ouvrir`}
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "center",
            marginTop: 44,
            maxWidth: 800,
            textAlign: "center",
            fontFamily: SANS,
            fontWeight: 500,
            fontSize: 42,
            lineHeight: 1.3,
            color: p.muted,
          }}
        >
          {open ? "Les sondages sont lancés" : "Les sondages démarrent dès que la communauté est ouverte"}
        </div>
      </div>

      <LinkButton p={p} link={inviteLink} caption="Rejoins la communauté, c'est anonyme" />
    </div>
  );
}
