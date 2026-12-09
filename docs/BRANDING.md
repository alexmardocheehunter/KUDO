# Branding — Kudo

Source : capture `reference-branding-dark.jpg` (mode sombre, écran « Sujets » d'un projet existant de l'équipe).
La capture ne sert **que** de référence de branding. Le contenu fonctionnel est dans `docs/KUDO-PLAN.md`.
Les couleurs ci-dessous ont été échantillonnées sur les pixels de la capture et **n'ont pas changé** avec le renommage : seuls le nom et le
logotype passent de « Flamme » à « Kudo ».

## Nom et logotype

- Le produit s'appelle **Kudo**. Un compliment reçu = **un Kudo** ; plusieurs = **des Kudos** (majuscule, « Kudos » prend un s). Jamais « une flamme » à l'écran.
- **Logotype** : la flamme à dégradé (`FlameMark`, jaune vers orange `--flame`) suivie du mot « Kudo » en serif (*Source Serif 4*, graisse 500), en `--text`.
  Sur l'admin, une pastille « Admin » à contour l'accompagne. Pas de variante en capitales ni de point d'exclamation.
- Aux endroits où le nom est utilisé : titre de page « Kudo », manifeste PWA (`name` / `short_name` « Kudo »), aperçu de lien (OpenGraph), cartes de partage
  (signature « Kudo »), notifications (titre « Kudo »), pages légales, admin.
- Les noms **techniques** gardent « flame » / `fl_` (code, clés de stockage, cookies, routes `/flammes`, variable `--flame`) : ce n'est pas du branding, ne pas les renommer.
- On parle de **communauté** (« ta communauté », « le lien de ta communauté »), jamais d'école, de classe ou de promo à l'écran. Public : 18 ans et plus.

## Principe

