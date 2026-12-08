# Flamme : front-end

Périmètre : tout ce que l'utilisateur voit. Le lien avec le back est `docs/CONTRACT.md` + `src/lib/contracts/types.ts`.
Next 16.5.1 (App Router, `cacheComponents` et `partialPrefetching` activés), React 19, Tailwind 4, TypeScript.
Interface en français, tutoiement, ton chaleureux avec un peu de nouchi dosé.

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
  `/mock/share/promo-counter?…` (404 hors mode simulé).
- Admin : `POST /api/__mock/admin-session` (bouton « Entrer en mode démo » sur `/admin`).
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
| `/reglages` | Profil, photo (recadrage), notifications, installation, thème, invitation, suppression du compte, liens légaux |
| `/auth/callback` | Retour Google (liaison de compte), redirection sûre vers `next` |
| `/conditions`, `/confidentialite`, `/suppression-donnees` | Pages légales (à valider par un juriste, bandeau visible) |
| `/admin` | Tableau de bord (6 indicateurs, 7/28/90 jours, entonnoir, tailles d'échantillon) |
| `/admin/questions`, `/admin/promos`, `/admin/signalements`, `/admin/reglages` | Gestion ; l'ambassadeur n'a accès qu'aux signalements de sa promo |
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
  QuestionsAdmin (import par lot `texte | thème | audience`), PromosAdmin, ReportsAdmin, SettingsAdmin.
- `src/lib/api/` : `client.ts` (fetch typé, `ApiError`, mode simulé), `endpoints.ts`, `auth.ts`, `errors.ts`
  (`friendlyError` : messages en français), `server.ts` (`fetchPromoPreview` en `'use cache'`), `mock/`.
- `src/lib/ui/` : thème (`theme.tsx`), `platform.ts` (détection iOS / Android / navigateur intégré), `pwa.ts`, `share.ts`,
  `image.ts` (recadrage et compression de la photo), `track.ts`, `nav.ts` (`hardNavigate`), `storage.ts`.
- `src/lib/share-card/` : `FlameCard`, `PromoCounterCard` (satori : flex seulement, styles en ligne), polices `.woff` locales
  lues avec des chemins littéraux (nécessaire au traçage des fichiers sur Vercel). Zones de sécurité : 230 px en haut, 320 px
  en bas. Le back les importe via `@/lib/share-card`.
- `public/` : `manifest.webmanifest` (`start_url` `/sondage?source=pwa`), `sw.js` (hors ligne, push, jamais `/api`), `offline.html`, `icons/`.

## Design

- Jetons de couleur dans `src/app/globals.css` (sombre par défaut, clair, repli `prefers-color-scheme`), reliés à Tailwind par
  `@theme inline`. Le thème suit le système, avec bascule Auto / Clair / Sombre (Réglages). Un script inline pose `data-theme`
  avant le premier rendu : pas de flash.
- Animations en CSS pur, désactivées avec `prefers-reduced-motion`. Polices Inter et Source Serif 4 en auto-hébergement.
- Jetons ajoutés pour l'accessibilité : `--border-strong` (contours des interrupteurs et cases, 3:1) et `--accent-edge`
  (liseré foncé autour du jaune en thème clair, classe `.fl-accent-edge`).

## Décisions et hypothèses

- Les écrans lisent `Me` pour tout : `GET /api/me` répond `404` tant que la personne n'a pas rejoint (le front envoie vers
  l'inscription) ; un admin sans profil joueur reçoit un `Me` synthétique (`isAdmin: true`), ce que `/admin` suppose.
- `Flame.seen?` est facultatif : sans lui, les `unreadCount` flammes les plus récentes sont traitées comme non lues.
- L'ambassadeur n'a que « Signalements » dans l'admin ; il est redirigé s'il ouvre une autre page.
- Photos : chemins relatifs `/api/photos/{userId}?v=` (bucket privé), affichés dans des `<img>` classiques avec cookies.
- Aperçu de lien : `GET /api/promos/by-invite/{code}?preview=1` côté serveur pour ne pas compter un clic (voir CONTRACT).
- Les pages légales sont des brouillons : adresses e-mail et mentions à remplacer (bandeau « à valider par un juriste »).
- Cible tactile : 44 px partout, sauf les filtres en pilules du classement et le sélecteur 7/28/90 jours de l'admin (40 px).
  Les interrupteurs et boutons `sm` ont une zone de toucher élargie par pseudo-élément (non mesurée par l'audit, qui lit la boîte).

## Ajouts au contrat (voir le changelog de CONTRACT.md)

`AdminPromoCreate`, `AdminMember`, `AdminForbiddenName`, `Flame.seen?`, `?preview=1` sur `promos/by-invite`, `?theme=` sur les
endpoints de partage. Le front utilise aussi les ajouts du back : `ReportResolveAction` (dont `remove_photo`),
`AdminMember.status`, `Me.membershipStatus`, `Kpis.sampleSizes`.

## Vérification

- `npx tsc --noEmit` et `npm run lint` : propres.
- Parcours complet en mode simulé (Playwright, 360×800, sombre et clair) : lien, profil, promo verrouillée, ouverture, 12 questions
  (passer, mélanger, options), notifications, pause, invitation, flammes, carte de partage, classement, réglages, recadrage,
  suppression, fenêtres d'installation (Android avec `beforeinstallprompt` simulé, iPhone, TikTok), légal, admin. Aucune erreur JS,
  aucun défilement horizontal.
- Captures : `docs/screenshots/dark/`, `docs/screenshots/light/` (admin aussi en 1280 px, suffixe `-bureau`, sombre), cartes de
  partage dans `docs/screenshots/cartes/`.
- Contraste : toutes les paires de texte >= 4,5:1 dans les deux thèmes. Exceptions hors texte en thème clair : la flamme sur le
  fond (2,75:1) et le jaune plein (1,33:1), toujours accompagnés d'un chiffre ou d'un texte, et du liseré `.fl-accent-edge`.
- Budget JS : environ 205 à 210 Ko gzip de JS initial par écran du joueur (React DOM 70 Ko, runtime Next environ 85 Ko, code de
  l'app environ 50 Ko). L'objectif de 100 Ko n'est **pas** atteint ; l'essentiel est le runtime du framework.

## Non vérifié

Authentification Supabase et liaison Google réelles, push réel, partage natif sur appareil, comportement iOS réel (simulé via
`?fl_platform=`), intégration avec l'API réelle (le front n'a été exercé qu'en mode simulé).

## Point de blocage connu côté back

`npm run build` sur le dossier complet échoue à cause de `src/lib/server/push.ts` (`import webpush from "web-push"` : pas
d'export par défaut avec Turbopack). Avec `import * as webpush from "web-push"` (patch local, fichier du back non modifié), toutes
les routes compilent, y compris l'API et le proxy.
