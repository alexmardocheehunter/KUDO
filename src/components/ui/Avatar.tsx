"use client";

import { useState, type CSSProperties } from "react";

function hueFromName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h % 60; // teintes chaudes (0–60°)
}

/**
 * Avatar : la photo de profil quand il y en a une (servie par /api/photos/{id}?v=…, réservée aux membres de la communauté),
 * sinon une pastille avec l'initiale en italique. Si la photo ne charge pas (retirée, réseau), on retombe sur l'initiale.
 */
export function Avatar({
  name,
  size = 48,
  className = "",
  photoUrl,
}: {
  name: string;
  size?: number;
  className?: string;
  photoUrl?: string | null;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (photoUrl && failedUrl !== photoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- photo privée servie par notre API (cookies), pas d'optimisation d'image possible
      <img
        src={photoUrl}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailedUrl(photoUrl)}
        className={`inline-block shrink-0 rounded-full bg-tint object-cover ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }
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
