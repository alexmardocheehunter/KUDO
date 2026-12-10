"use client";

import { useEffect, useState, type CSSProperties } from "react";

/**
 * Rail + barre d'encre (« meter » de la marque). La barre se remplit à l'arrivée (transform seulement : la largeur n'est jamais animée).
 */
export function ScoreBar({
  value,
  max = 1,
  className = "h-2",
  label,
}: {
  value: number;
  max?: number;
  className?: string;
  /** Si fourni, la barre est exposée comme `progressbar` (compteur de promo). */
  label?: string;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const p = ready ? Math.max(0, Math.min(1, max === 0 ? 0 : value / max)) : 0;
  const style = { "--fl-from": `${(p - 1) * 100}%` } as CSSProperties;
  const a11y = label
    ? { role: "progressbar" as const, "aria-label": label, "aria-valuemin": 0, "aria-valuemax": max, "aria-valuenow": value }
    : { role: "presentation" as const };
  return (
    <div className={`fl-bar-rail ${className}`} {...a11y}>
      <div className="fl-bar-fill" style={style} />
    </div>
  );
}
