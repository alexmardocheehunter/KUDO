/** Configuration serveur lue dans les variables d'environnement (jamais de secret en dur). */
export interface ServerConfig {
  /** URL publique du site, sans slash final (liens d'invitation, cartes de partage). */
  siteUrl: string;
  /** E-mails admin (minuscules). L'admin doit aussi avoir lié son compte Google. */
  adminEmails: Set<string>;
  /** Secret du dispatcher /api/cron/dispatch (en-tête Authorization: Bearer ...). */
  cronSecret: string | null;
  /** Clés VAPID pour Web Push ; null = envoi de notifications désactivé. */
  vapid: { publicKey: string; privateKey: string; subject: string } | null;
  /** Un seul compte par navigateur (cookie fl_vid). Désactiver uniquement pour des tests manuels. */
  singleAccountPerBrowser: boolean;
  /** Sel pour hacher les adresses IP des limites de débit (aucune IP en clair en base). */
  /** null en production sans `RATE_LIMIT_SALT` valide : les limiteurs par IP refusent alors de fonctionner (jamais de sel public). */
  rateLimitSalt: string | null;
  /** Hôtes push supplémentaires acceptés (en plus de FCM, Mozilla, Apple, Windows). */
  pushExtraHosts: string[];
  isProduction: boolean;
  /**
   * Environnement Vercel (`VERCEL_ENV` : production | preview | development) ; null hors Vercel.
   * Sert à refuser le code de démonstration en production.
   */
  vercelEnv: string | null;
  /** Photos de profil : désactivées sauf `PHOTOS_ENABLED=1|true` (absent = désactivées, routes en 410). */
  photosEnabled: boolean;
}

/** Code d'invitation de la communauté de démonstration (seed local) : refusé en production. */
export const DEMO_INVITE_CODE = "demo2026";

/** Production Vercel (`VERCEL_ENV=production`). `next start` en local ou un déploiement de prévisualisation ne comptent pas. */
export function isVercelProduction(c: Pick<ServerConfig, "vercelEnv">): boolean {
  return c.vercelEnv === "production";
}

export function isDemoCode(code: string): boolean {
  return code.trim().toLowerCase() === DEMO_INVITE_CODE;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const site = (env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").trim().replace(/\/+$/, "");
  const publicKey = env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const subject = env.VAPID_SUBJECT?.trim() || "mailto:contact@example.com";
  const placeholder = (v: string) => /placeholder/i.test(v);
  return {
    siteUrl: site,
    adminEmails: new Set(
      (env.ADMIN_EMAILS ?? "")
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    ),
    cronSecret: env.CRON_SECRET?.trim() && !placeholder(env.CRON_SECRET) ? env.CRON_SECRET.trim() : null,
    vapid:
      publicKey && privateKey && !placeholder(publicKey) && !placeholder(privateKey)
        ? { publicKey, privateKey, subject }
        : null,
    singleAccountPerBrowser: env.SINGLE_ACCOUNT_PER_BROWSER !== "0",
    rateLimitSalt:
      env.RATE_LIMIT_SALT?.trim() && !placeholder(env.RATE_LIMIT_SALT) ? env.RATE_LIMIT_SALT.trim() : env.NODE_ENV === "production" ? null : "kudo-dev-salt",
    pushExtraHosts: (env.PUSH_EXTRA_HOSTS ?? "")
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
    isProduction: env.NODE_ENV === "production",
    vercelEnv: env.VERCEL_ENV?.trim().toLowerCase() || null,
    photosEnabled: /^(1|true)$/i.test(env.PHOTOS_ENABLED?.trim() ?? ""),
  };
}
