import type { FlameCardProps, PromoCounterCardProps } from "@/lib/contracts/types";

/**
 * Rendu PROVISOIRE des cartes de partage (1080×1920), compatible satori / `next/og`
 * (display:flex partout, styles en ligne, aucune police externe : police par défaut de `next/og`).
 * Utilisé uniquement si les composants du front (src/lib/share-card/) ou leurs polices
 * ne peuvent pas être rendus : le partage ne doit jamais tomber en panne.
 */

const W = 1080;
const H = 1920;

const COLORS = {
  dark: { bg: "#0E0D0B", text: "#FAFAF2", muted: "#A9A697", accent: "#F6CB4E", onAccent: "#0E0D0B", flame: "#ED6636" },
  light: { bg: "#F4EDE0", text: "#1A1814", muted: "#6B665A", accent: "#F6CB4E", onAccent: "#1A1814", flame: "#ED6636" },
} as const;

function Frame({ theme, children }: { theme: "dark" | "light"; children: React.ReactNode }) {
  const c = COLORS[theme];
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: W,
        height: H,
        padding: "230px 84px 320px 84px",
        backgroundColor: c.bg,
        color: c.text,
      }}
    >
      <div style={{ display: "flex", fontSize: 64, fontWeight: 700, color: c.flame, letterSpacing: 2 }}>Kudo</div>
      {children}
    </div>
  );
}

function LinkPill({ theme, link }: { theme: "dark" | "light"; link: string }) {
  const c = COLORS[theme];
  return (
    <div
      style={{
        display: "flex",
        marginTop: 80,
        padding: "28px 56px",
        borderRadius: 999,
        backgroundColor: c.accent,
        color: c.onAccent,
        fontSize: 44,
        fontWeight: 700,
      }}
    >
      {link}
    </div>
  );
}

export function FallbackFlameCard({ question, promoLabel, flameCount, inviteLink, theme }: FlameCardProps) {
  const c = COLORS[theme];
  const n = Math.max(0, Math.round(flameCount));
  return (
    <Frame theme={theme}>
      <div style={{ display: "flex", marginTop: 160, fontSize: 34, color: c.muted, textAlign: "center" }}>
        Quelqu&apos;un de ma communauté m&apos;a envoyé un Kudo
      </div>
      <div style={{ display: "flex", marginTop: 40, fontSize: 72, fontWeight: 700, textAlign: "center", justifyContent: "center" }}>
        {question}
      </div>
      <div style={{ display: "flex", marginTop: 60, fontSize: 40, color: c.muted }}>{promoLabel}</div>
      <div style={{ display: "flex", marginTop: 40, fontSize: 56, fontWeight: 700, color: c.flame }}>
        {n <= 1 ? `${n} Kudo` : `${n} Kudos`}
      </div>
      <LinkPill theme={theme} link={inviteLink} />
    </Frame>
  );
}

export function FallbackPromoCounterCard({ promoLabel, memberCount, openThreshold, inviteLink, theme }: PromoCounterCardProps) {
  const c = COLORS[theme];
  const missing = Math.max(0, openThreshold - memberCount);
  return (
    <Frame theme={theme}>
      <div style={{ display: "flex", marginTop: 160, fontSize: 40, color: c.muted }}>{promoLabel}</div>
      <div style={{ display: "flex", marginTop: 40, fontSize: 220, fontWeight: 700, color: c.flame }}>
        {`${memberCount}/${openThreshold}`}
      </div>
      <div style={{ display: "flex", marginTop: 20, fontSize: 52, fontWeight: 700, textAlign: "center", justifyContent: "center" }}>
        {missing === 0 ? "La communauté est ouverte !" : `Plus que ${missing} pour ouvrir la communauté`}
      </div>
      <LinkPill theme={theme} link={inviteLink} />
    </Frame>
  );
}
