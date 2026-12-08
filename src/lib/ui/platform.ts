"use client";

import { useSyncExternalStore } from "react";
import { detectInAppBrowser, type DeviceOs, type InAppBrowserInfo } from "@/lib/inapp-browser";
import { API_MOCKS } from "@/lib/api/client";

/**
 * Plateforme du joueur : système, navigateur intégré, application installée (mode standalone), push possible.
 * Lecture seule côté navigateur ; `null` pendant le rendu serveur.
 */
export interface PlatformInfo {
  os: DeviceOs | "desktop";
  mobile: boolean;
  /** Ouvert depuis l'écran d'accueil (PWA installée). */
  standalone: boolean;
  inApp: InAppBrowserInfo;
  /** Service worker + Push + Notification disponibles dans ce contexte. */
  pushSupported: boolean;
}

let cached: PlatformInfo | null = null;
let cachedSig = "";

/** En mode simulé uniquement : `?fl_platform=ios|android|tiktok|instagram|ios-installed|desktop` pour tester chaque fenêtre. */
function override(): string | null {
  if (!API_MOCKS) return null;
  try {
    const q = new URLSearchParams(location.search).get("fl_platform");
    if (q) sessionStorage.setItem("fl_platform", q);
    return sessionStorage.getItem("fl_platform");
  } catch {
    return null;
  }
}

function compute(): PlatformInfo {
  const forced = override();
  if (forced) {
    const none: InAppBrowserInfo = { isInApp: false, name: null, os: "other" };
    switch (forced) {
      case "ios":
        return { os: "ios", mobile: true, standalone: false, inApp: { ...none, os: "ios" }, pushSupported: false };
      case "ios-installed":
        return { os: "ios", mobile: true, standalone: true, inApp: { ...none, os: "ios" }, pushSupported: true };
      case "android":
        return { os: "android", mobile: true, standalone: false, inApp: { ...none, os: "android" }, pushSupported: true };
      case "tiktok":
        return { os: "android", mobile: true, standalone: false, inApp: { isInApp: true, name: "TikTok", os: "android" }, pushSupported: false };
      case "instagram":
        return { os: "ios", mobile: true, standalone: false, inApp: { isInApp: true, name: "Instagram", os: "ios" }, pushSupported: false };
      case "desktop":
        return { os: "desktop", mobile: false, standalone: false, inApp: none, pushSupported: true };
    }
  }
  const ua = navigator.userAgent;
  const inApp = detectInAppBrowser(ua);
  let os: PlatformInfo["os"] = inApp.os === "other" ? "desktop" : inApp.os;
  if (os === "desktop" && /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) os = "ios"; // iPadOS
  const standalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const pushSupported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  return { os, mobile: os !== "desktop", standalone, inApp, pushSupported };
}

function snapshot(): PlatformInfo {
  const p = compute();
  const sig = JSON.stringify(p);
  if (sig !== cachedSig) {
    cachedSig = sig;
    cached = p;
  }
  return cached as PlatformInfo;
}

function subscribe(cb: () => void) {
  const mq = window.matchMedia?.("(display-mode: standalone)");
  mq?.addEventListener?.("change", cb);
  return () => mq?.removeEventListener?.("change", cb);
}

export function usePlatform(): PlatformInfo | null {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}

/** Lecture ponctuelle (dans un gestionnaire d'événement). */
export function readPlatform(): PlatformInfo {
  return snapshot();
}

export type NotifPermission = NotificationPermission | "unsupported";

export function readNotifPermission(): NotifPermission {
  if (API_MOCKS) {
    try {
      return (sessionStorage.getItem("fl_mock_perm") as NotifPermission | null) ?? "default";
    } catch {
      return "default";
    }
  }
  if (typeof Notification === "undefined") return "unsupported";
  return Notification.permission;
}
