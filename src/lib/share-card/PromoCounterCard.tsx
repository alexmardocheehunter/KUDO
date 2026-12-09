import type { PromoCounterCardProps } from "@/lib/contracts/types";
import { AccentText, Backdrop, LinkButton, Wordmark, palette } from "./Parts";
import { CARD_HEIGHT, CARD_WIDTH, SAFE_BOTTOM, SAFE_TOP, SERIF, type CardAccent } from "./tokens";

const RAIL = 912;

/**
 * Carte « compteur de communauté » 1080×1920 : « 17/20 pour ouvrir », à poster pour faire venir des personnes de 18 ans et plus.
 * Sans promesse de déblocage. Le compteur est celui de la COMMUNAUTÉ (membres / seuil), jamais un nombre de Kudos ni de votes.
 */
export function PromoCounterCard({ promoLabel, memberCount, openThreshold, inviteLink, theme, accent }: PromoCounterCardProps & { accent?: CardAccent }) {
  const p = palette(theme, accent);
  const threshold = Math.max(1, openThreshold);
  const count = Math.max(0, memberCount);
  const missing = Math.max(0, threshold - count);
  const ratio = Math.min(1, count / threshold);
  const open = missing === 0;
  const fill = Math.max(open ? RAIL : 64, Math.round(RAIL * ratio));
  const headline = open ? "La communauté est ouverte !" : missing === 1 ? "Plus qu'une personne pour ouvrir !" : `Encore ${missing} personnes pour ouvrir`;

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
        fontFamily: SERIF,
      }}
    >
      <Backdrop p={p} />

      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }}>
        <Wordmark p={p} size={92} />
        <AccentText text="La hype se vote ici." p={p} size={36} lineHeight={1.2} />
      </div>

      <div style={{ display: "flex", flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center", width: "100%" }}>
        <div
          style={{
            display: "flex",
            fontFamily: SERIF,
            fontWeight: 400,
            fontSize: 30,
            letterSpacing: 4.2,
            textTransform: "uppercase",
            color: p.muted,
            textAlign: "center",
            maxWidth: 912,
            justifyContent: "center",
          }}
        >
          {promoLabel}
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", marginTop: 36 }}>
          <div style={{ display: "flex", fontFamily: SERIF, fontWeight: 400, fontSize: 320, lineHeight: 1, color: p.text, letterSpacing: -8 }}>{count}</div>
          <div style={{ display: "flex", fontFamily: SERIF, fontWeight: 400, fontStyle: "italic", fontSize: 150, lineHeight: 1.2, color: p.accText, marginLeft: 12 }}>
            {`/${threshold}`}
          </div>
        </div>

        <div style={{ display: "flex", marginTop: 52, width: RAIL, height: 36, borderRadius: 999, backgroundColor: p.track }}>
          <div style={{ display: "flex", width: fill, height: 36, borderRadius: 999, backgroundColor: p.acc }} />
        </div>

        <div style={{ display: "flex", marginTop: 60 }}>
          <AccentText text={headline} p={p} size={80} lineHeight={1.12} />
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "center",
            marginTop: 44,
            maxWidth: 800,
            textAlign: "center",
            fontFamily: SERIF,
            fontWeight: 400,
            fontSize: 40,
            lineHeight: 1.3,
            color: p.muted,
          }}
        >
          {open ? "Les sondages sont lancés" : "Les sondages démarrent dès que la communauté est ouverte"}
        </div>
      </div>

      <LinkButton p={p} link={inviteLink} caption="Rejoins la communauté, c'est anonyme." />
    </div>
  );
}
