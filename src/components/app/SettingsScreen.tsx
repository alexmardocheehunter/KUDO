"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, type ReactNode } from "react";
import { API_MOCKS, deleteMe, friendlyError, patchMe } from "@/lib/api";
import { signOut } from "@/lib/api/auth";
import { Button } from "@/components/ui/Button";
import { Avatar, Card, Pill, ScreenHeader, SectionLabel } from "@/components/ui/Display";
import { Segmented, Switch } from "@/components/ui/Form";
import { Icon } from "@/components/ui/Icon";
import { Sheet, SheetBody } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { prettyLink } from "@/lib/ui/format";
import { memberStatus } from "@/lib/ui/member";
import { hardNavigate } from "@/lib/ui/nav";
import { usePlatform } from "@/lib/ui/platform";
import { disablePush, useNotifPermission } from "@/lib/ui/pwa";
import { useTheme, type AccentTheme, type ThemeMode } from "@/lib/ui/theme";
import { useApp } from "./AppProvider";
import { PhotoEditor } from "./PhotoEditor";
import { useMe } from "./AppShell";
import { usePrompts } from "./PromptProvider";
import { SecureAccountCard } from "./SecureAccountCard";
import { useInviteShare } from "./useInviteShare";

const ACCENT_CHOICES: Array<{ id: AccentTheme; label: string; dot: string }> = [
  { id: "corail", label: "Corail", dot: "#e0704f" },
  { id: "bleu", label: "Bleu", dot: "#3d78e0" },
  { id: "rose", label: "Rose", dot: "#e0558a" },
];

