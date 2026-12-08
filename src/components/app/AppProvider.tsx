"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Me } from "@/lib/contracts/types";
import { getMe, isApiError } from "@/lib/api";
import { useInterval, useOnVisible } from "@/lib/ui/hooks";
import { useToast } from "@/components/ui/Toast";

type Status = "loading" | "ready" | "guest" | "error";

interface AppContextValue {
  me: Me | null;
  status: Status;
  /** Relit `GET /api/me` (badge de flammes, notifications, promo). */
  refreshMe: () => Promise<Me | null>;
  /** Remplace `me` après une action (PATCH, join…). */
  setMe: (m: Me) => void;
}

type Loaded = { kind: "me"; me: Me } | { kind: "guest" } | { kind: "error" };

async function load(): Promise<Loaded> {
  try {
    return { kind: "me", me: await getMe() };
  } catch (e) {
    return isApiError(e) && (e.code === "unauthenticated" || e.code === "not_found") ? { kind: "guest" } : { kind: "error" };
  }
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp doit être utilisé sous <AppProvider>");
  return ctx;
}

/**
 * Profil du joueur courant. La session (cookies Supabase) fait la reconnexion : si `GET /api/me`
 * répond 401/404, le joueur n'a pas encore rejoint de promo → statut « guest ».
 */
export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ me: Me | null; status: Status }>({ me: null, status: "loading" });
  const toast = useToast();
  const lastUnread = useRef<number | null>(null);

  const apply = useCallback(
    (me: Me) => {
      const prev = lastUnread.current;
      lastUnread.current = me.flamesUnread;
      if (prev !== null && me.flamesUnread > prev) toast("Une nouvelle flamme vient d'arriver !", "flame");
      setState({ me, status: "ready" });
    },
    [toast],
  );

  const commit = useCallback(
    (r: Loaded): Me | null => {
      if (r.kind === "me") {
        apply(r.me);
        return r.me;
      }
      if (r.kind === "guest") setState({ me: null, status: "guest" });
      else setState((s) => (s.me ? s : { me: null, status: "error" }));
      return null;
    },
    [apply],
  );

  const refreshMe = useCallback(async () => commit(await load()), [commit]);

  useEffect(() => {
    let alive = true;
    void load().then((r) => {
      if (alive) commit(r);
    });
    return () => {
      alive = false;
    };
  }, [commit]);

  // Badge et promo à jour : au retour dans l'appli et chaque minute.
  useOnVisible(() => {
    if (state.status === "ready") void refreshMe();
  });
  useInterval(() => void refreshMe(), state.status === "ready" ? 60_000 : null);

  const value = useMemo<AppContextValue>(
    () => ({ me: state.me, status: state.status, refreshMe, setMe: apply }),
    [state.me, state.status, refreshMe, apply],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
