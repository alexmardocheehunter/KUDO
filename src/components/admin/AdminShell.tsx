"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Me } from "@/lib/contracts/types";
import { API_MOCKS, api, friendlyError, getMe, isApiError } from "@/lib/api";
import { AuthFlowError, signInWithGoogle, signOut } from "@/lib/api/auth";
import { Button } from "@/components/ui/Button";
import { Card, ErrorState, Skeleton } from "@/components/ui/Display";
import { KudoLogo } from "@/components/ui/Brand";
import { GoogleG, Icon, type IconName } from "@/components/ui/Icon";
import { AuthErrorNotice } from "@/components/app/AuthReturn";
import { useAsync } from "@/lib/ui/hooks";
import { hardNavigate } from "@/lib/ui/nav";

interface AdminCtx {
  me: Me;
  /** Admin complet (toutes les communautés, signalements, journal) ; sinon ambassadeur : seulement sa communauté. */
  isAdmin: boolean;
}

const Ctx = createContext<AdminCtx | null>(null);

export function useAdmin(): AdminCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAdmin doit être utilisé sous <AdminShell>");
  return v;
}

const NAV: Array<{ href: string; label: string; icon: IconName; adminOnly: boolean; ambassadorLabel?: string }> = [
  { href: "/admin", label: "Tableau de bord", icon: "gauge", adminOnly: true },
  { href: "/admin/questions", label: "Questions", icon: "list", adminOnly: true },
  { href: "/admin/promos", label: "Communautés", icon: "building", adminOnly: false, ambassadorLabel: "Ma communauté" },
  { href: "/admin/demandes", label: "Demandes de promotions", icon: "list", adminOnly: true },
  { href: "/admin/signalements", label: "Signalements", icon: "flag", adminOnly: true },
  { href: "/admin/photos", label: "Photos", icon: "users", adminOnly: true },
  { href: "/admin/journal", label: "Journal", icon: "list", adminOnly: true },
  { href: "/admin/reglages", label: "Réglages", icon: "sliders", adminOnly: true },
];

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="text-fg-strong">
        <KudoLogo size={24} />
      </span>
      <span className="rounded-[var(--r-sm)] border border-line px-2 py-0.5 text-[12px] text-muted">Admin</span>
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return <div className="mx-auto min-h-dvh w-full max-w-[420px] px-4 pt-16">{children}</div>;
}