function Row({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center gap-4 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-[16px] font-medium text-fg">{title}</p>
        {description && <p className="mt-0.5 text-[14px] leading-snug text-muted">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <SectionLabel className="mb-2 px-1">{title}</SectionLabel>
      {children}
    </section>
  );
}

export function SettingsScreen() {
  const me = useMe();
  const { setMe, refreshMe } = useApp();
  const toast = useToast();
  const platform = usePlatform();
  const permission = useNotifPermission();
  const { openInstall, openNotifs } = usePrompts();
  const { invite, share, copy, sharing } = useInviteShare();
  const { mode, setMode, accent, setAccent } = useTheme();

  const [photoOpen, setPhotoOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [inviteQrOpen, setInviteQrOpen] = useState(false);

  const canSeeInstall = !!platform && platform.mobile && !platform.standalone && !me.appInstalled;
  const hasPromo = !!me.promo;
  const status = memberStatus(me);

  async function toggleHidden(v: boolean) {
    try {
      setMe(await patchMe({ hiddenFromPolls: v }));
      toast(v ? "Tu n'apparais plus dans les sondages" : "Tu réapparais dans les sondages");
    } catch (e) {
      toast(friendlyError(e));
    }
  }

  async function toggleNotifs(v: boolean) {
    if (v) {
      openNotifs();
      return;
    }
    try {
      await disablePush();
      await refreshMe();
      toast("Notifications coupées");
    } catch (e) {
      toast(friendlyError(e));
    }
  }

  async function onDelete() {
    setDeleting(true);
    try {
      await deleteMe();
      await signOut().catch(() => {});
      hardNavigate("/");
    } catch (e) {
      toast(friendlyError(e));
      setDeleting(false);
    }
  }

  const isStaff = me.isAdmin || me.role === "ambassador";

  return (
    <div className="pb-8">
      <ScreenHeader title="Réglages" />
        {hasPromo && <PhotoEditor open={photoOpen} onClose={() => setPhotoOpen(false)} hasPhoto={!!me.photoUrl} />}

      <div className="px-4">
        <Card className="flex items-center gap-4">
          {hasPromo ? <button
            type="button"
            onClick={() => setPhotoOpen(true)}
            aria-label={me.photoUrl ? "Modifier ma photo" : "Ajouter ma photo"}
            className="relative shrink-0 rounded-full outline-offset-4"
          >
            <Avatar name={me.displayName} photoUrl={me.photoUrl} size={80} />
            <span
              aria-hidden="true"
              className="absolute -right-1 -bottom-1 flex size-7 items-center justify-center rounded-full border-2 border-bg bg-ink text-[15px] leading-none text-on-ink"
            >
              +
            </span>
          </button> : <div className="relative shrink-0 rounded-full"><Avatar name={me.displayName} size={80} /></div>}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[22px] leading-tight font-bold text-fg">{me.displayName}</p>
            <p className="mt-0.5 truncate text-[14px] text-muted">{me.promo?.label ?? "Pas de communauté"}</p>
            {hasPromo && <button type="button" onClick={() => setPhotoOpen(true)} className="mt-1 inline-flex min-h-11 items-center text-[15px] font-medium text-acc underline underline-offset-4">
              {me.photoUrl ? "Modifier ma photo" : "Ajouter ma photo"}
            </button>}
            {(me.role === "ambassador" || status.state !== "active") && (
              <p className="mt-2 flex flex-wrap gap-2">
                {me.role === "ambassador" && <Pill tone="accent">Ambassadeur</Pill>}
                {status.state === "quarantined" && <Pill>En vérification</Pill>}
                {status.state === "removed" && <Pill>Accès retiré</Pill>}
              </p>
            )}
          </div>
        </Card>
      </div>

      <div className="px-4">
        {hasPromo && <div className="mt-6">
          <SecureAccountCard primary />
        </div>}

        {hasPromo && <>
        <Section title="Notifications">
          <Card className="divide-y divide-line !py-2">
            <Row
              title="Nouveau Kudo"
              description={
                permission === "denied"
                  ? "Bloquées dans ton navigateur. Autorise-les dans les réglages du site."
                  : me.notificationsEnabled
                    ? "2 par jour au maximum, jamais entre 22 h et 7 h (heure d'Abidjan), toujours le même message."
                    : "Facultatif : sois prévenu(e) quand tu reçois un Kudo."
              }
            >
              <Switch checked={me.notificationsEnabled} onChange={toggleNotifs} label="Notifications Nouveau Kudo" disabled={permission === "denied"} />
            </Row>
            {canSeeInstall && (
              <Row title="Écran d'accueil" description="Ouvre Kudo en un tap, comme une appli.">
                <Button variant="secondary" size="sm" icon="plus-square" onClick={openInstall}>
                  Ajouter
                </Button>
              </Row>
            )}
          </Card>
        </Section>

        <Section title="Confidentialité">
          <Card className="!py-2">
            <Row title="Ne plus apparaître dans les sondages" description="Tu peux toujours voter et recevoir les Kudos déjà en route.">
              <Switch checked={me.hiddenFromPolls} onChange={toggleHidden} label="Ne plus apparaître dans les sondages" />
            </Row>
          </Card>
        </Section>
        </>}

        <Section title="Inviter mes amis sur Kudo">
          <Card>
            <p className="text-[15px] leading-snug text-muted">
              {hasPromo ? "Invite des personnes de ta communauté, 18 ans et plus. Plus on est nombreux, plus les sondages sont variés." : "Partage Kudo avec tes amis. Ils pourront découvrir les communautés et demander la création de la leur. Réservé aux 18 ans et plus."}
            </p>
            {invite && <dl className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              {[["Visites", invite.visitCount], ["Inscriptions", invite.signupCount ?? invite.joinedCount], ["Membres éligibles", invite.eligibleCount], ["Activés", invite.activatedCount]].map(([label, value]) => (
                <div key={label as string} className="rounded-[var(--r)] bg-surface px-2 py-2"><dd className="fl-tabular text-[20px] font-bold text-fg">{Number(value ?? 0).toLocaleString("fr-FR")}</dd><dt className="text-[12px] text-muted">{label as string}</dt></div>
              ))}
            </dl>}
            <p className="mt-3 truncate rounded-[var(--r)] border border-line bg-surface px-4 py-2.5 text-[15px] text-fg">
              {invite ? prettyLink(invite.url) : "…"}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button variant="secondary" size="md" icon="copy" disabled={!invite} onClick={copy}>
                Copier
              </Button>
              <Button variant="secondary" size="md" icon="share" disabled={!invite} loading={sharing} onClick={share}>
                Partager
              </Button>
            </div>
            <div className="mt-2">
              <Button variant="ghost" size="md" fullWidth onClick={() => setInviteQrOpen((open) => !open)}>
                {inviteQrOpen ? "Masquer mon QR Code" : "Afficher mon QR Code personnel"}
              </Button>
            </div>
            {inviteQrOpen && invite && (
              <div className="mt-3 flex justify-center rounded-[var(--r)] bg-white p-3">
                <Image src="/api/me/invite/qr" alt="QR Code de mon lien d’invitation personnel" width={220} height={220} unoptimized />
              </div>
            )}
          </Card>
        </Section>

        <Section title="Apparence">
          <Segmented<ThemeMode>
            label="Thème"
            value={mode}
            onChange={setMode}
            className="w-full"
            options={[
              { value: "light", label: "Jour" },
              { value: "dark", label: "Nuit" },
              { value: "system", label: "Auto" },
            ]}
          />
          <p className="mt-2 text-[13px] leading-snug text-muted">Jour par défaut. Auto suit le réglage de ton téléphone.</p>

          <p className="fl-label mt-5 mb-1">Couleur</p>
          <div role="radiogroup" aria-label="Couleur de Kudo" className="flex gap-1">
            {ACCENT_CHOICES.map((c) => {
              const active = accent === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={c.label}
                  onClick={() => setAccent(c.id)}
                  className="flex size-11 items-center justify-center rounded-full"
                >
                  <span
                    aria-hidden="true"
                    className={`flex size-[30px] items-center justify-center rounded-full border-2 border-[var(--bg)] transition-transform duration-[180ms] ${
                      active ? "scale-110 outline-2 outline-offset-0 outline-solid outline-[var(--ink)]" : "outline-1 outline-solid outline-[var(--border-strong)]"
                    }`}
                    style={{ background: c.dot }}
                  >
                    {active && <Icon name="check" size={14} strokeWidth={3} className="text-white" />}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-1 text-[13px] leading-snug text-muted">Corail, bleu ou rose : à toi de choisir. Mémorisé sur cet appareil seulement.</p>
        </Section>

        {hasPromo && <Section title="Signaler ou bloquer">
          <Card>
            <p className="text-[15px] leading-snug text-muted">
              Un faux profil, quelqu&apos;un qui n&apos;est pas de ta communauté ? Pendant le sondage, appuie sur les trois points « ⋯ » à côté d&apos;un
              prénom : tu peux signaler ou bloquer. Les signalements sont confidentiels et examinés par l&apos;équipe.
            </p>
            <div className="mt-3">
              <Button href="/sondage" variant="secondary" size="md" icon="flag">
                Aller au sondage
              </Button>
            </div>
          </Card>
        </Section>}

        {isStaff && (
          <Section title="Équipe">
            <Link href="/admin" className="fl-card flex min-h-14 items-center gap-3 px-4 py-3">
              <Icon name="gauge" size={22} className="text-acc-text" />
              <span className="flex-1 text-[16px] font-medium text-fg">Espace d&apos;administration</span>
              <Icon name="chevron-right" size={20} className="text-muted" />
            </Link>
          </Section>
        )}

        <Section title="Infos">
          <Card className="divide-y divide-line !py-1">
            {[
              ["/conditions", "Conditions d'utilisation"],
              ["/confidentialite", "Politique de confidentialité"],
              ["/suppression-donnees", "Suppression des données"],
            ].map(([href, label]) => (
              <Link key={href} href={href} className="flex min-h-12 items-center justify-between text-[16px] text-fg">
                {label}
                <Icon name="chevron-right" size={18} className="text-muted" />
              </Link>
            ))}
          </Card>
        </Section>

        <Section title="Zone sensible">
          <Button variant="danger" size="md" fullWidth icon="trash" onClick={() => setConfirmDelete(true)}>
            Supprimer mon compte
          </Button>
          {API_MOCKS && (
            <Button
              variant="ghost"
              size="md"
              fullWidth
              className="mt-2"
              onClick={() => {
                (window as unknown as { __flMock?: { reset: () => void } }).__flMock?.reset();
                hardNavigate("/");
              }}
            >
              Réinitialiser la démo
            </Button>
          )}
        </Section>

        <p className="mt-8 text-center text-[13px] text-muted">Kudo · 18 ans et plus</p>
      </div>

      <Sheet open={confirmDelete} onClose={() => setConfirmDelete(false)} variant="bottom" label="Confirmer la suppression du compte">
        <SheetBody
          className="!pt-5"
          actions={
            <>
              <Button variant="danger" size="lg" fullWidth icon="trash" loading={deleting} onClick={onDelete}>
                Oui, tout supprimer
              </Button>
              <Button variant="ghost" size="md" fullWidth onClick={() => setConfirmDelete(false)}>
                Annuler
              </Button>
            </>
          }
        >
          <h2 className="text-[26px] leading-tight text-fg">Supprimer ton compte ?</h2>
          <p className="mt-3 text-[16px] leading-relaxed text-muted">
            Ton profil, tes votes et tous tes Kudos seront effacés. Ça ne se rattrape pas.
          </p>
        </SheetBody>
      </Sheet>
    </div>
  );
}
