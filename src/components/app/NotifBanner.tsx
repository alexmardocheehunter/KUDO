"use client";

import { Icon } from "@/components/ui/Icon";
import { plural } from "@/lib/ui/format";
import { useNotifPermission } from "@/lib/ui/pwa";
import { useApp } from "./AppProvider";
import { usePrompts } from "./PromptProvider";

/**
 * Bandeau d'insistance : « Tu as 2 flammes ! Active les notifs pour ne plus les rater ».
 * Visible tant que les notifs sont coupées (après la première session, quand il y a au moins une flamme).
 */
export function NotifBanner() {
  const { me } = useApp();
  const { firstSessionDone, openNotifs } = usePrompts();
  const permission = useNotifPermission();

  if (!me || !firstSessionDone || me.notificationsEnabled || me.flamesTotal === 0 || permission === "denied") return null;

  return (
    <button
      type="button"
      onClick={openNotifs}
      className="a-rise fl-card mx-4 mt-3 flex min-h-14 w-[calc(100%-2rem)] items-center gap-3 rounded-2xl px-4 py-2 text-left transition-transform active:scale-[0.99]"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent">
        <Icon name="bell" size={20} />
      </span>
      <span className="min-w-0 flex-1 text-[15px] leading-snug text-fg">
        <strong className="font-bold">
          Tu as {me.flamesTotal} {plural(me.flamesTotal, "flamme", "flammes")} !
        </strong>{" "}
        Active les notifs pour ne plus les rater.
      </span>
      <Icon name="chevron-right" size={20} className="shrink-0 text-muted" />
    </button>
  );
}
