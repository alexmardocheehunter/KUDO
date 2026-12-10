"use client";

import { useCallback, useState } from "react";
import type { InviteInfo } from "@/lib/contracts/types";
import { getInvite, friendlyError } from "@/lib/api";
import { useToast } from "@/components/ui/Toast";
import { useAsync } from "@/lib/ui/hooks";
import { copyText, inviteShareText, shareLink } from "@/lib/ui/share";
import { track } from "@/lib/ui/track";

/** Lien personnel d'invitation : lecture + partage (menu natif, sinon copie). */
export function useInviteShare(initial?: InviteInfo) {
  const toast = useToast();
  const state = useAsync(() => (initial ? Promise.resolve(initial) : getInvite()), initial ? "initial" : "fetch");
  const invite = state.data;
  const [sharing, setSharing] = useState(false);

  const share = useCallback(async () => {
    if (!invite) return;
    setSharing(true);
    // Intention seulement (jamais une preuve de diffusion) : les inscriptions via ton lien sont mesurées côté serveur.
    track("share_intent");
    try {
      const r = await shareLink({ url: invite.url, text: inviteShareText(invite.promo?.label ?? "Kudo") });
      if (r === "copied") toast("Lien copié. Colle-le dans ton statut ou ton groupe");
      else if (r === "shared") toast("Menu de partage ouvert. Merci d'inviter ta communauté !", "flame");
      else if (r === "error") toast("Le partage n'a pas marché. Copie le lien à la main.");
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setSharing(false);
    }
  }, [invite, toast]);

  const copy = useCallback(async () => {
    if (!invite) return;
    const r = await copyText(invite.url);
    toast(r === "copied" ? "Lien copié" : "Impossible de copier le lien");
  }, [invite, toast]);

  return { invite, loading: state.loading, error: state.error, sharing, share, copy };
}
