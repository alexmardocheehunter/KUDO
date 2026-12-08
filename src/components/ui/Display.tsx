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
  tone?: "default" | "accent" | "flame" | "danger" | "success";
  className?: string;
}) {
  const tones = {
    default: "border border-line text-muted",
    accent: "bg-accent text-on-accent border border-transparent font-medium",
    flame: "border border-flame text-fg",
    danger: "border border-danger text-danger",
    success: "border border-success text-success",
  } as const;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-[13px] leading-6 whitespace-nowrap ${tones[tone]} ${className}`}>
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
  return <h2 className={`fl-label !font-sans ${className}`}>{children}</h2>;
}

/* ───────── Barre de score (rail + barre flamme) : voir ScoreBar.tsx ───────── */

export { ScoreBar };

/** Ligne de classement/score : nom en gras, catégorie en gris, barre flamme sur rail, valeur en gras + ▲. */
export function ScoreRow({
  title,
  subtitle,
  value,
  max,
  leading,
  className = "",
  index = 0,
}: {
  title: string;
  subtitle?: string;
  value: number;
  max: number;
  leading?: ReactNode;
  className?: string;
  index?: number;
}) {
  return (
    <div
      className={`a-rise a-stagger fl-card flex min-h-14 items-center gap-3 rounded-[22px] px-4 py-2.5 ${className}`}
      style={{ "--i": index } as CSSProperties}
    >
      {leading}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[17px] font-bold text-fg">{title}</span>
          {subtitle && <span className="shrink-0 text-[14px] text-muted">{subtitle}</span>}
        </div>
      </div>
      <div className="w-16 shrink-0">
        <ScoreBar value={value} max={max} />
      </div>
      <span className="fl-tabular flex w-12 shrink-0 items-baseline justify-end gap-1 text-[17px] font-bold text-fg">
        {value}
        <span aria-hidden="true" className="text-[10px] text-muted">
          ▲
        </span>
      </span>
    </div>
  );
}

/* ───────── Avatar (photo ou initiales) ───────── */

function hueFromName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h % 60; // teintes chaudes (0–60°)
}

export function Avatar({
  name,
  photoUrl,
  size = 48,
  className = "",
}: {
  name: string;
  photoUrl?: string | null;
  size?: number;
  className?: string;
}) {
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  const hue = hueFromName(name);
  const style: CSSProperties = { width: size, height: size, fontSize: size * 0.42 };
  if (photoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- photos déjà compressées (≤ 512 px) et servies par Supabase Storage
      <img
        src={photoUrl}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        draggable={false}
        className={`shrink-0 rounded-full object-cover ${className}`}
        style={style}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold ${className}`}
      style={{ ...style, background: `hsl(${hue} 55% 30%)`, color: "#fff1d6" }}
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
      <span className="mb-5 flex size-14 items-center justify-center rounded-full border border-line text-flame">
        <Icon name={icon} size={28} />
      </span>
      <h2 className="text-[26px] leading-[1.15] text-fg">{title}</h2>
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
      <span className="mb-5 flex size-14 items-center justify-center rounded-full border border-line text-danger">
        <Icon name="alert" size={28} />
      </span>
      <h2 className="text-[24px] leading-[1.15] text-fg">Petit souci</h2>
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

/** En-tête d'écran : titre serif + sous-titre muet, action à droite (cf. capture « Sujets »). */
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
        <Tag className="text-[32px] leading-[1.1] text-fg">{title}</Tag>
        {subtitle && <p className="mt-1 text-[17px] text-muted">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0 pt-1">{action}</div>}
    </header>
  );
}
