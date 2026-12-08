"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * Petits hooks maison (pas de bibliothèque de données : on garde le JS léger).
 * Écrits pour respecter les règles react-hooks (pas de setState synchrone dans un effet).
 */

export interface AsyncState<T> {
  data: T | undefined;
  error: unknown;
  /** Premier chargement (ou changement de clé) en cours. */
  loading: boolean;
  /** Une relecture est en cours (les anciennes données restent affichées). */
  refreshing: boolean;
  reload: () => void;
  /** Remplace les données localement (mise à jour optimiste). */
  mutate: (updater: (cur: T | undefined) => T | undefined) => void;
}

interface Slot<T> {
  key: string;
  data?: T;
  error?: unknown;
  done: boolean;
}

/**
 * Charge `fn()` au montage et à chaque changement de `key`. `reload()` relit sans vider l'écran.
 */
export function useAsync<T>(fn: () => Promise<T>, key = "default"): AsyncState<T> {
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  const [tick, setTick] = useState(0);
  const [slot, setSlot] = useState<Slot<T>>({ key: "", done: false });
  const runKey = `${key}#${tick}`;

  useEffect(() => {
    let alive = true;
    fnRef.current().then(
      (data) => alive && setSlot({ key: runKey, data, done: true }),
      (error) => alive && setSlot((s) => ({ key: runKey, data: s.data, error, done: true })),
    );
    return () => {
      alive = false;
    };
  }, [runKey]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const mutate = useCallback(
    (updater: (cur: T | undefined) => T | undefined) => setSlot((s) => ({ ...s, data: updater(s.data) })),
    [],
  );

  const settled = slot.key === runKey;
  const hasData = slot.data !== undefined;
  return {
    data: slot.data,
    error: settled ? slot.error : undefined,
    loading: !hasData && !(settled && slot.error),
    refreshing: !settled && hasData,
    reload,
    mutate,
  };
}

/** setInterval qui lit toujours la dernière fonction. `ms = null` met en pause. */
export function useInterval(cb: () => void, ms: number | null) {
  const ref = useRef(cb);
  useEffect(() => {
    ref.current = cb;
  });
  useEffect(() => {
    if (ms === null) return;
    const id = setInterval(() => ref.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}

/** Exécute `cb` quand l'onglet redevient visible (retour dans l'application). */
export function useOnVisible(cb: () => void) {
  const ref = useRef(cb);
  useEffect(() => {
    ref.current = cb;
  });
  useEffect(() => {
    const on = () => {
      if (document.visibilityState === "visible") ref.current();
    };
    document.addEventListener("visibilitychange", on);
    window.addEventListener("focus", on);
    return () => {
      document.removeEventListener("visibilitychange", on);
      window.removeEventListener("focus", on);
    };
  }, []);
}

/* ───────── Horloges partagées (1 seul setInterval par pas de temps) ───────── */

function createClock(stepMs: number) {
  let value = 0;
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | null = null;

  const subscribe = (cb: () => void) => {
    value = Date.now();
    listeners.add(cb);
    if (!timer) {
      timer = setInterval(() => {
        value = Date.now();
        listeners.forEach((l) => l());
      }, stepMs);
    }
    return () => {
      listeners.delete(cb);
      if (listeners.size === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  };

  return () =>
    useSyncExternalStore(
      subscribe,
      () => value,
      () => 0,
    );
}

/** Heure courante (ms), rafraîchie chaque seconde ; 0 avant la première lecture (rendu serveur / hydratation). */
export const useNow = createClock(1000);

/** Heure courante (ms), rafraîchie toutes les 30 s : pour les « il y a 3 h » (listes longues). */
export const useNowCoarse = createClock(30_000);

/** Détecte `prefers-reduced-motion`. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}
