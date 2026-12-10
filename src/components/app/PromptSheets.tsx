"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { KudoMark } from "@/components/ui/Brand";
import { Icon } from "@/components/ui/Icon";
import { Sheet, SheetBody } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { copyText } from "@/lib/ui/share";
import { openInExternalBrowser } from "@/lib/inapp-browser";
import { usePlatform } from "@/lib/ui/platform";
import { enablePush, promptInstall, useCanPromptInstall, useNotifPermission } from "@/lib/ui/pwa";
import { track } from "@/lib/ui/track";
import { patchMe } from "@/lib/api";
import { useApp } from "./AppProvider";

/* ───────── Illustration : icône de l'appli ───────── */

function AppIconHero({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`relative mx-auto flex items-center justify-center ${compact ? "mb-3 size-20" : "mb-6 size-28"}`}>
      <span aria-hidden="true" className="a-glow absolute inset-0 rounded-full bg-dot/25 blur-2xl" />
      {/* Icône de l'appli : symbole KUDO sur fond blanc, point couleur du thème. */}
      <span
        className={`a-pop relative flex items-center justify-center border border-line bg-white text-[var(--choc-700)] ${compact ? "size-16 rounded-[var(--r-lg)]" : "size-24 rounded-[var(--r-xl)]"}`}
      >
        <KudoMark size={compact ? 38 : 58} />
      </span>
    </div>
  );
}

function Benefit({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 text-[16px] leading-snug text-fg">
      <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-acc text-white">
        <Icon name="check" size={15} strokeWidth={2.8} />
      </span>
      {children}
    </li>
  );
}

/* ───────── Guide iPhone en 2 images (Partager → Sur l'écran d'accueil) ───────── */

function IosStepOne() {
  return (
    <svg viewBox="0 0 320 120" role="img" aria-label="Safari : appuie sur le bouton Partager, au milieu de la barre du bas" className="w-full">
      <rect x="1" y="1" width="318" height="118" rx="20" fill="var(--surface)" stroke="var(--border)" />
      <rect x="24" y="16" width="272" height="30" rx="15" fill="var(--track)" />
      <text x="160" y="36" textAnchor="middle" fontSize="13" fill="var(--text-muted)" fontFamily="Georgia, Gelasio, serif">
        Kudo
      </text>
      <line x1="1" y1="62" x2="319" y2="62" stroke="var(--border)" />
      <g stroke="var(--text-muted)" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="m50 78 -8 11 8 11" />
        <path d="m92 78 8 11 -8 11" />
        <path d="M232 80h-8v16h20V80h-8" />
        <rect x="270" y="80" width="18" height="18" rx="4" />
      </g>
      <g>
        <circle cx="160" cy="90" r="22" fill="var(--accent)" />
        <g stroke="var(--on-accent)" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M150 90v8a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-8" />
          <path d="m165 84-5-5-5 5M160 79v14" />
        </g>
      </g>
    </svg>
  );
}

function IosStepTwo() {
  return (
    <svg viewBox="0 0 320 128" role="img" aria-label="Dans le menu, choisis « Sur l'écran d'accueil »" className="w-full">
      <rect x="1" y="1" width="318" height="126" rx="20" fill="var(--surface)" stroke="var(--border)" />
      <g fontFamily="Georgia, Gelasio, serif" fontSize="14" fill="var(--text-muted)">
        <text x="20" y="30">Copier</text>
        <text x="20" y="64">Ajouter aux favoris</text>
      </g>
      <line x1="1" y1="40" x2="319" y2="40" stroke="var(--border)" />
      <line x1="1" y1="74" x2="319" y2="74" stroke="var(--border)" />
      <rect x="8" y="80" width="304" height="38" rx="12" fill="var(--accent)" />
      <text x="20" y="104" fontSize="15" fontWeight="700" fill="var(--on-accent)" fontFamily="Georgia, Gelasio, serif">
        Sur l&apos;écran d&apos;accueil
      </text>
      <g stroke="var(--on-accent)" strokeWidth="2.2" fill="none" strokeLinecap="round">
        <rect x="278" y="90" width="18" height="18" rx="4" />
        <path d="M287 95v8M283 99h8" />
      </g>
    </svg>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="a-rise a-stagger" style={{ "--i": n } as CSSProperties}>
      <div className="mb-2 flex items-center gap-3">
        <span className="flex size-7 items-center justify-center rounded-full border border-line text-[14px] font-bold text-fg">{n}</span>
        <p className="text-[16px] font-medium text-fg">{title}</p>
      </div>
      {children}
    </li>
  );
}

