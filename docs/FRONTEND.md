# Kudo : front-end

Périmètre : tout ce que l'utilisateur voit. Le lien avec le back est `docs/CONTRACT.md` (contrat v2) + `src/lib/contracts/types.ts`.
Next 16.5.1 (App Router, `cacheComponents` et `partialPrefetching` activés), React 19, Tailwind 4, TypeScript.
Interface en français, tutoiement, ton direct et complice. Marque **« La Voix »** (`docs/BRANDING.md`, source `docs/brand/KUDO-Systeme-de-marque.html`) :
le **jour (fond blanc) et la couleur corail sont les réglages par défaut**, quel que soit le réglage du système. La spec produit est `docs/KUDO-PLAN.md` ;
ce fichier est le détail du front.

## Vocabulaire et noms techniques

- Produit : **Kudo**. Un compliment = « un Kudo », plusieurs = « des Kudos ». On parle de **communauté** (jamais d'école, de classe ou de promo
  à l'écran). Public : 18 ans et plus.
- Les noms **techniques** ne changent pas : table et code « flames », préfixe `fl_` (clés `localStorage`, cookies, événements), identifiants
  de code, routes `/flammes` et `/flammes/[id]`, variable `--flame`. Seuls les textes visibles ont été renommés.
- `FlameMark` (composant d'icône, désormais un simple alias de `<KudoMark/>`) et `src/lib/share-card/FlameCard.tsx` gardent leur nom ; le logotype affiché est **KUDO**
  (`<KudoLogo/>`, le K est le symbole). Aucune flamme dessinée ne subsiste.

## Lancer

```bash
npm run dev                                   # contre l'API réelle (src/app/api, Supabase requis)
NEXT_PUBLIC_API_MOCKS=1 npm run dev           # tout le front sans back : routeur simulé dans le navigateur
npm run lint && npx tsc --noEmit
```

Variables lues par le front : `NEXT_PUBLIC_API_MOCKS` (`1` = mode simulé), `NEXT_PUBLIC_SITE_URL` (liens partagés, rendu serveur),
`NEXT_PUBLIC_VAPID_PUBLIC_KEY` (abonnement push), `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (clé **publique** Cloudflare Turnstile : absente =
aucun widget, aucun jeton). Aucun secret côté front, jamais de clé `service_role`, le front ne lit pas la base : tout passe par `/api/*`.

## Mode simulé (`NEXT_PUBLIC_API_MOCKS=1`)

- `src/lib/api/client.ts` : `api()` importe dynamiquement `./mock/router` quand le mode est actif. L'état vit dans `localStorage`
  (`fl_mock_db_v2`, `Db.v: 2`) : il survit aux rechargements. `window.__flMock.reset()` (ou « Réinitialiser la démo » dans Réglages)
  remet tout à zéro. Le simulé est aligné sur le **contrat v2** et validé par `tests/contract/mock-vs-schemas.test.ts` (schémas Zod du back).
- Codes de démo : `fhb-droit-l3` (communauté qui se remplit puis s'ouvre), `esatic-rt-l3` (déjà ouverte), alias `demo` et `k9x2`.
- Paramètres de débogage (mode simulé seulement, mémorisés pour l'onglet) :
  - `?fl_role=player|ambassador|admin` : rôle simulé ;
  - `?fl_state=quarantined|removed|active` : état d'appartenance (vérification de 24 h, accès retiré) ;
  - `?fl_platform=ios|ios-installed|android|tiktok|instagram|desktop` : fenêtres d'installation et navigateur intégré.
- Partage : un clic sur « Partager » enregistre une **intention** (`share_intent`) ; rien ne se débloque, aucun ami simulé n'arrive.
- Cartes de partage : `/mock/share/flame/{id}?q=…&label=…&link=…&theme=dark|light&accent=corail|bleu|rose` et `/mock/share/promo-counter?…` (404 hors simulé).
  Sans `theme`, la carte est de jour ; sans `accent`, elle est corail (le serveur ne passe pas de couleur).
- Admin : bouton « Entrer en mode démo » sur `/admin` (`POST /api/__mock/admin-session`). Le simulé couvre signalements (3 décisions),
  journal, indicateurs de croissance et de rétention, questions, communautés et réglages. Avec `?fl_role=ambassador` : vue « Ma communauté ».
- Le routeur simulé est un chunk chargé à la demande : jamais téléchargé en mode réel.

## Arbre des routes

| Route | Écran |
| --- | --- |
| `/` | Accueil sans lien (explique comment arriver par le lien d'une communauté ; reprend la session si elle existe ; affiche l'échec du retour Google) |
| `/j/[code]` | Accueil d'une communauté : compteur pour l'ouvrir, bouton Rejoindre. `opengraph-image.tsx` : aperçu de lien 1200×630 |
| `/j/[code]/profil` | Inscription : **prénom + case obligatoire « J'ai 18 ans ou plus »** (ni genre, ni surnom de classe, ni photo). Widget Turnstile si la clé est définie, puis `signInAnonymously({ captchaToken })`. Aucun mot de passe |
| `/sondage` | Sondage : verrouillé (compteur + invitation), question en cours, **pause** (compte à rebours d'affichage de 60 minutes, la vérité reste côté serveur), aucun candidat, **vérification de 24 h**, **accès retiré** |
| `/flammes` | Mes Kudos (non lus d'abord), carte « Sécuriser mon compte » |
| `/flammes/[id]` | Carte de partage du Kudo (aperçu 1080×1920, partage natif, enregistrement) |
| `/reglages` | Profil, **Sécuriser mon compte** (Google), notifications « Nouveau Kudo », installation, apparence, invitation, suppression du compte, liens légaux |
| `/auth/callback` | **Route Handler serveur (BACK)**, pas une page : redirige en 303 vers `?next=`, avec `?auth_error=<code>` si échec. Le front lit ce paramètre (voir plus bas) |
| `/conditions`, `/confidentialite`, `/suppression-donnees` | Pages légales : bandeau « à valider juridiquement » conservé, **aucune affirmation de conformité ARTCI** |
| `/admin` | Tableau de bord : croissance (taux d'activation, activés, actifs, intentions de partage, lien personnel / lien communauté), rétention D7 stricte et D7 à D13, entonnoir v2, tailles d'échantillon |
| `/admin/questions`, `/admin/promos`, `/admin/signalements`, `/admin/journal`, `/admin/reglages` | Gestion. **Signalements et Journal : administrateur seulement** ; l'ambassadeur n'a que « Ma communauté » (niveau d'ouverture) et est redirigé sinon |
| `/mock/share/*` | Aperçu des cartes en mode simulé |
| `not-found.tsx`, `error.tsx` | 404 et erreur |

Supprimés par rapport à la v1 : `/classement` (classement), `/admin/photos`, tout indice (hint), toute photo de profil, tout crédit ou
déblocage par invitation, tout affichage public des votes reçus. Un ancien lien vers l'une de ces routes donne la 404.

Le groupe `(app)` partage `AppShell` (profil chargé, barre de **3 onglets** : Sondage, Mes Kudos, Réglages ; bandeaux ; fenêtres).

## Écrans et règles de produit

- **Inscription** : `ProfileForm`. Erreurs en direct, case 18+ obligatoire (`adult_required`). `Turnstile.tsx` n'est monté que si la clé
  publique est définie ; le jeton est à usage unique (réinitialisé après un échec). `ensureAnonymousSession` réutilise une session existante :
  jamais de second compte.
- **Sécuriser mon compte** (`SecureAccountCard`, dans Réglages et après le premier Kudo) : `linkIdentity` Google sur le **même** compte anonyme.
  Message : « tes Kudos et tes votes sont conservés ». Dans un navigateur intégré (TikTok, Instagram), Google est refusé : le bouton devient
  « Ouvrir dans Chrome / Safari ».
- **Retour de Google** (`src/lib/ui/auth-return.ts`, `AuthReturn.tsx`) :
  - échec : `?auth_error=` est lu une fois, l'adresse est nettoyée, un message clair s'affiche (Réglages, toutes les routes de l'app, accueil,
    connexion admin). Codes : `identity_already_exists` (ce Google est déjà rattaché à un autre profil, rien n'est fusionné), `access_denied`
    (annulé), `session_mismatch`, `exchange_failed`, `missing_code`, `oauth_error` (message générique). Un code inconnu donne aussi le message
    générique : le texte de l'adresse n'est jamais affiché ;
  - réussite : aucun marqueur dans l'adresse. Avant de partir chez Google, un drapeau « rattachement en cours » est noté ; au retour, le toast
    « Compte sécurisé » et l'événement `account_secured` ne partent que si `Me.isAnonymous` est devenu faux. On n'annonce jamais un succès à tort.
- **Vérification de 24 h** (`Me.membershipStatus = "quarantined"`) : message neutre « Ton profil est en vérification pendant 24 h », Kudos lisibles,
  aucun détail du signalement. **Retrait** (`"removed"`) : « Tu n'as plus accès aux sondages », Réglages et Kudos accessibles. Le front n'appelle plus
  `/api/session` quand le membre n'est pas actif (le serveur répond `forbidden`).
- **Notifications** : aucune demande tant que la première session n'est pas terminée. La fenêtre « Être prévenu(e) d'un nouveau Kudo ? » explique :
  facultatif, **2 par jour au maximum**, **silence de 22 h à 7 h (heure d'Abidjan)**, désactivable dans Réglages, toujours le même message. « Pas maintenant »
  repousse au lendemain. `sw.js` affiche un texte **générique** (titre « Kudo », « Tu as un nouveau Kudo. »), sans contenu privé ; l'URL est limitée à
  `/flammes`, `/sondage`, `/reglages`.
- **Partage** : l'invitation ne promet aucun déblocage. Un clic envoie `share_intent` (**une intention, jamais une preuve de diffusion** ; l'endpoint
  `shared` est encore appelé après un partage natif mais n'est pas traité comme preuve).
- **Admin signalements** : réservés à l'administrateur ; décisions `dismiss`, `restore_member`, `remove_member` (confirmation avant retrait). **Journal** :
  `GET /api/admin/audit?limit&before` (curseur sur `id`, bouton « Voir les entrées plus anciennes »), lecture seule, libellés français par code d'action (un code inconnu s'affiche tel quel). Questions gérées par l'admin (plus de public cible).

## Composants clés

- `src/components/ui/` : **Brand** (`KudoMark`, `KudoLogo` : symbole et logotype animés, voir `docs/BRANDING.md`), Button (`primary` chocolat « avancer », `vote` couleur d'action,
  `secondary` ligne, `ghost`, `danger`), Form (Field, Switch, Segmented, Checkbox, ChoiceCards), Sheet, Toast, TabBar, ScoreBar, Display (`Pill` : badges
  Nouveau, Anonyme, Vote enregistré ; `Avatar` : initiales seulement), Icon (`flame` = le symbole, `FlameMark`, `GoogleG`).
- `src/components/app/` : `AppProvider` (`useApp`), `AppShell` (+ `MemberStatusBanner`), `PollScreen` + `PollStates`, `FlamesScreen`, `ShareCardScreen`,
  `SettingsScreen`, `ProfileForm`, `Turnstile`, `SecureAccountCard`, `AuthReturn` (`AuthErrorNotice`, `SecureReturn`), `PromptProvider` + `PromptSheets`,
  `NotifBanner`, `PwaBootstrap`, `useInviteShare`, `HomeLanding`, `InviteHero`.
- `src/components/admin/` : `AdminShell` (connexion Google ou démo, `useAdmin`, garde ambassadeur), Dashboard, QuestionsAdmin, PromosAdmin, ReportsAdmin,
  JournalAdmin, SettingsAdmin.
- `src/components/legal/` : `LegalPage`, `DeleteAccountPanel`.
- `src/lib/api/` : `client.ts` (fetch typé, `ApiError`, mode simulé), `endpoints.ts` (joueur ; `ClientEvent = ClientFunnelEvent`), `admin.ts` (tout l'admin,
  non réexporté par `index.ts`), `auth.ts` (Supabase : session anonyme + Turnstile, `linkGoogle`, `signInWithGoogle`, `signOut`), `errors.ts`, `server.ts`, `mock/`.
- `src/lib/ui/` : thème (`theme-boot.ts` : clés `fl_theme` / `fl_accent`, script anti-flash ; `theme.tsx` : `useTheme()` → `mode`, `resolved`, `setMode`, `accent`, `setAccent`),
  `motion.ts` (`prefersReducedMotion`), `platform.ts`, `pwa.ts`, `share.ts`, `track.ts`, `member.ts` (`memberStatus`), `auth-return.ts`, `format.ts`, `nav.ts`, `storage.ts`, `hooks.ts`.
- `src/lib/share-card/` : `FlameCard`, `PromoCounterCard`, `Parts` (`KudoSymbol`, `Wordmark`, `AccentText`…), `tokens.ts` (palettes jour / nuit × corail / bleu / rose),
  `fonts.ts` (Gelasio 400, 400 italique, 500, 700 en `.woff` dans `fonts/`). Satori : flex seulement, styles en ligne. Modèle graphique **sans photo** ; signées KUDO ;
  la carte d'un Kudo n'affiche **aucun décompte** (`flameCount` est ignoré) ni le nom du votant. Zones de sécurité : 230 px en haut, 320 px en bas. `FlameCardProps` (contrat) est
  inchangé ; `accent` est un paramètre facultatif **local** (non contractuel).
- `public/` : `manifest.webmanifest` (nom Kudo, `start_url` `/sondage?source=pwa`), `sw.js` (version `v4` : hors ligne, push générique, jamais `/api`), `offline.html` (autonome : Georgia, symbole en ligne, jour + corail), `icons/` (générées par `docs/brand/make-icons.cjs`).

## Design

- Jetons dans `src/app/globals.css` : `:root` = **jour + corail** ; `:root[data-theme="bleu"|"rose"]` = autre couleur ; `:root[data-mode="nuit"]` = nuit (chocolat 950). Tailwind y accède par
  `@theme inline` (`bg-bg`, `text-fg`, `bg-acc`, `text-acc-text`, `bg-dot`, `bg-tint`…). Voir `docs/BRANDING.md` pour les valeurs, les rayons (8 / 14 / 20 / 28), les courbes et les durées (180 / 320 / 600 ms).
- Deux réglages **locaux** (jamais envoyés au serveur), dans Réglages : **mode** Jour / Nuit / Auto (`fl_theme`) et **couleur** Corail / Bleu / Rose (`fl_accent`, 3 pastilles de 44 px). Un script inline pose
  `data-mode` et `data-theme` avant le premier rendu (pas de flash). Sans réglage : jour + corail, même si le téléphone est en sombre. La couleur n'est pas liée à un genre (non collecté).
- Typographie : Georgia partout (`Georgia, "Gelasio", "Times New Roman", serif`), Gelasio via `@fontsource/gelasio` (latin 400, 400 italique, 500, 700). Échelle : display 44/48, question 28/32,
  titre de carte 22/26 italique, corps 17/26, légende 13/18 en capitales (+0,14 em). `<em>` = le mot qui compte, italique, couleur d'accent.
- Mouvements (jamais en boucle ; `prefers-reduced-motion` les neutralise tous) : ouverture du logo (≤ 700 ms), choix d'un nom (remplissage + coche, 320 ms), vote confirmé (point + 3 ondes,
  `navigator.vibrate(12)` si disponible), question suivante (sort à gauche, entre à droite, 350 ms), révélation d'un Kudo (retournement 1000 ms + reflet 1400 ms), notification dans l'appli
  (entre par le bas avec rebond), interrupteur (320 ms). Détail et classes CSS : `docs/BRANDING.md`, section Mouvements.
- Accessibilité : contraste texte >= 4,5:1 et contours >= 3:1 dans les deux modes (valeurs mesurées dans `docs/BRANDING.md`) ; cibles tactiles >= 44 px (les boutons `sm` et les interrupteurs
  étendent leur zone de toucher par pseudo-élément) ; anneau de focus global `:focus-visible` (3 px, `--focus`) ; sur les champs, `outline-none` seul n'affiche aucun
  anneau avec Tailwind 4 : il faut `focus-visible:outline-solid` en plus ; messages d'erreur en `role="alert"`, états en `role="status"`.
- Toasts : ancrés à 144 px du bas (+ zone de sécurité).
- Icônes d'application : `node docs/brand/make-icons.cjs` (Playwright, Chromium préinstallé) régénère `public/icons/*` et `src/app/favicon.ico` depuis le symbole (fond chocolat 950, point corail).

## Décisions et hypothèses

- Les écrans lisent `Me` pour tout. `GET /api/me` répond `404` tant que la personne n'a pas rejoint (envoi vers l'inscription).
- Le front ne reçoit ni genre, ni indice, ni classement, ni crédit, ni photo (`photoUrl` toujours `null`, routes photo en `410 photos_disabled`) : rien de
  cela n'est affiché ni appelé. `ReportKind` garde `inappropriate_photo` (« Ancien motif : photo » dans l'admin) tant que le contrat le contient.
- Les événements envoyés par le navigateur sont limités à la liste blanche du contrat (`install_*`, `notif_*`, `share_intent`, `share_clicked`,
  `share_completed`, `account_secured`) ; inscription, premier vote, sessions et parrainages sont comptés par le serveur.
- Admin : la rétention est celle du serveur (`Kpis.retention` : D7 strict, D7 à D13), jamais recalculée côté front ; les tailles d'échantillon sont affichées.
- Aperçu de lien : `GET /api/promos/by-invite/{code}?preview=1` côté serveur pour ne pas compter une visite.
- **Photo : reportée après le pilote.** La carte de partage est un modèle graphique (symbole, question, communauté, logotype, lien) ; la zone « Ajoute ta photo » du fichier de marque
  n'existe pas. Si elle est reprise, la photo restera locale et facultative.
- **Pas de classement dans la marque** : le carrousel « En tête », « Ça monte », « ma cote +12 votes » et les « tops de la semaine » du fichier de marque ne sont pas implémentés (voir `docs/BRANDING.md`,
  Arbitrages). Aucun nombre de votes sur une carte ni en public.
- **Paquets de polices** : `@fontsource/inter` et `@fontsource/source-serif-4` ne sont **plus importés nulle part** (`package.json` les liste encore : à retirer par l'orchestrateur, le front n'a désinstallé
  aucun paquet). `@fontsource/gelasio` (5.3.1) est la seule police chargée. Les anciens `.woff` d'Inter et de Source Serif ont été supprimés de `src/lib/share-card/fonts/`.
- Pages légales : brouillons, adresses e-mail et mentions à remplacer ; bandeau « à valider juridiquement » visible ; **aucune conformité ARTCI revendiquée**.

## Vérification (état réel du lot « marque »)

Voir aussi la section « FRONT — marque » de `docs/KUDO-HANDOFF.md` (commandes lancées et résultats réels).

- `npx tsc --noEmit`, `npx eslint src tests/contract docs/brand/make-icons.cjs tests/e2e/screens.cjs`, `npx vitest run --config tests/contract/vitest.config.ts` : voir le HANDOFF pour les
  sorties de la dernière exécution.
- Captures Playwright en mode simulé (`BASE=http://localhost:PORT node tests/e2e/screens.cjs`) : `tests/e2e/screenshots/` (390 px, jour + corail : `01-accueil`, `02-inscription`, `03-seance`,
  `04-pause`, `05-kudos`, `06-carte-partage` et `06b-carte-image` (1080×1920), puis `07-nuit-seance` et `08-theme-bleu-seance` en preuve de thème). Le script vérifie aussi : aucun texte « Flamme »,
  aucun décompte de Kudos reçus, aucun défilement horizontal.
- Contrôles manuels Playwright (390, 768 et 1280 px ; jour et nuit ; thème bleu) : aucun défilement horizontal, aucune cible tactile < 44 px (hors liens dans un paragraphe), anneau de focus visible au clavier,
  `prefers-reduced-motion` coupe les animations du logo, jour par défaut avec un téléphone en mode sombre, « Auto » suit le téléphone.
- Cartes de partage : `/mock/share/flame/…` et `/mock/share/promo-counter` rendues en jour, nuit, bleu et rose ; aperçu d'invitation 1200×630 vérifié.
- `npm run build` : **non lancé** (réservé à l'orchestrateur).

## Non vérifié

Authentification Supabase réelle (`signInAnonymously`, `linkIdentity`, callback serveur), widget Cloudflare Turnstile réel (le simulé n'en monte aucun ;
la CSP de `challenges.cloudflare.com` est côté BACK), push réel (abonnement, heures calmes, FCM / APNs), partage natif sur appareil, comportement iOS réel
(simulé via `?fl_platform=`), intégration avec l'API réelle (le front n'a été exercé qu'en mode simulé), affichage sur de vrais appareils Android d'entrée
de gamme, `npm run build` (non lancé dans ce lot).
