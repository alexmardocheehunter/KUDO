# Branding — KUDO « La Voix »

Source de vérité : `docs/brand/KUDO-Systeme-de-marque.html` (système de marque complet : jetons, symbole, logotype, composants, mouvements,
voix). Ce fichier est son **application au produit** : ce qui est repris, comment le code le fait, et ce qui n'est volontairement **pas** repris
(arbitrages avec `docs/KUDO-PLAN.md`). Il remplace l'ancien branding beige et jaune, supprimé.

## Nom, symbole et logotype

- Le produit s'appelle **Kudo** (logotype **KUDO** en capitales). Un compliment reçu = **un Kudo** ; plusieurs = **des Kudos**. Jamais « une flamme » à l'écran.
- **Symbole « K en trois gestes »** : un fût, un point qui prend la couleur du thème, deux branches détachées qui rayonnent du centre du point.
  Grille de 200 unités : fût `x 30 · y 20 · 36 × 160 · rx 18`, point `cx 96 · cy 100 · r 16`, branches `M132 67 L174 28.5` et `M132 133 L174 171.5`
  (trait 34, bouts ronds). **La géométrie est copiée telle quelle du fichier de marque : ne pas la retoucher.**
- **Logotype** : le K est le symbole, suivi de U, D, O en Georgia. Le symbole mesure `.69 em` de haut sur `.78 em` de large, lettres espacées de `.04 em`.
- Composants React (`src/components/ui/Brand.tsx`) :
  - `<KudoMark size animate rings ink dot />` : symbole seul (carré). Le fût et les branches suivent `--sym-ink` (par défaut `currentColor`), le point
    suit `--sym-dot` (par défaut `--dot`, donc le thème de couleur choisi).
  - `<KudoLogo size animate rings />` : logotype ; `size` = corps de police en px ; texte alternatif « Kudo » pour les lecteurs d'écran.
  - **Ouverture** (`animate`) : le point rebondit, le fût se pose, les branches se tracent, puis U, D, O en cascade (≤ 700 ms), **une seule fois**, jamais en
    boucle. `rings` ajoute trois ondes depuis le point. Rien ne bouge avec `prefers-reduced-motion`.
- L'ancienne flamme n'existe plus nulle part : en-têtes, onboarding, états vides, `offline.html`, admin, menu d'onglets (le symbole remplace l'icône « flamme »),
  icônes d'application, cartes de partage.
- Les noms **techniques** gardent « flame » / `fl_` (code, clés de stockage, cookies, routes `/flammes`, variable `--flame` = le point du thème) : ce n'est
  pas du branding, ne pas les renommer.
- On parle de **communauté**, jamais d'école, de classe ou de promo à l'écran. Public : 18 ans et plus.

## Deux modes, trois couleurs

| Réglage | Valeurs | Attribut sur `<html>` | Défaut | Stockage (appareil seulement, jamais envoyé au serveur) |
| --- | --- | --- | --- | --- |
| Mode | Jour · Nuit · Auto | `data-mode="jour"` ou `"nuit"` | **Jour, même si le téléphone est en sombre** | `fl_theme` = `light` / `dark` / `system` |
| Couleur | Corail · Bleu · Rose | `data-theme="corail"` / `"bleu"` / `"rose"` | **Corail** | `fl_accent` = `corail` / `bleu` / `rose` |

- Jour = fond blanc ; nuit = chocolat 950. « Auto » est le seul réglage qui suit le téléphone.
- Un script inline dans `<head>` (`BOOT_SCRIPT`, `src/lib/ui/theme-boot.ts`) pose les deux attributs **avant le premier rendu** : aucun flash. Sans JavaScript :
  jour + corail (les valeurs de `:root`).
- **La couleur n'est pas présélectionnée par un genre** (le genre n'est plus collecté) : corail tant que la personne n'a pas choisi, choix libre dans
  Réglages (3 pastilles de 44 px), stocké localement, aucun champ serveur.
