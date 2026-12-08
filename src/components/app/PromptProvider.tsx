"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { patchMe } from "@/lib/api";
import { isSnoozed, lsGet, lsSet, snoozeUntilTomorrow, useStoredString } from "@/lib/ui/storage";
import { usePlatform } from "@/lib/ui/platform";
import { resyncPushIfNeeded, useNotifPermission } from "@/lib/ui/pwa";
import { track } from "@/lib/ui/track";
import { useApp } from "./AppProvider";
import { InstallSheet, NotifSheet } from "./PromptSheets";

type Kind = "install" | "notif";

interface PromptsValue {
  /** La première session (12 questions) est terminée : on peut demander installation puis notifs. */
  firstSessionDone: boolean;
  markFirstSessionDone: () => void;
  openInstall: () => void;
  /** Ouvre la fenêtre de notifs (ou d'installation d'abord, sur iPhone / navigateur intégré). */
  openNotifs: () => void;
}

const PromptsContext = createContext<PromptsValue | null>(null);

export function usePrompts(): PromptsValue {
  const v = useContext(PromptsContext);
  if (!v) throw new Error("usePrompts doit être utilisé sous <PromptProvider>");
  return v;
}

/** « Plus tard » : repousse jusqu'au lendemain ; une fois par ouverture, pas deux fenêtres d'affilée. */
function useSnoozed(name: Kind): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("storage", cb);
      return () => window.removeEventListener("storage", cb);
    },
    () => {
      if (isSnoozed(name)) return true;
      try {
        return name === "notif" && sessionStorage.getItem("fl_prompt_session") === "1";
      } catch {
        return false;
      }
    },
    () => true,
  );
}

export function PromptProvider({ children }: { children: ReactNode }) {
  const { me, refreshMe } = useApp();
  const platform = usePlatform();
  const permission = useNotifPermission();
  const firstSessionDone = useStoredString("fl_first_session") === "1";
  const snoozedInstall = useSnoozed("install");
  const snoozedNotif = useSnoozed("notif");
  const [manual, setManual] = useState<Kind | null>(null);
  const [dismissed, setDismissed] = useState(false);

  const mobile = platform?.mobile ?? false;
  const needInstall = !!me && !!platform && mobile && !platform.standalone && !me.appInstalled;
  const needNotif =
    !!me && !!platform && !me.notificationsEnabled && !platform.inApp.isInApp && platform.pushSupported && permission !== "denied";

  let auto: Kind | null = null;
  if (firstSessionDone && !dismissed) {
    if (needInstall && !snoozedInstall) auto = "install";
    else if (needNotif && !snoozedNotif) auto = "notif";
  }
  const sheet = manual ?? auto;

  // Suivi de l'entonnoir : fenêtre affichée.
  useEffect(() => {
    if (sheet === "install") track("install_prompt_shown");
    if (sheet === "notif") track("notif_prompt_shown");
  }, [sheet]);

  // Appli ouverte depuis l'écran d'accueil : on le dit au serveur.
  const standalone = platform?.standalone ?? false;
  const appInstalled = me?.appInstalled;
  useEffect(() => {
    if (me && standalone && appInstalled === false) {
      track("install_accepted", { once: true });
      void patchMe({ appInstalled: true })
        .then(() => refreshMe())
        .catch(() => {});
    }
  }, [me, standalone, appInstalled, refreshMe]);

  // Permission accordée mais abonnement perdu côté serveur : on réabonne en silence.
  const notifEnabled = me?.notificationsEnabled;
  const hasMe = !!me;
  useEffect(() => {
    if (hasMe && notifEnabled === false) void resyncPushIfNeeded(false).then(() => {});
  }, [hasMe, notifEnabled]);

  const markFirstSessionDone = useCallback(() => {
    if (lsGet("fl_first_session") !== "1") lsSet("fl_first_session", "1");
  }, []);

  const closeForNow = useCallback(() => {
    setManual(null);
    setDismissed(true);
  }, []);

  const later = useCallback(
    (kind: Kind) => {
      snoozeUntilTomorrow(kind);
      try {
        sessionStorage.setItem("fl_prompt_session", "1");
      } catch {
        /* ignore */
      }
      closeForNow();
    },
    [closeForNow],
  );

  const done = useCallback(() => setManual(null), []);

  const openInstall = useCallback(() => setManual("install"), []);
  const openNotifs = useCallback(() => {
    const needsInstallFirst = !!platform && (platform.inApp.isInApp || (platform.os === "ios" && !platform.standalone));
    setManual(needsInstallFirst ? "install" : "notif");
  }, [platform]);

  const value = useMemo<PromptsValue>(
    () => ({ firstSessionDone, markFirstSessionDone, openInstall, openNotifs }),
    [firstSessionDone, markFirstSessionDone, openInstall, openNotifs],
  );

  return (
    <PromptsContext.Provider value={value}>
      {children}
      <InstallSheet open={sheet === "install"} onClose={closeForNow} onLater={() => later("install")} onDone={done} />
      <NotifSheet open={sheet === "notif"} onClose={closeForNow} onLater={() => later("notif")} onDone={done} />
    </PromptsContext.Provider>
  );
}