/* ───────── Fenêtre d'installation ───────── */

export function InstallSheet({ open, onClose, onLater, onDone }: { open: boolean; onClose: () => void; onLater: () => void; onDone: () => void }) {
  const platform = usePlatform();
  const canPrompt = useCanPromptInstall();
  const { refreshMe } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!platform) return <Sheet open={false} onClose={onClose} label="Installer Kudo">{null}</Sheet>;

  const inApp = platform.inApp.isInApp;
  const browser = platform.os === "ios" ? "Safari" : "Chrome";
  /** Guide iPhone en 2 images : on compacte l'en-tête pour que tout tienne sur un écran de 360×800. */
  const guide = platform.os === "ios" && !inApp;

  async function onInstall() {
    setBusy(true);
    const outcome = await promptInstall();
    setBusy(false);
    if (outcome === "accepted") {
      track("install_accepted");
      await patchMe({ appInstalled: true }).catch(() => {});
      await refreshMe();
      toast("Kudo est sur ton écran d'accueil", "flame");
      onDone();
    } else if (outcome === "dismissed") {
      onLater();
    }
  }

  async function onOpenExternal() {
    const url = window.location.href;
    const r = openInExternalBrowser(url, platform!.inApp.os);
    if (r === "manual") {
      await copyText(url);
      setCopied(true);
    }
  }

  let title = "Ajoute Kudo à ton écran d'accueil";
  let intro = "Un tap et tu retrouves ta communauté et tes Kudos. Comme une vraie appli, sans passer par un store.";
  let body: ReactNode = (
    <ul className="space-y-3">
      <Benefit>Tu ouvres Kudo en un tap, sans retaper de lien</Benefit>
      <Benefit>Tu peux, si tu veux, être prévenu(e) d&apos;un nouveau Kudo</Benefit>
      <Benefit>Léger : quasiment pas de data</Benefit>
    </ul>
  );
  let actions: ReactNode;

  if (inApp) {
    title = `Ouvre Kudo dans ${browser}`;
    intro = `${platform.inApp.name ?? "Ce navigateur"} ne permet ni d'installer l'appli, ni de te connecter avec Google. Ouvre ce lien dans ${browser} pour continuer.`;
    body =
      platform.inApp.os === "ios" ? (
        <ol className="space-y-5">
          <Step n={1} title="Appuie sur les trois points « ⋯ » en bas à droite" >
            <p className="text-[15px] text-muted">Ou sur l&apos;icône de partage, selon l&apos;appli.</p>
          </Step>
          <Step n={2} title="Choisis « Ouvrir dans Safari »">
            <p className="text-[15px] text-muted">Tu pourras ensuite ajouter Kudo à ton écran d&apos;accueil.</p>
          </Step>
        </ol>
      ) : (
        <p className="text-[16px] text-muted">Ton navigateur habituel permet aussi d&apos;ajouter Kudo à l&apos;écran d&apos;accueil.</p>
      );
    actions =
      platform.inApp.os === "ios" ? (
        <Button variant="primary" size="lg" fullWidth icon={copied ? "check" : "copy"} onClick={onOpenExternal}>
          {copied ? "Lien copié" : "Copier le lien"}
        </Button>
      ) : (
        <Button variant="primary" size="lg" fullWidth icon="external" onClick={onOpenExternal}>
          Ouvrir dans Chrome
        </Button>
      );
  } else if (platform.os === "ios") {
    intro = "Sur iPhone, c'est deux gestes dans Safari. C'est aussi ce qui permet de recevoir les notifications, si tu choisis de les activer.";
    body = (
      <ol className="space-y-4">
        <Step n={1} title="Appuie sur Partager">
          <IosStepOne />
        </Step>
        <Step n={2} title="Choisis « Sur l'écran d'accueil »">
          <IosStepTwo />
        </Step>
      </ol>
    );
    actions = (
      <Button variant="primary" size="lg" fullWidth onClick={onClose}>
        Compris, je le fais
      </Button>
    );
  } else if (canPrompt) {
    actions = (
      <Button variant="primary" size="lg" fullWidth icon="plus-square" loading={busy} onClick={onInstall}>
        Ajouter à l&apos;écran d&apos;accueil
      </Button>
    );
  } else {
    intro = "Ton navigateur ne propose pas l'ajout automatique : c'est quand même rapide.";
    body = (
      <ol className="space-y-4 text-[16px] text-fg">
        <li>
          <span className="font-bold">1.</span> Ouvre le menu du navigateur (les trois points « ⋮ »).
        </li>
        <li>
          <span className="font-bold">2.</span> Appuie sur « Ajouter à l&apos;écran d&apos;accueil » ou « Installer l&apos;application ».
        </li>
      </ol>
    );
    actions = (
      <Button variant="primary" size="lg" fullWidth onClick={onClose}>
        Compris
      </Button>
    );
  }

  return (
    <Sheet open={open} onClose={onClose} label="Installer Kudo sur ton écran d'accueil">
      <SheetBody
        actions={
          <>
            {actions}
            <Button variant="ghost" size="md" fullWidth onClick={onLater}>
              Plus tard
            </Button>
          </>
        }
      >
        <AppIconHero compact={guide} />
        <h2 className={`text-center leading-[1.15] text-fg ${guide ? "text-[26px]" : "text-[28px]"}`}>{title}</h2>
        <p className={`mt-3 text-center leading-relaxed text-muted ${guide ? "mb-5 text-[16px]" : "mb-7 text-[17px]"}`}>{intro}</p>
        <div className="pb-4">{body}</div>
      </SheetBody>
    </Sheet>
  );
}

