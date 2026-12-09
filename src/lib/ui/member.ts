import type { Me } from "@/lib/contracts/types";

/**
 * État d'appartenance du joueur (contrat v2 : `Me.membershipStatus` + `Me.quarantinedUntil`).
 * Champ absent = membre actif. La vérité reste côté serveur : le front n'applique aucune règle de quarantaine, il l'affiche.
 */
export type MembershipState = NonNullable<Me["membershipStatus"]>;

export interface MemberStatus {
  state: MembershipState;
  /** Fin de la vérification de 24 h (ISO), seulement en quarantaine. */
  until: string | null;
}

export function memberStatus(me: Me): MemberStatus {
  const state: MembershipState = me.membershipStatus ?? "active";
  return { state, until: state === "quarantined" ? (me.quarantinedUntil ?? null) : null };
}
