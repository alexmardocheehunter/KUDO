"use client";

import { useEffect } from "react";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import {
  authErrorMessage,
  captureAuthError,
  clearSecurePending,
  hasSecurePending,
  useAuthError,
  type AuthErrorContext,
} from "@/lib/ui/auth-return";
import { track } from "@/lib/ui/track";
import { useApp } from "./AppProvider";

/**
 * Message d'échec au retour de Google (`?auth_error=`). Fermable ; `role="alert"` pour être annoncé aux lecteurs d'écran.
 * `context="admin"` : formulation sans « ton profil » (connexion d'un administrateur).
 */
export function AuthErrorNotice({ context = "player", className = "" }: { context?: AuthErrorContext; className?: string }) {
  const { code, dismiss } = useAuthError();
  if (!code) return null;
  return (
    <div role="alert" className={`fl-card flex items-start gap-3 rounded-[var(--r-lg)] px-4 py-3 ${className}`}>
      <Icon name="alert" size={20} className="mt-0.5 shrink-0 text-danger" />
      <p className="min-w-0 flex-1 text-[15px] leading-snug text-fg">{authErrorMessage(code, context)}</p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Fermer ce message"
        className="-my-1 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:text-fg"
      >
        <Icon name="x" size={18} />
      </button>
    </div>
  );
}

/**
 * Au retour de Google sans erreur : annonce « Compte sécurisé » seulement si le serveur confirme que le compte n'est plus
 * anonyme ET qu'un rattachement avait été lancé depuis ce navigateur. Sinon (retour arrière, abandon), rien n'est annoncé.
 * Sous <AppProvider>, une fois `me` chargé.
 */
export function SecureReturn() {
  const { me } = useApp();
  const toast = useToast();
  const anonymous = me?.isAnonymous;

  useEffect(() => {
    if (anonymous === undefined || anonymous) return;
    // Un échec dans l'adresse l'emporte : on le lit d'abord (il efface aussi le rattachement en attente).
    if (captureAuthError() !== null) return;
    if (!hasSecurePending()) return;
    clearSecurePending();
    track("account_secured");
    toast("Compte sécurisé. Tes Kudos et tes votes sont conservés.", "flame");
  }, [anonymous, toast]);

  return null;
}
