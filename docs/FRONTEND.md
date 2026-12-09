# Flamme : front-end

Périmètre : tout ce que l'utilisateur voit. Le lien avec le back est `docs/CONTRACT.md` + `src/lib/contracts/types.ts`.
Next 16.5.1 (App Router, `cacheComponents` et `partialPrefetching` activés), React 19, Tailwind 4, TypeScript.
Interface en français, tutoiement, ton chaleureux avec un peu de nouchi dosé. Le thème **clair (fond beige) est le thème par
défaut**, quel que soit le réglage du système. Le `README.md` à la racine donne le démarrage rapide ; ce fichier est le détail.

## Lancer

```bash
npm run dev                                   # contre l'API réelle (src/app/api, Supabase requis)
NEXT_PUBLIC_API_MOCKS=1 npm run dev           # tout le front sans back : routeur simulé dans le navigateur
NEXT_PUBLIC_API_MOCKS=1 NEXT_PUBLIC_SITE_URL=http://localhost:3100 npm run build && npx next start -p 3100
npm run lint && npx tsc --noEmit && npm run build
```

Variables lues par le front : `NEXT_PUBLIC_API_MOCKS` (`1` = mode simulé), `NEXT_PUBLIC_SITE_URL` (liens partagés et
rendu serveur), `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (abonnement push). Aucun secret côté front.

## Mode simulé (`NEXT_PUBLIC_API_MOCKS=1`)

- `src/lib/api/client.ts` : `api()` importe dynamiquement `./mock/router` quand le mode est actif. L'état vit dans
  `localStorage` (`fl_mock_db_v1`), donc il survit aux rechargements. `window.__flMock.reset()` (ou « Réinitialiser la démo »
  dans Réglages) remet tout à zéro.
- Codes de démo : `fhb-droit-l3` (17/20, se remplit tout seul puis s'ouvre), `esatic-rt-l3` (déjà ouverte), alias `demo` et `k9x2`.
- Paramètres de débogage (en mode simulé seulement) : `?fl_platform=ios|ios-installed|android|tiktok|instagram|desktop`
  (mémorisé) et `?fl_role=ambassador|player|admin`.
- Cliquer sur « Partager » pendant la pause arme un ami simulé qui rejoint 5 s plus tard (pour voir le déblocage).
- Les cartes de partage s'aperçoivent sur `/mock/share/flame/{id}?q=…&label=…&n=…&t=…&link=…&theme=dark|light` et
  `/mock/share/promo-counter?…` (404 hors mode simulé). Sans `theme`, la carte est claire.
- Admin : `POST /api/__mock/admin-session` (bouton « Entrer en mode démo » sur `/admin`). Le simulé couvre aussi les photos à
  vérifier (5 photos de départ), tous les réglages (heures calmes comprises) et, avec `?fl_role=ambassador`, la vue « Ma promo ».
- Le routeur simulé est un chunk chargé à la demande : il reste dans `.next/static` en mode réel mais n'est jamais téléchargé
  (la condition `NEXT_PUBLIC_API_MOCKS === "1"` est évaluée à l'exécution quand la variable n'est pas définie au build).

## Arbre des routes

| Route | Écran |
| --- | --- |
| `/` | Accueil sans lien (explique comment arriver par le lien d'une promo ; reprend la session si elle existe) |
| `/j/[code]` | Accueil de promo : compteur « 17/20 pour ouvrir », bouton Rejoindre. `opengraph-image.tsx` : aperçu de lien 1200×630 |
| `/j/[code]/profil` | Profil rapide : prénom, genre, filière, photo facultative, case 18+ |
| `/sondage` | Sondage : verrouillé (compteur + invitation), question en cours (4 choix, passer, mélanger, options), pause + invitation |
| `/flammes` | Mes flammes (non lues d'abord) ; carte « sécuriser mon compte » et invitation photo après la première |
| `/flammes/[id]` | Carte de partage de la flamme (aperçu 1080×1920, partage natif, enregistrement) |
| `/classement` | Classement de la promo, filtre par thème |
| `/reglages` | Profil, photo (recadrage), notifications, installation, apparence (Clair par défaut / Sombre / Auto), invitation, suppression du compte, liens légaux |
| `/auth/callback` | Retour Google (liaison de compte), redirection sûre vers `next` |
| `/conditions`, `/confidentialite`, `/suppression-donnees` | Pages légales (à valider par un juriste, bandeau visible) |
| `/admin` | Tableau de bord (6 indicateurs, 7/28/90 jours, entonnoir, tailles d'échantillon) |
| `/admin/questions`, `/admin/promos`, `/admin/signalements`, `/admin/photos`, `/admin/reglages` | Gestion. Photos : file « À vérifier » / « Approuvées » (approuver ou refuser). L'ambassadeur a Signalements, Photos et « Ma promo » (`/admin/promos` : niveau d'ouverture seulement), limités à sa promo |
| `/mock/share/*` | Aperçu des cartes en mode simulé |
| `not-found.tsx`, `error.tsx` | 404 et erreur (le `retry` de cette version de Next remplace `unstable_retry`) |

Le groupe `(app)` partage `AppShell` (profil chargé, barre d'onglets, bandeau de notifications, fenêtres d'installation).

## Composants clés

- `src/components/ui/` : Button, Form (Field, Switch, Segmented, Checkbox, ChoiceCards), Sheet (plein écran / bas), Toast,
  TabBar, ScoreBar, Display, Icon (FlameMark à dégradé unique via `useId`).
- `src/components/app/` : `AppProvider` (contexte `useApp`, `load()` + `commit()`), `AppShell`, `PollScreen` + `PollStates`,
  `FlamesScreen`, `ShareCardScreen`, `LeaderboardScreen`, `SettingsScreen`, `ProfileForm`, `PhotoCropper`,
  `SecureAccountCard`, `PromptProvider` + `PromptSheets` (installation Android / iPhone / navigateur intégré, notifications),
  `NotifBanner`, `PwaBootstrap`, `useInviteShare`.
- `src/components/admin/` : `AdminShell` (connexion Google ou démo, `useAdmin`, garde ambassadeur), Dashboard,
  QuestionsAdmin (import par lot `texte | thème | audience`), PromosAdmin (admin : toutes les promos ; ambassadeur : `MyPromo`),
  ReportsAdmin, PhotosAdmin, SettingsAdmin (tous les champs d'`AdminSettings`, y compris heures calmes des notifications ; les
  clés numériques ou booléennes inconnues du front tombent dans une carte « Autres paramètres », donc un réglage ajouté par le back
  reste modifiable).
- `src/lib/api/` : `client.ts` (fetch typé, `ApiError`, mode simulé), `endpoints.ts` (joueur), `admin.ts` (tout l'admin ; **non
  réexporté** par `index.ts`, donc absent des bundles du joueur), `auth.ts`, `errors.ts`
  (`friendlyError` : messages en français), `server.ts` (`fetchPromoPreview` en `'use cache'`), `mock/`.
- `src/lib/ui/` : thème (`theme-boot.ts` = constantes et script de démarrage sans React, `theme.tsx` = fournisseur), `platform.ts` (détection iOS / Android / navigateur intégré), `pwa.ts`, `share.ts`,
  `image.ts` (recadrage et compression de la photo), `track.ts`, `nav.ts` (`hardNavigate`), `storage.ts`.
- `src/lib/share-card/` : `FlameCard`, `PromoCounterCard` (satori : flex seulement, styles en ligne), polices `.woff` locales
  lues avec des chemins littéraux (nécessaire au traçage des fichiers sur Vercel). Zones de sécurité : 230 px en haut, 320 px
  en bas. Le back les importe via `@/lib/share-card`.
- `public/` : `manifest.webmanifest` (`start_url` `/sondage?source=pwa`), `sw.js` (hors ligne, push, jamais `/api`), `offline.html`, `icons/`.

## Design

- Jetons de couleur dans `src/app/globals.css` : `:root` = **clair (beige)**, `:root[data-theme="dark"]` = sombre ; plus aucun repli
  `prefers-color-scheme` dans le CSS (sans JavaScript, c'est donc clair). Reliés à Tailwind par `@theme inline`.
- Thème : Réglages propose **Clair (défaut) / Sombre / Auto (suit le téléphone)**, mémorisé dans `localStorage` (`fl_theme`).
  Rien de mémorisé = clair, même si le système est sombre. Un script inline (`BOOT_SCRIPT`, `theme-boot.ts`) pose `data-theme` sur
  le thème **résolu** et la balise `theme-color` avant le premier rendu : pas de flash. `themeColor` et le manifeste valent `#F4EDE0`.
  Icônes, aperçu de lien (OG), cartes de partage et pages `/mock/share` sont claires par défaut (`?theme=dark` pour forcer le sombre).
- Toasts : ancrés à 144 px du bas (+ zone de sécurité) pour ne jamais recouvrir l'en-tête du sondage ni la barre d'onglets.
- Animations en CSS pur, désactivées avec `prefers-reduced-motion`. Polices Inter et Source Serif 4 en auto-hébergement.
- Jetons ajoutés pour l'accessibilité : `--border-strong` (contours des interrupteurs et cases, 3:1) et `--accent-edge`
  (liseré foncé autour du jaune en thème clair, classe `.fl-accent-edge`).

## Décisions et hypothèses

- Les écrans lisent `Me` pour tout : `GET /api/me` répond `404` tant que la personne n'a pas rejoint (le front envoie vers
  l'inscription) ; un admin sans profil joueur reçoit un `Me` synthétique (`isAdmin: true`), ce que `/admin` suppose.
- `Flame.seen?` est facultatif : sans lui, les `unreadCount` flammes les plus récentes sont traitées comme non lues.
- L'ambassadeur a « Signalements », « Photos » et « Ma promo » dans l'admin ; il est redirigé s'il ouvre une autre page. « Ma promo »
  n'envoie que `{ scope }` (le back refuse `openThreshold`) et n'offre d'élargir que si `Me.promo.suggestWiden` est vrai (il peut
  toujours resserrer). Côté admin, la liste des promos n'a pas `suggestWiden` : la ligne « Sous le seuil depuis plus de 7 jours »
  est une approximation à partir de `createdAt` (le compte réel repart à chaque changement, côté back).
- Photos : chemins relatifs `/api/photos/{userId}?v=` (bucket privé), affichés dans des `<img>` classiques avec cookies.
- Aperçu de lien : `GET /api/promos/by-invite/{code}?preview=1` côté serveur pour ne pas compter un clic (voir CONTRACT).
- Les pages légales sont des brouillons : adresses e-mail et mentions à remplacer (bandeau « à valider par un juriste »).
- Cibles tactiles : toutes >= 44 px (filtres du classement et sélecteur 7/28/90 jours : 44 px réels ; lien « App » de l'admin : 44 px).
  Les interrupteurs (56×32) et les boutons `sm` (36 px) ont une zone de toucher élargie par pseudo-élément (52 px et 44 px) ; l'audit
  qui lit la boîte les signale à tort, une sonde `elementFromPoint` confirme la zone réelle.
- Signalement : « Ce profil utilise mon nom, ce n'est pas moi » (`claim_name`) ajouté à la liste des motifs.

## Ajouts au contrat (voir le changelog de CONTRACT.md)

`AdminPromoCreate`, `AdminMember`, `AdminForbiddenName`, `Flame.seen?`, `?preview=1` sur `promos/by-invite`, `?theme=` sur les
endpoints de partage. Le front utilise aussi les ajouts du back : `ReportResolveAction` (dont `remove_photo`),
`AdminMember.status`, `Me.membershipStatus`, `Kpis.sampleSizes`.

## Vérification

- `npx tsc --noEmit` (hors `tests/`, fichiers du back), `npm run lint` et `npm run build` : verts.
- Parcours complet en mode simulé (Playwright, 360×800) : lien, profil (erreurs en direct, plus d'erreur périmée), promo verrouillée,
  ouverture, 12 questions (passer, mélanger, options), notifications, pause, invitation, flammes, carte de partage, classement,
  réglages, recadrage, suppression, fenêtres d'installation (Android avec `beforeinstallprompt` simulé, iPhone, TikTok), légal, admin
  (dont Photos : approuver, refuser, listes vides ; ambassadeur : Photos et « Ma promo »). Aucune erreur JS, aucun défilement horizontal.
- Thème (11 contrôles Playwright) : système sombre + rien de mémorisé = clair, aussi sans JavaScript ; « Sombre » persiste après
  rechargement ; « Auto » suit le système en direct et après rechargement ; « Clair » mémorisé résiste à un système sombre ; thème posé
  avant le premier rendu.
- Captures : jeu de référence **clair** dans `docs/screenshots/light/` (le système était réglé sur sombre pendant la prise : le clair
  s'affiche quand même), jeu sombre dans `docs/screenshots/dark/` (admin aussi en 1280 px, suffixe `-bureau`, sombre), cartes de partage
  dans `docs/screenshots/cartes/`. Nouveautés : `26-admin-photos`, `26b-admin-photos-vide`, `26c-admin-photos-approuvees`,
  `27-admin-ambassadeur-photos`, `27b-admin-ambassadeur-ma-promo`, `25-admin-reglages` (heures calmes).
- Contraste : toutes les paires de texte >= 4,5:1 dans les deux thèmes. Exceptions hors texte en thème clair : la flamme sur le
  fond (2,75:1) et le jaune plein (1,33:1), toujours accompagnés d'un chiffre ou d'un texte, et du liseré `.fl-accent-edge`.
- Traçage des polices (`outputFileTracingIncludes` dans `next.config.ts`) : les 4 `.woff` figurent dans les `.nft.json` de
  `/api/share/flame/[id]`, `/api/share/promo-counter`, `/j/[code]/opengraph-image` et `/mock/share/*` (vérifié sur un build local ; Vercel
  lui-même non testé).

### Budget JS (gzip, JS initial téléchargé par un navigateur moderne, build réel)

Mesure sur le HTML de chaque route (balises `<script>` + préchargements). Le chunk `polyfills` est `noModule` (38,6 Ko gzip) : les
navigateurs modernes ne le téléchargent pas ; l'ancien chiffre de 205 à 210 Ko l'incluait à tort. Plancher du framework : environ
121 Ko (React DOM 70,4 + client Next 46,5 + runtime Turbopack 4,5).

| Route | Avant | Après |
| --- | --- | --- |
| `/` | 158,4 | 148,4 |
| `/j/[code]` | 159,2 | 149,1 |
| `/j/[code]/profil` | 161,6 | 151,7 |
| `/sondage` | 170,4 | 161,1 |
| `/flammes` | 167,3 | 157,7 |
| `/flammes/[id]` | 166,1 | 156,5 |
| `/classement` | 165,8 | 155,5 |
| `/reglages` | 171,7 | 160,8 |
| `/conditions` | 150,6 | 140,0 |
| `/admin` | 163,6 | 153,9 |
| `/admin/questions` | 164,2 | 154,4 |
| `/admin/promos` | 165,2 | 155,5 |
| `/auth/callback` | 158,0 | 147,7 |

Ce qui a rapporté : `error.tsx` et `not-found.tsx` autonomes (ces limites de niveau racine entraînaient Button, Display et Link dans
toutes les pages et les dupliquaient), fenêtres d'installation et de notifications chargées à la demande, recadrage de photo chargé à
la demande, `PwaBootstrap` découplé (plateforme et service worker en imports dynamiques), séparation de l'API admin (`admin.ts`),
icônes inutilisées retirées. Le routeur simulé est un chunk présent dans `.next` mais jamais téléchargé en mode réel. L'objectif
de 100 Ko n'est pas atteignable : le plancher du framework est déjà à 121 Ko. Option `turbopackChunking` essayée : sans gain, retirée.

## Conformité à la SPEC (passe de finition)

Relecture ligne à ligne des sections Inscription, Installation / notifications / photo, Parcours et écrans, Limites et décisions,
Partage et boucle virale, Notifications, Acquisition. Écarts corrigés pendant la passe : motif de signalement `claim_name`, indication
« petites promos » (élargir après 7 jours) côté admin et côté joueur, vue « Ma promo » de l'ambassadeur (élargir ou resserrer), onglet
Photos (modération manuelle en attendant l'automatique), tous les réglages exposés (heures calmes, flamme de bienvenue, push),
profil : erreurs de saisie en direct.

Omissions volontaires (à connaître avant la mise en ligne) :

- **Bandeau de notifications** : masqué quand la permission est refusée (le navigateur ne la redemandera jamais ; le bandeau ne
  servirait qu'à frustrer) et tant que la personne n'a reçu aucune flamme. Le bandeau d'`AppShell` n'apparaît pas sur `/sondage`
  (chaque état du sondage place le sien dans son flux : verrouillé, bas de question, pause) ni sur `/flammes/[id]` (carte de partage).
  La fenêtre plein écran, elle, suit la SPEC (après la première session, puis à chaque ouverture, « Plus tard » = lendemain).
- **Détection de contenu inapproprié des photos** : pas de modèle côté front ; la vérification est manuelle (onglet Photos) en
  attendant la modération automatique décidée côté back.
- **Gestion des ambassadeurs côté ambassadeur** : nommer ou retirer un fondateur reste réservé à l'admin ; l'ambassadeur ne gère que le
  niveau d'ouverture de sa promo, ses signalements et ses photos.
- **Ligne « sous le seuil depuis plus de 7 jours » dans la liste admin des promos** : approximation par `createdAt` (voir ci-dessus).
- **Pont vers le jubensha, kit ambassadeur, vidéos TikTok** : hors du périmètre du front du pilote.

## Non vérifié

Authentification Supabase et liaison Google réelles, push réel (abonnement, heures calmes), partage natif sur appareil, comportement
iOS réel (simulé via `?fl_platform=`), intégration avec l'API réelle (le front n'a été exercé qu'en mode simulé ; le build complet
avec l'API compile), traçage des polices sur Vercel même (vérifié dans les `.nft.json` locaux), affichage sur de vrais appareils
Android d'entrée de gamme (poids et fluidité mesurés en local seulement).
