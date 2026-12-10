import type { FlameCardProps } from "@/lib/contracts/types";
import { AccentText, Backdrop, KudoSymbol, LinkButton, PromoPill, Wordmark, palette, questionSize } from "./Parts";
import { CARD_HEIGHT, CARD_WIDTH, SAFE_BOTTOM, SAFE_TOP, SERIF, type CardAccent } from "./tokens";

/**
 * Carte « Kudo » 1080×1920 (statut WhatsApp / TikTok) : modèle graphique de la marque « La Voix », sans photo
 * (la photo locale facultative est reportée après le pilote, voir docs/FRONTEND.md).
 * Anonymat : jamais le nom du votant. On montre la question et la communauté, JAMAIS un décompte de Kudos reçus
 * (pas d'affichage public des votes) : `flameCount` du contrat est volontairement ignoré.
 * `accent` (corail par défaut) n'est pas dans le contrat : le serveur n'en passe pas, la carte reste corail.
 */
export function FlameCard({ question, promoLabel, inviteLink, theme, accent }: FlameCardProps & { accent?: CardAccent }) {
  const p = palette(theme, accent);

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
        <KudoSymbol size={250} p={p} rings />

        <div
          style={{
            display: "flex",
            marginTop: 44,
            fontFamily: SERIF,
            fontWeight: 400,
            fontSize: 30,
            letterSpacing: 4.2,
            textTransform: "uppercase",
            color: p.muted,
            textAlign: "center",
          }}
        >
          Ma communauté a voté
        </div>

        <div style={{ display: "flex", marginTop: 34 }}>
          <AccentText text={question} p={p} size={questionSize(question)} lineHeight={1.12} />
        </div>

        <div style={{ display: "flex", marginTop: 56 }}>
          <PromoPill p={p} label={promoLabel} size={promoLabel.length > 40 ? 30 : 36} />
        </div>
      </div>

      <LinkButton p={p} link={inviteLink} caption="Et toi, qui te choisit ? Rejoins la communauté." />
    </div>
  );
}
