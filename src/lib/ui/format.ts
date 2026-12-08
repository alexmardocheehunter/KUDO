/** Formats d'affichage (français). Aucune dépendance. */

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** « il y a 3 h », « hier », « il y a 2 j »… */
export function timeAgo(iso: string, now: number): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.floor(h / 24);
  if (d === 1) return "hier";
  return `il y a ${d} j`;
}

const DATE_FMT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const DATE_TIME_FMT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function shortDate(iso: string): string {
  return DATE_FMT.format(new Date(iso));
}

export function shortDateTime(iso: string): string {
  return DATE_TIME_FMT.format(new Date(iso));
}

/** « lundi dans 3 j » pour la remise à zéro du classement. */
export function daysUntil(iso: string, now: number): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 86_400_000));
}

export function plural(n: number, one: string, many: string): string {
  return n > 1 ? many : one;
}

/** « flamme.app/j/ab12 » à partir d'une URL complète. */
export function prettyLink(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

export function percent(v: number): string {
  return `${Math.round(v * 100)} %`;
}
