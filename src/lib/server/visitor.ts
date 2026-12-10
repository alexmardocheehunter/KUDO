import type { ServerConfig } from "./config";

/**
 * Cookie visiteur `fl_vid` : identifiant aléatoire posé par le serveur, lié au profil
 * à l'inscription. Sert (1) à ne compter qu'un clic d'invitation par visiteur,
 * (2) à mesurer le temps clic → premier vote, (3) à limiter à un compte par navigateur.
 * Ce n'est pas un contrôle infaillible : vider les cookies suffit à le contourner.
 */
export const VISITOR_COOKIE = "fl_vid";
export const PERSONAL_REFERRAL_COOKIE = "kudo_ref";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFERRAL_RE = /^[a-f0-9]{14}$/i;

export function readVisitorId(req: Request): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === VISITOR_COOKIE) {
      const v = rest.join("=").trim();
      return UUID_RE.test(v) ? v.toLowerCase() : null;
    }
  }
  return null;
}

export function newVisitorId(): string {
  return crypto.randomUUID();
}

export function readPersonalReferralCode(req: Request): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === PERSONAL_REFERRAL_COOKIE) {
      const value = rest.join("=").trim();
      return REFERRAL_RE.test(value) ? value.toLowerCase() : null;
    }
  }
  return null;
}

export function personalReferralSetCookie(code: string, config: Pick<ServerConfig, "isProduction">): string {
  const parts = [`${PERSONAL_REFERRAL_COOKIE}=${code}`, "Path=/", "Max-Age=2592000", "HttpOnly", "SameSite=Lax"];
  if (config.isProduction) parts.push("Secure");
  return parts.join("; ");
}

export function visitorSetCookie(id: string, config: Pick<ServerConfig, "isProduction">): string {
  const parts = [`${VISITOR_COOKIE}=${id}`, "Path=/", "Max-Age=31536000", "HttpOnly", "SameSite=Lax"];
  if (config.isProduction) parts.push("Secure");
  return parts.join("; ");
}

/**
 * Robots d'aperçu de lien (WhatsApp, Facebook, Telegram, Slack...) et outils : leurs « clics » ne comptent pas.
 * Attention : les navigateurs intégrés de TikTok / Instagram / Facebook sont de VRAIS utilisateurs
 * (leur user agent contient « TikTok », « Instagram », « FBAN ») et doivent être comptés.
 */
const BOT_RE =
  /[a-z]bot[/\s;)]|slackbot|telegrambot|discordbot|twitterbot|linkedinbot|\bbot\b|crawl|spider|facebookexternalhit|facebot|whatsapp\/|preview|embedly|pinterest|vkshare|skypeuripreview|headless|curl\/|wget|python-requests|node-fetch|undici|axios/i;

export function isPreviewBot(req: Request): boolean {
  const ua = req.headers.get("user-agent");
  return !ua || BOT_RE.test(ua);
}
