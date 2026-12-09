import type { CSSProperties, ElementType, ReactNode } from "react";
import { Button } from "./Button";
import { ScoreBar } from "./ScoreBar";
import { Icon, type IconName } from "./Icon";

/* ───────── Pilule d'état (« à confirmer ») ───────── */

export function Pill({
  children,
  tone = "default",
  className = "",
}: {
  children: ReactNode;
  /** default = badge à contour ; accent = encre (« Ambassadeur ») ; flame = « Nouveau » (teinte du thème) ; ok = « Vote enregistré ». */
  tone?: "default" | "accent" | "flame" | "danger" | "success" | "warning";
  className?: string;
}) {
  const tones = {
    default: "border border-line text-fg",
    accent: "bg-ink text-on-ink border border-transparent",
    flame: "bg-tint text-acc-text border border-transparent",
    danger: "bg-danger-bg text-danger border border-transparent",
    success: "bg-success-bg text-success border border-transparent",
    warning: "bg-warning-bg text-warning border border-transparent",
  } as const;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-[8px] px-3 py-[7px] text-[13px] leading-none whitespace-nowrap ${tones[tone]} ${className}`}>
      {children}
    </span>
  );
}

/* ───────── Carte ───────── */

export function Card({
  children,
  className = "",
  as: Tag = "div",
  style,
}: {
  children: ReactNode;
  className?: string;
  as?: ElementType;
  style?: CSSProperties;
}) {
  return (
    <Tag className={`fl-card p-4 ${className}`} style={style}>
      {children}
    </Tag>
  );
}

export function SectionLabel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <h2 className={`fl-label ${className}`}>{children}</h2>;
}

/* ───────── Barre de progression (rail + barre) : voir ScoreBar.tsx ───────── */

export { ScoreBar };

/* ───────── Avatar graphique (initiale italique sur pastille chaude, aucune photo) ───────── */

function hueFromName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h % 60; // teintes chaudes (0–60°)
}

/** Aucune photo dans Kudo : l'avatar est toujours graphique (initiale + teinte dérivée du prénom). */
export function Avatar({ name, size = 48, className = "" }: { name: string; size?: number; className?: string }) {
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  const hue = hueFromName(name);
  const style: CSSProperties = { width: size, height: size, fontSize: size * 0.42 };
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full italic ${className}`}
      style={{ ...style, background: `linear-gradient(135deg, hsl(${hue} 52% 36%), hsl(${(hue + 18) % 360} 48% 24%))`, color: "#ffffff" }}
    >
      {initial}
    </span>
  );
}

/* ───────── Squelette de chargement ───────── */

export function Skeleton({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return <div aria-hidden="true" className={`fl-skeleton ${className}`} style={style} />;
}

/* ───────── États vides / erreur ───────── */

export function EmptyState({
  icon = "flame",
  title,
  children,
  action,
}: {
  icon?: IconName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="a-fade mx-auto flex max-w-sm flex-col items-center px-6 py-12 text-center">
      <span className="mb-5 flex size-14 items-center justify-center rounded-[var(--r-lg)] bg-tint text-fg-strong">
        <Icon name={icon} size={28} />
      </span>
      <h2 className="text-[28px] leading-[1.15] text-fg-strong">{title}</h2>
      {children && <div className="mt-3 text-[17px] leading-relaxed text-muted">{children}</div>}
      {action && <div className="mt-6 w-full">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message = "Oups, ça n'a pas chargé.",
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="a-fade mx-auto flex max-w-sm flex-col items-center px-6 py-12 text-center">
      <span className="mb-5 flex size-14 items-center justify-center rounded-[var(--r-lg)] bg-danger-bg text-danger">
        <Icon name="alert" size={28} />
      </span>
      <h2 className="text-[24px] leading-[1.15] text-fg-strong">Petit souci</h2>
      <p className="mt-3 text-[17px] leading-relaxed text-muted">{message}</p>
      {onRetry && (
        <div className="mt-6">
          <Button variant="secondary" icon="refresh" onClick={onRetry}>
            Réessayer
          </Button>
        </div>
      )}
    </div>
  );
}

/** En-tête d'écran : titre en Georgia + sous-titre atténué, action à droite. */
export function ScreenHeader({
  title,
  subtitle,
  action,
  as: Tag = "h1",
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  as?: "h1" | "h2";
}) {
  return (
    <header className="flex items-start justify-between gap-3 px-4 pt-5 pb-3">
      <div className="min-w-0">
        <Tag className="text-[34px] leading-[1.08] text-fg-strong">{title}</Tag>
        {subtitle && <p className="mt-1 text-[17px] text-muted">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0 pt-1">{action}</div>}
    </header>
  );
}
