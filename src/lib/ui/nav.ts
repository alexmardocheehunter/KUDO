/**
 * Navigation complète (rechargement) : repart d'un état propre après suppression de compte ou réinitialisation
 * de la démo. Le routeur de Next garderait des données du joueur précédent en mémoire.
 */
export function hardNavigate(path: string) {
  window.location.assign(new URL(path, window.location.origin).href);
}
