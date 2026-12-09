import type { ReactNode } from "react";
import { AppShell } from "@/components/app/AppShell";

/** Écrans du joueur (sondage, Mes Kudos, réglages) : profil chargé + barre d'onglets + fenêtres d'installation/notifs. */
export default function PlayerLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
