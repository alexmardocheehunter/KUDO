"use client";

import { useSyncExternalStore } from "react";
import { API_MOCKS, deletePushSubscription, putPushSubscription } from "@/lib/api";
import { readNotifPermission, readPlatform, type NotifPermission } from "./platform";

/**
 * PWA : service worker, demande d'installation (Android) et abonnement aux notifications.
 * Principe de la spec : NOTRE fenêtre d'abord, la vraie demande du navigateur seulement au clic sur « Activer ».
 */

// ───────── Service worker ─────────

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  } catch {
    return null;
  }
}

// ───────── Installation (beforeinstallprompt) ─────────

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    /** Posé par le script inline du layout (capté avant l'hydratation). */
    __flBip?: BeforeInstallPromptEvent;
  }
}

function subscribeBip(cb: () => void) {
  window.addEventListener("fl-bip", cb);
  window.addEventListener("appinstalled", cb);
  return () => {
    window.removeEventListener("fl-bip", cb);
    window.removeEventListener("appinstalled", cb);
  };
}

/** Vrai quand Chrome (Android) nous a confié la vraie demande d'installation. */
export function useCanPromptInstall(): boolean {
  return useSyncExternalStore(
    subscribeBip,
    () => !!window.__flBip,
    () => false,
  );
}

/** Ouvre la vraie demande d'installation du navigateur (à appeler dans un clic). */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const bip = window.__flBip;
  if (!bip) return "unavailable";
  try {
    await bip.prompt();
    const { outcome } = await bip.userChoice;
    window.__flBip = undefined;
    window.dispatchEvent(new Event("fl-bip"));
    return outcome;
  } catch {
    return "dismissed";
  }
}

// ───────── Notifications push ─────────

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function b64(buf: ArrayBuffer | null): string {
  if (!buf) return "";
  let s = "";
  new Uint8Array(buf).forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function subscribePerm(cb: () => void) {
  window.addEventListener("fl-perm", cb);
  return () => window.removeEventListener("fl-perm", cb);
}

/** Permission de notification courante (se met à jour après notre demande). */
export function useNotifPermission(): NotifPermission {
  return useSyncExternalStore(subscribePerm, readNotifPermission, () => "default" as NotifPermission);
}

export type PushResult = "enabled" | "denied" | "unsupported" | "error";

/**
 * Demande la permission, s'abonne avec la clé publique VAPID puis enregistre l'abonnement côté serveur.
 * En mode simulé : aucune API du navigateur n'est touchée (la démo marche partout, iPhone compris).
 */
export async function enablePush(): Promise<PushResult> {
  if (API_MOCKS) {
    try {
      sessionStorage.setItem("fl_mock_perm", "granted");
    } catch {
      /* ignore */
    }
    await putPushSubscription({ endpoint: "https://push.example/mock", keys: { p256dh: "mock", auth: "mock" } });
    window.dispatchEvent(new Event("fl-perm"));
    return "enabled";
  }
  if (!readPlatform().pushSupported) return "unsupported";
  const vapid = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!vapid) return "error";
  try {
    const permission = await Notification.requestPermission();
    window.dispatchEvent(new Event("fl-perm"));
    if (permission !== "granted") return "denied";
    await registerServiceWorker();
    const ready = await navigator.serviceWorker.ready;
    const sub =
      (await ready.pushManager.getSubscription()) ??
      (await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapid) }));
    await putPushSubscription({
      endpoint: sub.endpoint,
      keys: { p256dh: b64(sub.getKey("p256dh")), auth: b64(sub.getKey("auth")) },
    });
    return "enabled";
  } catch {
    return "error";
  }
}

export async function disablePush(): Promise<void> {
  if (!API_MOCKS && "serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      await sub?.unsubscribe();
    } catch {
      /* ignore */
    }
  }
  await deletePushSubscription();
}

/**
 * Au retour dans l'appli : si la permission est accordée mais que le serveur ne le sait plus
 * (abonnement expiré, nouvel appareil…), on réabonne en silence.
 */
export async function resyncPushIfNeeded(serverSaysEnabled: boolean): Promise<void> {
  if (API_MOCKS || serverSaysEnabled) return;
  if (readNotifPermission() !== "granted" || !readPlatform().pushSupported) return;
  await enablePush();
}
