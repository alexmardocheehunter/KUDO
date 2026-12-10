"use client";

import { Icon } from "@/components/ui/Icon";
import { isSnoozed, snoozeUntilTomorrow, useStoredString } from "@/lib/ui/storage";
import { memberStatus } from "@/lib/ui/member";
import { useNotifPermission } from "@/lib/ui/pwa";
import { useApp } from "./AppProvider";
import { usePrompts } from "./PromptProvider";

/**
 * Rappel discret : « Être prévenu(e) d'un nouveau Kudo ? ». Facultatif, ouvre la fenêtre explicative (aucune activation
 * sans confirmation) et se ferme jusqu'au lendemain. Visible quand les notifications sont coupées, après la première
 * session, si la personne a déjà reçu au moins un Kudo. Jamais pour un profil en vérification ou retiré.
 */
export function NotifBanner() {
  const { me } = useApp();
  const { firstSessionDone, openNotifs } = usePrompts();
  const permission = useNotifPermission();
  // Relit le stockage quand « Plus tard » est cliqué (la valeur change, le composant se met à jour).
  useStoredString("fl_snooze_notif_banner");

  if (!me || !firstSessionDone || me.notificationsEnabled || me.flamesTotal === 0 || permission === "denied") return null;
  if (memberStatus(me).state !== "active" || isSnoozed("notif_banner")) return null;

  return (
    <div className="a-rise fl-card mx-4 mt-3 flex items-center rounded-[var(--r-lg)] pr-1 pl-4">
      <button
        type="button"
        onClick={openNotifs}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 text-left transition-transform active:scale-[0.99]"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[var(--r)] bg-tint text-acc-text">
          <Icon name="bell" size={20} />
        </span>
        <span className="min-w-0 flex-1 text-[15px] leading-snug text-fg">
          <strong className="font-bold">Être prévenu(e) d&apos;un nouveau Kudo ?</strong> C&apos;est facultatif.
        </span>
      </button>
      <button
        type="button"
        onClick={() => snoozeUntilTomorrow("notif_banner")}
        aria-label="Masquer ce rappel jusqu'à demain"
        className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted active:scale-95"
      >
        <Icon name="x" size={18} />
      </button>
    </div>
  );
}
