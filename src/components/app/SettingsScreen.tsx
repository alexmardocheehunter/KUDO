"use client";

import Link from "next/link";
import { useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { API_MOCKS, deleteMe, deletePhoto, friendlyError, patchMe } from "@/lib/api";
import { signOut } from "@/lib/api/auth";
import { Button } from "@/components/ui/Button";
import { Avatar, Card, Pill, ScreenHeader, SectionLabel } from "@/components/ui/Display";
import { Segmented, Switch, TextField } from "@/components/ui/Form";
import { Icon } from "@/components/ui/Icon";
import { Sheet, SheetBody } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { plural, prettyLink } from "@/lib/ui/format";
import { hardNavigate } from "@/lib/ui/nav";
import { usePlatform } from "@/lib/ui/platform";
import { disablePush, useNotifPermission } from "@/lib/ui/pwa";
import dynamic from "next/dynamic";
import { useTheme, type ThemeMode } from "@/lib/ui/theme";
import { useApp } from "./AppProvider";
import { useMe } from "./AppShell";
import { usePrompts } from "./PromptProvider";
import { SecureAccountCard } from "./SecureAccountCard";
import { useInviteShare } from "./useInviteShare";

// Éditeur de recadrage : chargé quand une photo est choisie.
const PhotoCropper = dynamic(() => import("./PhotoCropper").then((m) => m.PhotoCropper));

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
  const { mode, setMode } = useTheme();

  const fileInput = useRef<HTMLInputElement>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [nickname, setNickname] = useState<string | null>(null);
  const [savingNick, setSavingNick] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const nickValue = nickname ?? me.classNickname ?? "";
  const nickDirty = nickname !== null && nickname.trim() !== (me.classNickname ?? "");
  const canSeeInstall = !!platform && platform.mobile && !platform.standalone && !me.appInstalled;

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) setCropFile(f);
  }

  async function saveNickname() {
    setSavingNick(true);
    try {
      setMe(await patchMe({ classNickname: nickValue.trim() }));
      setNickname(null);
      toast("Surnom enregistré");
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setSavingNick(false);
    }
  }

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
      toast("Notifs coupées");
    } catch (e) {
      toast(friendlyError(e));
    }
  }

  async function removePhoto() {
    try {
      await deletePhoto();
      await refreshMe();
      toast("Photo supprimée");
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

      <div className="px-4">
        <Card className="flex items-center gap-4">
          <div className="relative">
            {/* Toute la photo est le bouton (zone de 72 px) ; la pastille appareil photo n'est qu'un repère. */}
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              aria-label={me.photoUrl ? "Changer ma photo" : "Ajouter une photo"}
              className="block rounded-full active:scale-95"
            >
              <Avatar name={me.displayName} photoUrl={me.photoUrl} size={72} />
              <span
                aria-hidden="true"
                className="absolute -right-1 -bottom-1 flex size-8 items-center justify-center rounded-full border border-line bg-accent text-on-accent shadow-md"
              >
                <Icon name="camera" size={16} />
              </span>
            </button>
            <input ref={fileInput} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={onPick} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[22px] leading-tight font-bold text-fg">{me.displayName}</p>
            <p className="mt-0.5 truncate text-[14px] text-muted">{me.promo?.label ?? "Pas de promo"}</p>
            {me.role === "ambassador" && (
              <p className="mt-2">
                <Pill tone="accent">Fondateur de promo</Pill>
              </p>
            )}
          </div>
        </Card>
        {!me.photoUrl ? (
          <p className="mt-2 px-2 text-[14px] text-muted">Avec une photo, on te choisit plus. Elle n&apos;est visible que par ta promo.</p>
        ) : (
          <div className="mt-1 px-1">
            <Button variant="ghost" size="sm" onClick={removePhoto}>
              Supprimer ma photo
            </Button>
          </div>
        )}
      </div>

      <div className="px-4">
        <div className="mt-6">
          <SecureAccountCard primary />
        </div>

        <Section title="Comment on t'appelle en classe ?">
          <Card>
            <TextField
              label="Ton surnom (facultatif)"
              placeholder="Ex. Le Cerveau"
              value={nickValue}
              maxLength={24}
              onChange={(e) => setNickname(e.target.value)}
              hint="Il s'affiche à côté de ton prénom pour qu'on te reconnaisse."
            />
            {nickDirty && (
              <div className="a-fade mt-3">
                <Button variant="secondary" size="md" fullWidth loading={savingNick} onClick={saveNickname}>
                  Enregistrer
                </Button>
              </div>
            )}
          </Card>
        </Section>

        <Section title="Notifications">
          <Card className="divide-y divide-line !py-2">
            <Row
              title="Notifs de flammes"
              description={
                permission === "denied"
                  ? "Bloquées dans ton navigateur. Autorise-les dans les réglages du site."
                  : me.notificationsEnabled
                    ? "2 par jour maximum, toujours signées Flamme."
                    : "Sois prévenu quand quelqu'un te choisit."
              }
            >
              <Switch checked={me.notificationsEnabled} onChange={toggleNotifs} label="Notifications de flammes" disabled={permission === "denied"} />
            </Row>
            {canSeeInstall && (
              <Row title="Écran d'accueil" description="Ouvre Flamme en un tap, comme une appli.">
                <Button variant="secondary" size="sm" icon="plus-square" onClick={openInstall}>
                  Ajouter
                </Button>
              </Row>
            )}
          </Card>
        </Section>

        <Section title="Confidentialité">
          <Card className="!py-2">
            <Row title="Ne plus apparaître dans les sondages" description="Tu peux toujours voter et recevoir des flammes déjà en route.">
              <Switch checked={me.hiddenFromPolls} onChange={toggleHidden} label="Ne plus apparaître dans les sondages" />
            </Row>
          </Card>
        </Section>

        <Section title="Mon lien d'invitation">
          <Card>
            <p className="text-[15px] leading-snug text-muted">
              Chaque camarade inscrit avec ton lien te débloque une session immédiate.
              {invite && invite.joinedCount > 0 && (
                <>
                  {" "}
                  <span className="font-medium text-fg">
                    {invite.joinedCount} {plural(invite.joinedCount, "inscrit", "inscrits")} déjà.
                  </span>
                </>
              )}
            </p>
            <p className="mt-3 truncate rounded-full border border-line px-4 py-2.5 text-[15px] font-medium text-fg">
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
          </Card>
        </Section>

        <Section title="Apparence">
          <Segmented<ThemeMode>
            label="Thème"
            value={mode}
            onChange={setMode}
            className="w-full"
            options={[
              { value: "light", label: "Clair" },
              { value: "dark", label: "Sombre" },
              { value: "system", label: "Auto" },
            ]}
          />
          <p className="mt-2 text-[13px] leading-snug text-muted">Auto suit le réglage de ton téléphone (clair ou sombre).</p>
        </Section>

        <Section title="Signaler ou bloquer">
          <Card>
            <p className="text-[15px] leading-snug text-muted">
              Un faux profil, quelqu&apos;un qui n&apos;est pas de ta promo, une photo déplacée ? Pendant le sondage, appuie sur les trois points « ⋯ » à côté
              d&apos;un prénom : tu peux signaler ou bloquer. 3 signalements suffisent pour retirer un profil en attendant l&apos;ambassadeur.
            </p>
            <div className="mt-3">
              <Button href="/sondage" variant="secondary" size="md" icon="flag">
                Aller au sondage
              </Button>
            </div>
          </Card>
        </Section>

        {isStaff && (
          <Section title="Équipe">
            <Link href="/admin" className="fl-card flex min-h-14 items-center gap-3 px-4 py-3">
              <Icon name="gauge" size={22} className="text-flame" />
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

        <p className="mt-8 text-center text-[13px] text-muted">Flamme · pilote campus · 18 ans et plus</p>
      </div>

      {cropFile && (
      <PhotoCropper
        file={cropFile}
        onClose={() => setCropFile(null)}
        onPickAnother={() => {
          setCropFile(null);
          fileInput.current?.click();
        }}
        onUploaded={async () => {
          setCropFile(null);
          await refreshMe();
          toast("Photo enregistrée. Ta promo va te reconnaître", "flame");
        }}
      />
      )}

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
            Ton profil, ta photo, tes votes et toutes tes flammes seront effacés. Ça ne se rattrape pas.
          </p>
        </SheetBody>
      </Sheet>
    </div>
  );
}