/* ───────── Fenêtre des notifications ───────── */

export function NotifSheet({ open, onClose, onLater, onDone }: { open: boolean; onClose: () => void; onLater: () => void; onDone: () => void }) {
  const { refreshMe } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function onEnable() {
    setBusy(true);
    setProblem(null);
    const r = await enablePush();
    if (r === "enabled") {
      track("notif_accepted");
      await refreshMe();
      toast("Notifications activées. Tu peux les couper à tout moment dans Réglages.", "flame");
      onDone();
    } else if (r === "denied") {
      setProblem(
        "Tu as refusé la demande du navigateur. Pour changer d'avis, ouvre les réglages de ton téléphone ou du site, rubrique Notifications.",
      );
    } else if (r === "unsupported") {
      setProblem("Ce navigateur ne gère pas les notifications. Sur iPhone, ajoute d'abord Kudo à ton écran d'accueil.");
    } else {
      setProblem("L'activation n'a pas marché. Réessaie dans un instant.");
    }
    setBusy(false);
  }

  const denied = useNotifPermission() === "denied";

  return (
    <Sheet open={open} onClose={onClose} label="Notifications Nouveau Kudo">
      <SheetBody
        actions={
          <>
            <Button variant="primary" size="lg" fullWidth icon="bell" loading={busy} onClick={onEnable} disabled={denied}>
              Activer les notifications
            </Button>
            <Button variant="ghost" size="md" fullWidth onClick={onLater}>
              Pas maintenant
            </Button>
          </>
        }
      >
        <div className="relative mx-auto mb-6 flex size-28 items-center justify-center">
          <span aria-hidden="true" className="a-glow absolute inset-0 rounded-full bg-dot/20 blur-2xl" />
          <span className="a-pop relative flex size-24 items-center justify-center rounded-[var(--r-xl)] bg-tint text-acc-text">
            <Icon name="bell" size={44} />
          </span>
        </div>
        <h2 className="text-center text-[28px] leading-[32px] text-fg-strong">Être prévenu(e) d&apos;un <em>nouveau Kudo</em> ?</h2>
        <p className="mt-3 mb-5 text-center text-[17px] leading-relaxed text-muted">
          C&apos;est ton choix : rien n&apos;est activé tant que tu ne confirmes pas. Voici ce que tu recevras.
        </p>

        <ul className="mx-auto mb-5 max-w-sm space-y-3">
          <Benefit>2 notifications par jour au maximum</Benefit>
          <Benefit>Jamais entre 22 h et 7 h (heure d&apos;Abidjan)</Benefit>
          <Benefit>Toujours le même message, sans rien de privé</Benefit>
          <Benefit>Tu peux tout couper dans Réglages</Benefit>
        </ul>

        <div className="fl-card mx-auto flex max-w-sm items-center gap-3 p-3" aria-hidden="true">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-[var(--choc-700)]">
            <KudoMark size={24} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-bold text-fg-strong">Kudo</p>
            <p className="truncate text-[14px] text-muted">Tu as un nouveau Kudo.</p>
          </div>
          <span className="shrink-0 text-[12px] text-muted">maintenant</span>
        </div>

        {(problem || denied) && (
          <p role="alert" className="mx-auto mt-5 max-w-sm rounded-[var(--r)] border border-line p-3 text-[15px] leading-snug text-muted">
            {problem ?? "Les notifications sont bloquées pour ce site. Ouvre les réglages de ton navigateur pour les autoriser."}
          </p>
        )}
      </SheetBody>
    </Sheet>
  );
}
