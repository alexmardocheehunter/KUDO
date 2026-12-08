import * as webpush from "web-push";
import type { PushPayload } from "@/lib/contracts/types";
import type { ServerConfig } from "./config";

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export type PushOutcome = "ok" | "gone" | "error";

/** Envoi d'une notification à un abonnement. Remplaçable dans les tests. */
export interface PushSender {
  send(target: PushTarget, payload: PushPayload): Promise<PushOutcome>;
}

/** Sender Web Push (clés VAPID en variables d'environnement). */
export function createWebPushSender(vapid: NonNullable<ServerConfig["vapid"]>): PushSender {
  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  return {
    async send(target, payload) {
      try {
        await webpush.sendNotification(
          { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
          JSON.stringify(payload),
          { TTL: 6 * 3600, urgency: "normal", timeout: 10_000 },
        );
        return "ok";
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        return status === 404 || status === 410 ? "gone" : "error";
      }
    },
  };
}

/** Sender inactif (VAPID non configuré) : n'envoie rien. */
export const disabledPushSender: PushSender = {
  async send() {
    return "error";
  },
};

// ─── Validation des endpoints (anti-SSRF) ────────────────────────────────
// Le serveur POSTe vers l'endpoint fourni par le navigateur : on n'accepte que
// les services push des navigateurs connus, en HTTPS.

const PUSH_HOST_PATTERNS: RegExp[] = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

export function isAllowedPushEndpoint(endpoint: string, extraHosts: string[] = []): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  if (url.port && url.port !== "443") return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOST_PATTERNS.some((re) => re.test(host)) || extraHosts.includes(host);
}
