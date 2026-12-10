"use client";

import { useSyncExternalStore } from "react";

/**
 * Accès sûr à localStorage (navigation privée, stockage plein, rendu serveur) + hook réactif.
 * Les clés de Kudo (ex-Flamme, préfixe technique conservé) commencent toutes par `fl_`.
 */

const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

export function lsGet(key: string): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function lsSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* stockage indisponible : on ignore */
  }
  notify();
}

export function lsRemove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
  notify();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key.startsWith("fl_")) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

/** Valeur d'une clé localStorage (null côté serveur et avant hydratation). */
export function useStoredString(key: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => lsGet(key),
    () => null,
  );
}

/** Vrai une fois hydraté côté navigateur (faux au rendu serveur). */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

/** « Plus tard » : repousse une fenêtre jusqu'au lendemain 00:00 (heure locale). */
export function snoozeUntilTomorrow(name: string) {
  const d = new Date();
  d.setHours(24, 0, 0, 0);
  lsSet(`fl_snooze_${name}`, String(d.getTime()));
}

export function isSnoozed(name: string): boolean {
  const raw = lsGet(`fl_snooze_${name}`);
  if (!raw) return false;
  return Number(raw) > Date.now();
}