function Login({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function google() {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle("/admin");
    } catch (e) {
      setError(e instanceof AuthFlowError ? e.message : friendlyError(e));
      setBusy(false);
    }
  }

  async function demo() {
    setBusy(true);
    try {
      await api("POST", "/api/__mock/admin-session");
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Frame>
      <Brand />
      <AuthErrorNotice context="admin" className="mt-6" />
      <h1 className="mt-10 text-[32px] leading-[1.1] text-fg">Espace d&apos;administration</h1>
      <p className="mt-3 text-[16px] leading-relaxed text-muted">
        Réservé à l&apos;équipe Kudo et aux ambassadeurs de communauté. Connecte-toi avec le compte Google déclaré par l&apos;équipe.
      </p>
      <div className="mt-8 space-y-3">
        <Button variant="primary" size="lg" fullWidth iconNode={<GoogleG size={20} />} loading={busy} onClick={google}>
          Se connecter avec Google
        </Button>
        {API_MOCKS && (
          <Button variant="secondary" size="lg" fullWidth loading={busy} onClick={demo}>
            Entrer en mode démo
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-4 text-[15px] text-danger">
          {error}
        </p>
      )}
    </Frame>
  );
}

function NavLinks({ items, vertical }: { items: typeof NAV; vertical: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Administration" className={vertical ? "flex flex-col gap-1" : "fl-scroll-x flex gap-1 px-3 pb-2"}>
      {items.map((n) => {
        const active = n.href === "/admin" ? pathname === "/admin" : pathname.startsWith(n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={active ? "page" : undefined}
            className={`flex shrink-0 items-center gap-2.5 rounded-full px-4 text-[15px] h-11 ${
              active ? "bg-accent font-medium text-on-accent" : "text-muted hover:text-fg"
            }`}
          >
            <Icon name={n.icon} size={18} />
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Contrôle d'accès + gabarit (barre latérale sur ordinateur, onglets défilants sur mobile). */
export function AdminShell({ children }: { children: ReactNode }) {
  const state = useAsync(() => getMe(), "admin-me");

  if (state.loading) {
    return (
      <Frame>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="mt-8 h-40 w-full rounded-[var(--r-lg)]" />
      </Frame>
    );
  }

  if (state.error || !state.data) {
    const needsLogin = isApiError(state.error) && (state.error.code === "unauthenticated" || state.error.code === "not_found");
    if (needsLogin) {
      return (
        <Login onDone={state.reload} />
      );
    }
    return (
      <Frame>
        <ErrorState message={friendlyError(state.error)} onRetry={state.reload} />
      </Frame>
    );
  }

  const me = state.data;
  const isAdmin = me.isAdmin;
  const isAmbassador = me.role === "ambassador";

  if (!isAdmin && !isAmbassador) {
    return (
      <Frame>
        <Brand />
        <Card className="mt-10">
          <h1 className="text-[24px] text-fg">Accès réservé</h1>
          <p className="mt-2 text-[16px] leading-relaxed text-muted">
            Ce compte n&apos;a pas accès à l&apos;administration. Reviens à l&apos;application ou connecte-toi avec un autre compte.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button href="/sondage" variant="primary" size="md">
              Retour à l&apos;app
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={async () => {
                await signOut().catch(() => {});
                hardNavigate("/admin");
              }}
            >
              Changer de compte
            </Button>
          </div>
        </Card>
      </Frame>
    );
  }

  const items = NAV.filter((n) => isAdmin || !n.adminOnly).map((n) => (!isAdmin && n.ambassadorLabel ? { ...n, label: n.ambassadorLabel } : n));

  return (
    <Ctx.Provider value={{ me, isAdmin }}>
      <div className="min-h-dvh md:grid md:grid-cols-[248px_1fr]">
        <aside className="hidden border-r border-line bg-nav md:sticky md:top-0 md:flex md:h-dvh md:flex-col md:px-4 md:py-6">
          <Brand />
          <div className="mt-8">
            <NavLinks items={items} vertical />
          </div>
          <div className="mt-auto border-t border-line pt-4">
            <p className="truncate text-[15px] font-medium text-fg">{me.displayName}</p>
            <p className="text-[13px] text-muted">{isAdmin ? "Administrateur" : `Ambassadeur${me.promo ? ` · ${me.promo.label}` : ""}`}</p>
            <Link href="/sondage" className="mt-3 inline-flex min-h-11 items-center gap-2 text-[14px] text-muted hover:text-fg">
              <Icon name="arrow-right" size={16} />
              Retour à l&apos;app
            </Link>
          </div>
        </aside>

        <div className="min-w-0">
          <header className="sticky top-0 z-20 border-b border-line bg-nav pt-3 md:hidden">
            <div className="flex items-center justify-between px-4 pb-3">
              <Brand />
              <Link href="/sondage" className="flex min-h-11 min-w-11 items-center justify-center px-2 text-[14px] text-muted">
                App
              </Link>
            </div>
            <NavLinks items={items} vertical={false} />
          </header>
          <main className="mx-auto w-full max-w-[1040px] px-4 py-6 md:px-8 md:py-10">
            <AmbassadorGuard isAdmin={isAdmin} />
            <AuthErrorNotice context="admin" className="mb-6" />
            {children}
          </main>
        </div>
      </div>
    </Ctx.Provider>
  );
}

/** Un ambassadeur n'a que sa communauté (les signalements et le journal sont réservés aux administrateurs) : on l'y renvoie s'il tape une autre adresse. */
function AmbassadorGuard({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (!isAdmin && !pathname.startsWith("/admin/promos")) router.replace("/admin/promos");
  }, [isAdmin, pathname, router]);
  return null;
}

/** Titre de page d'administration. */
export function AdminTitle({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[30px] leading-[1.1] text-fg md:text-[34px]">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-[60ch] text-[15px] leading-snug text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

/** Page réservée aux administrateurs (un ambassadeur est renvoyé vers sa communauté). */
export function AdminOnly({ children }: { children: ReactNode }) {
  const { isAdmin } = useAdmin();
  if (!isAdmin) {
    return (
      <Card>
        <p className="text-[16px] text-fg">Cette page est réservée aux administrateurs.</p>
        <div className="mt-4">
          <Button href="/admin/promos" variant="secondary" size="md">
            Ma communauté
          </Button>
        </div>
      </Card>
    );
  }
  return <>{children}</>;
}
