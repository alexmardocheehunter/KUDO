"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { GoogleG, Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { AuthFlowError, linkGoogle } from "@/lib/api/auth";
import { openInExternalBrowser } from "@/lib/inapp-browser";
import { copyText } from "@/lib/ui/share";
import { usePlatform } from "@/lib/ui/platform";
import { clearSecurePending, markSecurePending } from "@/lib/ui/auth-return";
import { track } from "@/lib/ui/track";
import { useApp } from "./AppProvider";

/**
 * « Sécuriser mon compte » : relie le compte anonyme existant à Google (`linkIdentity`). C'est le MÊME compte : aucune
 * fusion : tes Kudos et tes votes sont conservés.
 * Dans le navigateur intégré (TikTok, Instagram) Google est refusé : on masque le bouton et on propose
 * « Ouvrir dans Chrome / Safari ».
 */
export function SecureAccountCard({ primary = false, next = "/reglages" }: { primary?: boolean; next?: string }) {
  const { me, refreshMe } = useApp();
  const platform = usePlatform();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!me) return null;

  if (!me.isAnonymous) {
    return (
      <div className="fl-card flex items-center gap-3 p-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[var(--r)] bg-success-bg text-success">
          <Icon name="shield" size={22} />
        </span>
        <div>
          <p className="text-[16px] font-bold text-fg">Compte sécurisé</p>
          <p className="text-[14px] text-muted">Tes Kudos te suivent sur n&apos;importe quel téléphone.</p>
        </div>
      </div>
    );
  }

  const inApp = platform?.inApp.isInApp ?? false;

  async function onGoogle() {
    setBusy(true);
    setError(null);
    // On note le rattachement AVANT de partir chez Google : au retour, la réussite n'est annoncée que si le serveur la confirme.
    markSecurePending();
    try {
      const r = await linkGoogle(next);
      if (r === "done") {
        clearSecurePending();
        track("account_secured");
        await refreshMe();
        toast("Compte sécurisé. Tes Kudos et tes votes sont conservés.", "flame");
      }
    } catch (e) {
      clearSecurePending();
      setError(e instanceof AuthFlowError ? e.message : "La connexion n'a pas marché. Réessaie.");
    } finally {
      setBusy(false);
    }
  }

  async function onExternal() {
    const url = window.location.href;
    if (openInExternalBrowser(url, platform?.inApp.os ?? "other") === "manual") {
      await copyText(url);
      toast("Lien copié : colle-le dans Safari");
    }
  }

  return (
    <section className="fl-card p-4" aria-labelledby="secure-title">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[var(--r)] bg-tint text-fg-strong">
          <Icon name="flame" size={22} />
        </span>
        <div className="min-w-0">
          <h2 id="secure-title" className="text-[22px] leading-[26px] text-fg-strong italic">
            Sécuriser mon compte
          </h2>
          <p className="mt-1 text-[15px] leading-snug text-muted">
            Ton compte est anonyme : si tu changes de téléphone ou vides ton navigateur, tu risques de le perdre. Relie-le à Google en un tap : tes Kudos et tes votes sont conservés, rien ne change.
          </p>
        </div>
      </div>
      <div className="mt-4">
        {inApp ? (
          <>
            <Button variant={primary ? "primary" : "secondary"} size="lg" fullWidth icon="external" onClick={onExternal}>
              Ouvrir dans {platform?.inApp.os === "ios" ? "Safari" : "Chrome"}
            </Button>
            <p className="mt-2 px-2 text-[13px] text-muted">
              Google refuse la connexion dans {platform?.inApp.name ?? "ce navigateur"}. Ouvre le lien dans ton navigateur habituel.
            </p>
          </>
        ) : (
          <Button
            variant={primary ? "primary" : "secondary"}
            size="lg"
            fullWidth
            iconNode={<GoogleG />}
            loading={busy}
            onClick={onGoogle}
          >
            Sécuriser avec Google
          </Button>
        )}
        {error && (
          <p role="alert" className="mt-3 px-2 text-[14px] text-danger">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
