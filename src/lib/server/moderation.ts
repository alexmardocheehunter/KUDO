import type { PhotoMime } from "./photo";

/**
 * Modération automatique des photos de profil : INTERFACE branchable.
 *
 * ⚠ Aucun fournisseur n'est branché dans cette version. `NoopModerator` accepte
 * les photos qui passent les contrôles de format (photo.ts) et les marque
 * `unchecked`. Tant qu'un vrai `ImageModerator` n'est pas branché, il n'y a PAS
 * de modération automatique du contenu : c'est un point BLOQUANT avant le
 * lancement public (voir docs/BACKEND.md, « Avant le lancement »). Garde-fous
 * restants : signalement « photo inappropriée » (3 signalements = photo
 * masquée) et retrait manuel par l'ambassadeur / l'admin.
 */
export type ModerationVerdict =
  | { verdict: "approved" }
  | { verdict: "rejected"; reason: string }
  | { verdict: "unchecked" };

export interface ImageModerator {
  moderate(input: { bytes: Uint8Array; mime: PhotoMime; userId: string }): Promise<ModerationVerdict>;
}

export class NoopModerator implements ImageModerator {
  async moderate(): Promise<ModerationVerdict> {
    return { verdict: "unchecked" };
  }
}