- `theme-color` (barre d'état) : `#FFFFFF` le jour, `#1A110D` la nuit ; manifeste PWA `theme_color` et `background_color` : `#FFFFFF`.

## Jetons (`src/app/globals.css`)

Les noms d'avant la marque sont conservés (`--accent`, `--flame`, `--text`…) avec de nouvelles valeurs ; Tailwind y accède par `@theme inline`
(`bg-bg`, `text-fg`, `text-muted`, `bg-surface`, `border-line`, `bg-acc`, `text-acc-text`, `bg-dot`, `bg-tint`, `bg-ink`…).

**Chocolat** : `--choc-950 #1A110D` · `900 #261A14` · `850 #33241C` · `800 #3B231A` · `700 #4A2C21` · `600 #6E4A3A` · `400 #A98572` · `300 #C9B6A8` · `200 #EADFD7` · `100 #F7F1EC` · blanc.

| Rôle | Jour | Nuit |
| --- | --- | --- |
| `--bg` | `#FFFFFF` | `#1A110D` |
| `--surface` / `--card` | `#F7F1EC` / `#FFFFFF` | `#261A14` |
| `--border` / `--track` | `#EADFD7` | `#3E2D24` |
| `--border-strong` (cases, bascules : ≥ 3:1) | `#8C6C5B` | `#8C7566` |
| `--text` (encre) / `--text-strong` | `#4A2C21` / `#3B231A` | `#F7F1EC` / `#FFFFFF` |
| `--text-muted` | `#6E4A3A` | `#C9B6A8` |
| `--faint` (icônes inactives, **jamais du texte**) | `#A98572` | `#8C7566` |
| `--accent` / `--ink` (bouton « avancer ») | chocolat `#4A2C21` | crème `#F7F1EC` |
| `--on-accent` / `--on-ink` | `#FFFFFF` | `#1A110D` |
| Succès / erreur / alerte / info | `#4E6B3F` · `#9E2F24` · `#8A5A14` · `#3F5A73` | éclaircis : `#9DC48A` · `#E8887A` · `#E0B060` · `#8FB0D0` |

**Thèmes de couleur** (point / action / texte accent / teinte) :

| Thème | `--dot` (le point) | `--acc` (fond d'action : voter, bascule, sélection) | `--acc-text` jour (texte AA) | `--acc-text` nuit | `--tint` |
| --- | --- | --- | --- | --- | --- |
| Corail (défaut) | `#E0704F` | `#BD5034` | `#A5422B` | `#E0704F` | `#FBE9E2` |
| Bleu | `#3D78E0` | `#2D63C8` | `#2D63C8` | `#6E9BEA` | `#E6EEFB` |
| Rose | `#E0558A` | `#C93A70` | `#B52F63` | `#EE7BA6` | `#FBE6EE` |

**Rayons** `--r-sm 8` (badges) · `--r 14` (boutons, champs, lignes) · `--r-lg 20` (cartes) · `--r-xl 28` (feuilles). **Espacements** `--s1…s8` = 4, 8, 12, 16, 24, 32, 48, 64.
**Courbes** `--ease` `cubic-bezier(.2,.8,.2,1)` · `--ease-out` `cubic-bezier(.16,1,.3,1)` · `--ease-spring` `cubic-bezier(.34,1.56,.64,1)`.
**Durées** `--d-fast 180 ms` · `--d 320 ms` · `--d-slow 600 ms`. **Ombres** très douces (`--shadow-card`, `--shadow-pop`), aucune en nuit sur les cartes.

**Contrastes mesurés** (rapport WCAG) : encre sur blanc 12,55 ; `--text-muted` sur blanc 7,77 ; blanc sur `--acc` corail 4,82 (bouton « voter ») ; les textes accent
du jour passent AA sur blanc et sur leur teinte ; les variantes éclaircies de la nuit passent AA sur le chocolat 950. Anneau de focus : `--focus` (accent le jour,
crème la nuit), 3 px, visible au clavier.

## Typographie

- **Georgia partout**, pile `Georgia, "Gelasio", "Times New Roman", serif` (`--font`). Gelasio (`@fontsource/gelasio`, importé dans `src/app/layout.tsx` :
  latin 400, 400 italique, 500, 700) a la métrique de Georgia et la remplace sur Android et partout où Georgia manque. Inter et Source Serif 4 ne sont plus importées.
- Échelle : **display** 44/48 · **question** 28/32 · **titre de carte** 22/26 italique · **corps** 17/26 · **légende** 13/18 en capitales, espacement +0,14 em.
- **Le mot qui compte** : en italique, couleur `--acc-text` (balise `<em>`, stylée globalement). Ex. « La hype se *vote* ici. », « Ton prénom, et *c'est parti* ».
- Les polices viennent de paquets npm (`@fontsource/...`), pas de `next/font/google` (la machine de build n'a accès qu'aux registres de paquets). Les cartes de partage
  utilisent des `.woff` copiés dans `src/lib/share-card/fonts/` (satori ne lit pas le woff2).

## Composants

Cibles tactiles **≥ 44 px**, rayon **14 px**, jamais d'ombre lourde, focus visible, contraste AA.

| Composant | Règle |
| --- | --- |
| Bouton `primary` | chocolat (`--ink`) : sert à **avancer** |
| Bouton `vote` | `--acc`, texte blanc : sert à **voter** |
| Bouton `secondary` (« ligne ») / `ghost` / `danger` | contour fin / sans fond / erreur |
| Bouton désactivé | `--surface`, texte `--faint`, contour `--border` |
| Puces et filtres | pilule ; actif = chocolat plein |
| Badges (`Pill`) | rayon 8 ; tons : défaut, accent, **Nouveau** (teinte du thème), **Anonyme**, **Vote enregistré** (succès), alerte, erreur |
| Champs (`TextField`) | 52 px, rayon 14, contour `--border-strong`, focus = anneau + halo |
| Interrupteur (`Switch`) | fond `--acc` allumé ; le bouton glisse en 320 ms |
| Case (`Checkbox`) | remplissage `--acc`, rayon 8 |
| Notification dans l'appli (`Toast`) | bulle chocolat 800 avec le symbole, **entre par le bas avec un rebond** |
| Cartes | `--card`, rayon 20, contour `--border` |

## Mouvements

Jamais en boucle dans l'interface. Tout est neutralisé avec `prefers-reduced-motion` (états finaux immédiats, fondu court au plus).

| Moment | Mouvement | Code |
| --- | --- | --- |
| Ouverture du logo | point (rebond), fût, branches, U D O en cascade, ≤ 700 ms, une fois | `.k-anim` (`globals.css`), `<KudoLogo animate />` |
| Choix d'un nom | remplissage gauche → droite + coche qui rebondit, 320 ms | `.fl-opt`, `.fl-opt-chk` |
| Vote confirmé | le point s'allume + **3 ondes concentriques**, vibration légère (`navigator.vibrate(12)` si disponible) | `.fl-burst` dans `PollScreen` |
| Question suivante | sort à gauche, entre à droite, 350 ms, **sans fondu au noir** | `.a-q-out` / `.a-q-in` |
| Révélation d'un Kudo | carte qui se retourne (1000 ms) puis reflet (1400 ms) | `.a-flip` + `.a-shine` dans `FlamesScreen` |
| Notification dans l'appli | entre par le bas avec rebond, sort à 3,3 s | `.a-toast` |
| Interrupteur | glissement 320 ms | `.fl-switch::after` |

Règle de performance : n'animer que `transform` et `opacity` (public cible : Android d'entrée de gamme).

## Icônes d'application

`node docs/brand/make-icons.cjs` (Playwright + Chromium, aucun paquet à installer) génère, depuis le symbole : fond chocolat 950, fût et branches crème `#F7F1EC`,
**point corail** `#E0704F`.

| Fichier | Taille | Usage |
| --- | --- | --- |
| `public/icons/icon-192.png`, `icon-512.png` | 192, 512 | manifeste, `purpose: any` (coins arrondis 22 %) |
| `public/icons/icon-maskable-512.png` | 512 | `purpose: maskable` (plein cadre, symbole dans la zone de sécurité de 50 %) |
| `public/icons/apple-touch-icon.png` | 180 | iOS |
| `public/icons/badge-96.png` | 96 | badge de notification |
| `public/icons/icon.svg` | vectoriel | manifeste et onglet |
| `src/app/favicon.ico` | 16, 32, 48 | favicon |

À relancer si le symbole ou la couleur du point changent (les fichiers générés sont versionnés).

## Voix et langue

- **Tutoiement, direct, complice, un peu taquin, jamais méchant.** Interface en français. Une touche de nouchi dosée.
- **Slogan : « La hype se vote ici. »** (accueil, onboarding, description des métadonnées, aperçu de lien, cartes de partage).
- Formules maison : « **Tu fais sensation.** » (nouveaux Kudos, fin de séance), « **Ta communauté a voté.** », « **Les plus enjaillés** » (jamais « Le moins… » ni « Le pire… »).
- À éviter : classements publics complets, révéler qui a voté, couronnes, podiums, trophées.
- Messages d'erreur courts, sans jargon, avec une action (« Réessayer », « Ouvrir dans Chrome »). Jamais de code technique à l'écran.
- **Modération** : toujours neutre, sans accuser ni détailler. Ex. : « Ton profil est en vérification pendant 24 h. Tes Kudos restent lisibles. »
- **Notifications** : une seule, facultative, texte **générique** (titre « Kudo », corps « Tu as un nouveau Kudo. »), 2 par jour au plus, silence de 22 h à 7 h (Abidjan).
- **Partage** : l'invitation ne promet rien en échange. **Compte** : « tes Kudos et tes votes sont conservés ».
- **Pages légales** : le bandeau « à valider juridiquement » reste visible ; aucune conformité réglementaire (ARTCI) affirmée tant qu'elle n'est pas établie.

## Arbitrages : ce que le fichier de marque montre et que le produit n'implémente PAS

Le fichier de marque contient des maquettes qui contredisent les décisions de `docs/KUDO-PLAN.md`. Elles ne sont pas reprises :

| Maquette de marque | Décision produit |
| --- | --- |
| Carrousel « En tête », « Ça monte / Tendances », « ma cote +12 votes », carte « Les tops de la semaine » | **Aucun classement ni top.** L'accueil reste l'accueil existant (compteur de la communauté, séance, Kudos reçus), habillé aux couleurs de la marque |
| Champ « Votes » sur la couverture, « titre gagné » issu d'un classement | **Aucun nombre de votes** sur une carte partagée ni en public |
| Zone « Ajoute ta photo », couverture photo | **Aucune photo.** La couverture 9:16 est un modèle graphique (symbole, question, communauté, logotype, lien). La photo locale facultative est **reportée après le pilote** |
| Thème présélectionné par genre | Le genre n'est plus collecté : corail par défaut, choix libre en Réglages, stocké sur l'appareil |

La carte de partage reste anonyme : jamais le nom du votant, jamais un décompte (`flameCount` du contrat est ignoré).

## Cartes de partage (`src/lib/share-card/*`)

Modèle graphique 1080×1920, compatible satori (flex seulement, styles en ligne, aucune variable CSS) : logotype et slogan en haut, grand symbole avec trois ondes
fixes, « MA COMMUNAUTÉ A VOTÉ », question (dernier mot de 4 lettres ou plus en italique accent), pastille de communauté, lien dans un bouton chocolat (crème la nuit).
Zones de sécurité : 230 px en haut, 320 px en bas. Jour par défaut, nuit avec `theme=dark` ; le serveur ne passe pas de couleur, la carte reste **corail**
(`accent` est un paramètre facultatif local, utilisé par l'aperçu simulé `?accent=bleu|rose`). L'aperçu de lien d'invitation (1200×630) suit le même habillage.
