import type { Me } from "@/lib/contracts/types";

/**
 * État d'appartenance du joueur (contrat v2 : `Me.membershipStatus` + `Me.quarantinedUntil`).
 * Lu de façon tolérante : un serveur qui n'envoie pas encore ces champs = membre actif.
 * La vérité reste côté serveur (le front n'applique aucune règle de quarantaine, il l'affiche).
 */
export type MembershipState = "active" | "quarantined" | "removed";

export interface MemberStatus {
  state: MembershipState;
  /** Fin de la vérification de 24 h (ISO), seulement en quarantaine. */
  until: string | null;
}

export function memberStatus(me: Me): MemberStatus {
  const m = me as Me & { membershipStatus?: string; quarantinedUntil?: string | null };
  const state: MembershipState = m.membershipStatus === "quarantined" || m.membershipStatus === "removed" ? m.membershipStatus : "active";
  return { state, until: state === "quarantined" ? (m.quarantinedUntil ?? null) : null };
}
