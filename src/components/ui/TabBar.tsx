"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./Icon";

const TABS: Array<{ href: string; label: string; icon: IconName }> = [
  { href: "/sondage", label: "Sondage", icon: "flame" },
  { href: "/flammes", label: "Flammes", icon: "star" },
  { href: "/classement", label: "Classement", icon: "trophy" },
  { href: "/reglages", label: "Réglages", icon: "sliders" },
];

/** Barre d'onglets du bas (4 max) : fond « nav », trait supérieur, icône + libellé 12 px, actif = texte principal en gras. */
export function TabBar({ flamesUnread = 0 }: { flamesUnread?: number }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Navigation principale"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-nav pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto flex h-16 max-w-[480px]">
        {TABS.map((t) => {
          const active = pathname === t.href || pathname.startsWith(`${t.href}/`);
          return (
            <li key={t.href} className="flex-1">
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`relative flex h-full flex-col items-center justify-center gap-1 text-[12px] transition-colors ${
                  active ? "font-bold text-fg" : "font-normal text-muted"
                }`}
              >
                <span className="relative">
                  <Icon name={t.icon} size={26} strokeWidth={active ? 2.2 : 1.8} />
                  {t.href === "/flammes" && flamesUnread > 0 && (
                    <span
                      key={flamesUnread}
                      aria-label={`${flamesUnread} non lue${flamesUnread > 1 ? "s" : ""}`}
                      className="a-count-pop absolute -top-1.5 -right-3 flex min-w-5 items-center justify-center rounded-full bg-flame px-1 text-[11px] leading-5 font-bold text-[#1a0d06]"
                    >
                      {flamesUnread > 9 ? "9+" : flamesUnread}
                    </span>
                  )}
                </span>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
