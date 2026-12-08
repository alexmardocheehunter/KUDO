"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { GoogleG, Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { AuthFlowError, linkGoogle } from "@/lib/api/auth";
import { openInExternalBrowser } from "@/lib/inapp-browser";
import { copyText } from "@/lib/ui/share";
import { usePlatform } from "@/lib/ui/platform";
import { track } from "@/lib/ui/track";
import { useApp } from "./AppProvider";

/**
 * « Ne perds pas tes flammes » : sécurise le compte anonyme avec Google (`linkIdentity`).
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
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-line text-success">
          <Icon name="shield" size={22} />
        </span>
        <div>
          <p className="text-[16px] font-bold text-fg">Compte sécurisé</p>
          <p className="text-[14px] text-muted">Tes flammes te suivent sur n&apos;importe quel téléphone.</p>
        </div>
      </div>
    );
  }

  const inApp = platform?.inApp.isInApp ?? false;

  async function onGoogle() {
    setBusy(true);
    setError(null);
    try {
      const r = await linkGoogle(next);
      if (r === "done") {
        track("account_secured");
        await refreshMe();
        toast("Compte sécurisé. Tes flammes sont à l'abri", "flame");
      }
    } catch (e) {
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
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-flame/15 text-flame">
          <Icon name="flame" size={22} filled />
        </span>
        <div className="min-w-0">
          <h2 id="secure-title" className="text-[22px] leading-tight text-fg">
            Ne perds pas tes flammes
          </h2>
          <p className="mt-1 text-[15px] leading-snug text-muted">
            Ton compte est anonyme : si tu changes de téléphone ou vides ton navigateur, tes flammes disparaissent. Un tap avec Google et c&apos;est réglé.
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
            Continuer avec Google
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