- **Mode clair (beige) = thème PRINCIPAL et par défaut** (demande explicite d'Alex : fond général clair/beige), **même couleur secondaire** (jaune doré) que le sombre. C'est lui qu'un nouveau joueur voit, quel que soit le réglage de son téléphone.
- **Mode sombre** = option, fidèle à la capture de référence.
- Thème : **clair par défaut** ; Réglages propose « Clair » (défaut), « Sombre » et « Auto (système) », mémorisé en `localStorage`. Sans JavaScript : clair. Pas de flash au chargement (script inline dans `<head>`).
- Partout où un thème est un paramètre (cartes de partage, image OpenGraph, `theme_color` et `background_color` de la PWA) : **clair par défaut**.

## Tokens de couleur

| Token | Sombre | Clair (beige) | Usage |
| --- | --- | --- | --- |
| `--bg` | `#0E0D0B` | `#F4EDE0` | fond de page |
| `--surface` | `#151410` | `#FBF7EE` | cartes, lignes de liste |
| `--surface-nav` | `#11100C` | `#F8F2E6` | barre d'onglets du bas, en-têtes collants |
| `--border` | `#2D2A25` | `#E2D9C6` | contours 1 px des cartes, champs, séparateurs |
| `--track` | `#25221B` | `#E8DFCB` | rail des barres de progression |
| `--text` | `#FAFAF2` | `#1A1814` | texte principal, titres |
| `--text-muted` | `#A9A697` | `#6B665A` | sous-titres, libellés, onglet inactif |
| `--accent` | `#F6CB4E` | `#F6CB4E` | **couleur secondaire** : bouton principal, filtre actif, case cochée |
| `--on-accent` | `#0E0D0B` | `#1A1814` | texte posé sur un fond `--accent` |
| `--flame` | `#ED6636` | `#ED6636` | barres de progression, flamme du logotype, compteurs |

Règles :
- Le jaune est un **remplissage** (boutons, pastilles actives, cases), pas une couleur de texte en mode clair : `#F6CB4E` sur beige est illisible. En clair, un lien = `--text` souligné avec un trait `--accent` épais.
- Contraste texte ≥ 4,5:1 dans les deux modes (vérifier `--text-muted` sur `--bg` et `--surface`).
- Un seul accent fort par écran : une action principale = un bouton jaune plein.

## Typographie

- **Titres d'écran et grands textes** : serif (référence : *Source Serif 4*, graisse 500). Ex. « Sujets » ≈ 32 px, titre d'état vide ≈ 26 px, interligne serré.
- **Interface** (boutons, champs, listes, onglets) : sans-serif neutre (référence : *Inter*).
- **Libellés de section** : majuscules, espacement des lettres +0,08 em, 12–13 px, gras, `--text-muted` (ex. « ENTITÉS QUI MONTENT »).
- Les polices doivent venir d'un **paquet npm** (`@fontsource/...`) et non de `next/font/google` : la machine de build n'a accès qu'aux registres de paquets, et le rendu de cartes de partage (satori) a besoin de fichiers `.woff`/`.ttf` locaux.

## Formes et composants (valeurs en px à 360 px de large ; la capture est en 3x sur 390 pt)

- Marges horizontales de page : **16 px**.
- **Boutons et champs : pilule** (rayon complet), hauteur ≈ **36–44 px** (cible tactile ≥ 44 px pour les actions principales), contour 1 px `--border`.
- **Bouton principal** : fond `--accent`, texte `--on-accent`, graisse 500, icône bulle à gauche possible (cf. « Demander »).
- **Sélecteur segmenté** (6 h / 24 h / 7 j) : pilule contenant, segment actif plein `--accent`.
- **Cartes** : fond `--surface`, contour 1 px `--border`, rayon ≈ **16–20 px**, padding 16 px. Pas d'ombre en sombre ; ombre très douce autorisée en clair.
- **Pastille d'état** (« à confirmer ») : pilule à contour, texte `--text-muted`, 13 px.
- **Barre de progression** (compteur d'ouverture d'une communauté, indicateurs d'admin) : **barre `--flame` sur rail `--track`**. Aucun classement ni score public : les votes reçus ne sont jamais affichés.
- **Barre d'onglets du bas** (3 onglets : Sondage, Mes Kudos, Réglages) : fond `--surface-nav`, trait supérieur `--border`, icône + libellé 12 px ; actif = `--text` en gras ; inactif = `--text-muted`.
- Séparateurs horizontaux 1 px `--border` entre grandes zones.
- Zones de pouce : actions principales en bas d'écran (cf. SPEC « boutons à portée du pouce »).

## Mouvement et animations

- Public cible : Android d'entrée de gamme en 3G/4G. **Animer uniquement `transform` et `opacity`**, jamais de propriétés qui forcent un recalcul de mise en page.
- Durées 150–250 ms, courbes douces ; ressort léger pour les Kudos reçus et le choix d'un prénom.
- Respecter `prefers-reduced-motion` (animations réduites à un fondu).
- `framer-motion` est installé : l'utiliser avec `LazyMotion` + `domAnimation` (bundle réduit), sinon CSS pur.
- Moments à soigner : choix d'un prénom (feedback immédiat), transition entre questions, compteur de communauté qui se remplit, arrivée d'un Kudo, carte de partage.

## Voix et langue

- Interface **en français**, tutoiement, ton chaleureux, une touche de nouchi dosée (cf. exemples de questions dans `docs/KUDO-PLAN.md`). Jamais ironique ni moqueur : le produit est « que du positif ».
- Messages d'erreur courts, sans jargon, avec une action (« Réessayer », « Ouvrir dans Chrome »). Jamais de code technique à l'écran (ex. un échec de connexion Google se dit « La connexion avec Google n'a pas marché. Réessaie »).
- **Modération** : toujours neutre, sans accuser ni détailler. Exemple : « Ton profil est en vérification pendant 24 h. Tes Kudos restent lisibles. » Aucune mention de qui a signalé, ni du nombre de signalements.
- **Notifications** : une seule, facultative, texte **générique** et jamais de contenu privé (pas de prénom, pas de question). Titre « Kudo », corps « Tu as un nouveau Kudo. ». Fenêtre d'explication : « Être prévenu(e) d'un nouveau Kudo ? » (2 par jour au maximum, silence de 22 h à 7 h heure d'Abidjan, désactivable dans Réglages).
- **Partage** : l'invitation ne promet rien en échange (pas de déblocage, pas de crédit). Le partage est une envie, jamais une obligation.
- **Compte** : « Sécuriser mon compte » relie Google au même compte ; la phrase à garder : « tes Kudos et tes votes sont conservés ».
- **Pages légales** : le bandeau « à valider juridiquement » reste visible ; on n'affirme aucune conformité réglementaire (en particulier ARTCI) tant qu'elle n'est pas établie.
