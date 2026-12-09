# Branding — Flamme

Source : capture `reference-branding-dark.jpg` (mode sombre, écran « Sujets » d'un projet existant de l'équipe).
La capture ne sert **que** de référence de branding. Le contenu fonctionnel est dans `SPEC.md`.
Les couleurs ci-dessous ont été échantillonnées sur les pixels de la capture.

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
| `--track` | `#25221B` | `#E8DFCB` | rail des barres de progression/score |
| `--text` | `#FAFAF2` | `#1A1814` | texte principal, titres |
| `--text-muted` | `#A9A697` | `#6B665A` | sous-titres, libellés, onglet inactif |
| `--accent` | `#F6CB4E` | `#F6CB4E` | **couleur secondaire** : bouton principal, filtre actif, case cochée |
| `--on-accent` | `#0E0D0B` | `#1A1814` | texte posé sur un fond `--accent` |
| `--flame` | `#ED6636` | `#ED6636` | barres de score, flammes, compteurs, indicateur ▲ |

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
- **Ligne de classement/score** : carte pleine largeur : nom en gras à gauche, catégorie en `--text-muted`, **barre `--flame` sur rail `--track`**, valeur en gras à droite suivie de ▲.
- **Barre d'onglets du bas** (4 icônes max) : fond `--surface-nav`, trait supérieur `--border`, icône + libellé 12 px ; actif = `--text` en gras ; inactif = `--text-muted`. Icône flamme pour l'onglet principal.
- Séparateurs horizontaux 1 px `--border` entre grandes zones.
- Zones de pouce : actions principales en bas d'écran (cf. SPEC « boutons à portée du pouce »).

## Mouvement et animations

- Public cible : Android d'entrée de gamme en 3G/4G. **Animer uniquement `transform` et `opacity`**, jamais de propriétés qui forcent un recalcul de mise en page.
- Durées 150–250 ms, courbes douces ; ressort léger pour les « flammes » reçues et le choix d'un prénom.
- Respecter `prefers-reduced-motion` (animations réduites à un fondu).
- `framer-motion` est installé : l'utiliser avec `LazyMotion` + `domAnimation` (bundle réduit), sinon CSS pur.
- Moments à soigner : choix d'un prénom (feedback immédiat + flamme qui s'envole), transition entre questions, compteur de promo qui se remplit, arrivée d'une flamme, carte de partage.

## Voix et langue

- Interface **en français**, tutoiement, ton chaleureux, une touche de nouchi dosée (cf. exemples de questions dans la spec). Jamais ironique ni moqueur : le produit est « que du positif ».
- Messages d'erreur courts, sans jargon, avec une action (« Réessayer », « Ouvrir dans Chrome »).
