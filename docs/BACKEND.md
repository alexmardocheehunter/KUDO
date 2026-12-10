# KUDO — notes du back-end (v2)

Zone du back : `src/app/api/**`, `src/app/auth/**`, `src/lib/server/**`, `src/lib/contracts/**`, `src/proxy.ts`, `next.config.ts`, `vercel.json`,
`.env.example`, `scripts/**`, `tests/backend/{api-*,unit*,contract-conformance,smoke-script}.test.ts`, `tests/contract/**`, `docs/BACKEND.md`, `docs/CONTRACT.md` (la base `supabase/**` appartient à l'agent DB : contrat `docs/DB-CONTRACT.md`). Le contrat avec le front est `docs/CONTRACT.md` +
`src/lib/contracts/types.ts` ; `src/lib/contracts/schemas.ts` en est le miroir zod (validation des réponses réelles des handlers par `tests/backend/contract-conformance.test.ts`, égalité avec les types vérifiée à la compilation).

## KUDO v2 : ce qui a changé (lire d'abord)

Le produit est désormais **KUDO**. Le contrat passe en **v2** (`docs/CONTRACT.md`, *Changelog* du 2026-12-09 : une ligne par suppression ou ajout). Ce document décrit l'état **réel** ; là où une section plus bas parle encore de « flamme », de classement ou d'indice, **cette section prime**.

| Sujet | v2 |
| --- | --- |
| Retraits | Classement (`/api/leaderboard` supprimé, `fl_leaderboard` supprimée), genre (plus de `gender` dans l'API), indices (`hint`/`hintLocked`), crédits / déblocage par invitation (la pause finit à l'horloge), règle des 48 h des réglages. |
| Photos | **Désactivées par défaut** : `PHOTOS_ENABLED` absent = `410 { "error": "photos_disabled" }` sur `POST/DELETE /api/me/photo`, `GET /api/photos/*`, `GET /api/admin/photos`, `POST /api/admin/photos/*/review` ; `photoUrl` toujours `null` ; cartes de partage sans photo. Le code reste derrière `PHOTOS_ENABLED=true` (testé avec le drapeau activé). Le point bloquant « modération automatique des photos » ci-dessous ne s'applique donc qu'au jour où l'on réactive les photos. |
| Signalements | `POST /api/reports` répond **toujours** `204` (aucun indice). 3 signaleurs distincts **éligibles** (compte Auth ≥ 48 h, lu côté serveur depuis `auth.users`, jamais depuis le client) = **quarantaine de 24 h**, jamais de suppression ; un compte < 48 h est enregistré mais ne compte pas ; plafond 3 nouvelles cibles / 24 h (`429`). Le membre en quarantaine lit son profil et ses Kudos mais reçoit `403` sur la séance. Expiration paresseuse + `fl_housekeeping`. |
| Modération | `GET /api/admin/reports`, `POST /api/admin/reports/{id}/resolve` (`dismiss` / `restore_member` / `remove_member`) et `GET /api/admin/audit` : **admin seulement** (l'ambassadeur reçoit `403`). Toutes les mutations admin passent `p_actor` à la base et sont journalisées (table `admin_audit_log`, append-only). |
| KPI | `GET /api/admin/kpis` : `growth` (KPI principal = parrainages activés / utilisateurs actifs ; ventilation lien personnel / communauté : visites, inscriptions attribuées, activés ; `shareIntents`) et `retention` (J7 strict et J7–J13, jours civils Africa/Abidjan). |
| Acquisition publique | `/decouvrir`, `/rejoindre`, `/creer-promotion`, QR public unique, recherche publique limitée, événements d'acquisition, demandes de création avec e-mail vérifié et traitement admin. |
| Parrainage sans communauté | `discovery_referrals` et `/r/{code}` gardent le contexte d'un parrain sans créer de promo fictive; l'attribution est jointe à la communauté que l'invité choisit. Le lien et le QR des réglages sont identiques. |
| Ouverture et progression | Le seuil existant reste configurable; une ouverture est journalisée une seule fois et entre dans la file push existante (`promo_opened`) avec opt-in, heures calmes et plafond inchangés. |
| Attribution | `GET /api/promos/by-invite/{code}` : la base écrit `referral_visit` (type de lien `personal` / `community`, dédoublonné par visiteur + lien ; pas pour `?preview=1`, robots, ni sans cookie visiteur). `POST /api/join` : `join` + `signup_attributed` (type de lien, parrain). 1re session terminée : `session_completed` puis `referral_qualified` (filleul avec identifiant d'appareil, différent du parrain, un appareil ne qualifie qu'une fois). `POST /api/events` accepte `share_intent` (**intention**, jamais preuve de diffusion ; `share_clicked` est enregistré comme `share_intent`) et refuse les événements réservés au serveur (`422`). |
| Push | Titre **« Kudo »** ; catégories `new_kudo` (« Nouveau Kudo », générique, **opt-in**, **un seul envoi par lot** livré), `welcome`, `session_ready`, `promo_new_members` ; **2 par jour** (jour civil Africa/Abidjan) ; **heures calmes 22 h – 7 h** (Africa/Abidjan) appliquées au plan **et** à la réservation ; aucun push à un membre en quarantaine ; le dispatcher n'envoie qu'un message par joueur et par passage. |
| Google | `GET /auth/callback` est un **Route Handler serveur** (`src/app/auth/callback/route.ts`, logique testable dans `src/lib/server/auth-callback.ts`) : échange du code PKCE, vérifie que le compte reste le MÊME (`linkIdentity` ajoute une identité au compte anonyme : mêmes votes, mêmes Kudos), restaure la session précédente et renvoie `?auth_error=session_mismatch` sinon, `identity_already_exists` si ce Google est déjà lié à un autre profil. Jamais un second profil. |
| Démo | Le code `demo2026` (promo de seed publique) répond `404` quand `VERCEL_ENV=production` (`GET by-invite` et `POST join`) ; il reste utilisable en local, en test et en prévisualisation. |
| En-têtes de sécurité | `next.config.ts` : CSP (statique ; `script-src 'unsafe-inline'` nécessaire car un CSP à nonce rendrait toutes les pages dynamiques et casserait le rendu statique / `cacheComponents` ; origine Supabase déduite de `NEXT_PUBLIC_SUPABASE_URL`, Turnstile et Google autorisés), HSTS 2 ans, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` fermée. Test : `tests/backend/unit-security-headers.test.ts`. |

### Variables d'environnement v2 (voir `.env.example`, aucune valeur secrète dans le dépôt)

Inchangées : voir le tableau plus bas. Nouvelles ou précisées : `PHOTOS_ENABLED` (absent = photos désactivées ; `true` pour les réactiver), `VERCEL_ENV` (posée par Vercel : `production` active la garde démo), `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (clé **publique** Cloudflare Turnstile pour la création du compte anonyme ; le secret Turnstile se renseigne dans Supabase, jamais ici).

### Étapes MANUELLES à faire par Alex (rien n'a été créé à distance)

1. **Supabase > Authentication** : activer *Anonymous sign-ins* ; activer *Manual linking* (obligatoire pour `linkIdentity`) ; **Attack Protection > CAPTCHA** : activer Cloudflare Turnstile avec le **secret** Turnstile (la clé de site va dans `NEXT_PUBLIC_TURNSTILE_SITE_KEY` côté Vercel) : c'est la protection de fond contre la création en masse de comptes anonymes ; fournisseur Google (client ID / secret) ; *URL Configuration* : `Site URL` = domaine de production, URL de redirection `https://<domaine>/auth/callback` (et celle des prévisualisations si utilisées).
2. **Supabase > migrations** : appliquer **tous** les fichiers de `supabase/migrations/` dans l'ordre (les `20261210…` ajoutent quarantaine, journal, attribution, KPI, push `new_kudo`) ; **ne pas** exécuter `supabase/seed/dev.sql` en production (contient `demo2026`).
3. **Vercel > Environment Variables** (Production **et** Preview) : `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (serveur seulement), `ADMIN_EMAILS`, `CRON_SECRET`, `RATE_LIMIT_SALT`, clés VAPID, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` ; laisser `PHOTOS_ENABLED` **absent**.
4. **Cron** : exécuter `supabase/cron/dispatch.sql` (toutes les 15 min) : sans lui, les notifications ne partent qu'une fois par jour.
5. **Après déploiement** : `SMOKE_BASE_URL=https://<domaine> SMOKE_INVITE_CODE=<code d'une promo de test ouverte> npm run smoke` (vérifie aussi les en-têtes de sécurité, `/api/leaderboard` = 404 et les photos en 410).

### Checklist MANUELLE (à faire sur de vrais appareils : non automatisable ici)

* **iPhone réel, PWA installée** (Safari > Partager > Sur l'écran d'accueil) : ouvrir un lien d'invitation, s'inscrire, voter ; activer les notifications depuis l'app installée (iOS n'autorise le push que pour une PWA installée) ; recevoir « Nouveau Kudo » (pas avant la livraison du lot, pas entre 22 h et 7 h, pas plus de 2 par jour) ; « Sécuriser mon compte » avec Google : on revient dans l'app avec les **mêmes** votes et Kudos (si on atterrit dans Safari au lieu de l'app installée, noter le comportement : le cookie de session de la PWA et celui de Safari sont séparés).
* **Android, Chrome** : mêmes parcours (installation depuis la bannière, notification, retour de Google) ; vérifier qu'un Google déjà lié à un autre profil affiche l'erreur explicite (`?auth_error=identity_already_exists`) sans fusionner.
* Vérifier en production : `curl -sI https://<domaine>/ | grep -i -E 'content-security|strict-transport|x-frame|nosniff|referrer|permissions'`, et que `https://<domaine>/j/demo2026` est un 404.
* **Ce que les tests automatiques ne prouvent pas** : le vrai Supabase Auth (`linkIdentity`, `exchangeCodeForSession`, captcha), le vrai Web Push (FCM / APNs), le rendu réel des en-têtes sur Vercel, le comportement des PWA iOS.

### Limites connues

* Le cookie visiteur `fl_vid` identifie un navigateur, pas une personne : vider les cookies donne un nouvel identifiant (un parrain peut alors faire qualifier plusieurs faux comptes). Protections de fond : captcha Turnstile à la création du compte anonyme, règle « 1re session terminée » avant toute qualification, plafonds de débit. À surveiller dans `growth.activationRate`.
* `Kpis.funnel.session_completed` vaut 0 tant que `fl_admin_kpis` ne le ventile pas (les 4 autres événements v2 sont déduits de `growth`).

## À lire en premier : ce qui bloque le lancement public

1. **(Photos désactivées en v2 : ne bloque plus tant que `PHOTOS_ENABLED` est absent.) BLOQUANT avant de RÉACTIVER les photos : modération automatique.** Aucun contrôle automatique de contenu n'est branché
   (`NoopModerator`, `src/lib/server/moderation.ts`) : toute photo valide techniquement (JPEG/PNG/WebP, carrée, 64 à 1024 px, ≤ 300 Ko) est acceptée avec le statut
   `unchecked`. **Le choix du fournisseur de détection (nudité, violence, visages d'enfants...) appartient à Alex** : aucun service tiers d'analyse
   d'image n'est branché ni recommandé ici. Pour le brancher : implémenter l'interface `ImageModerator` et remplacer `new NoopModerator()` dans
   `createDefaultDeps` (`src/lib/server/deps.ts`) ; verdicts `approved`, `rejected` (refusée avant stockage), `unchecked`. Routes, base et tests sont prêts.
   **En attendant, revue manuelle** : l'admin (toutes les promos) et l'ambassadeur (sa promo) voient les photos non vérifiées dans
   `GET /api/admin/photos?status=unchecked` et les approuvent ou les refusent (`POST /api/admin/photos/{userId}/review`, un refus supprime la photo),
   en plus des signalements des camarades (`remove_photo`). C'est tenable pour quelques promos de confiance, **pas pour une ouverture publique** :
   sinon désactiver l'envoi de photo côté front.
2. **Déclaration ARTCI et hébergement** (Côte d'Ivoire) : données personnelles (prénom, genre déclaré, photo, votes anonymes, abonnements push)
   de personnes dont des étudiants de 18 ans et plus. À **faire valider par un juriste** : déclaration/autorisation auprès de l'ARTCI, lieu d'hébergement
   (région du projet Supabase, région Vercel), mentions légales, politique de confidentialité (`/confidentialite`), durée de conservation, transferts hors du pays.
   Ce dépôt ne contient aucun avis juridique. **Région recommandée** : Supabase **Paris (eu-west-3)** et fonctions Vercel `cdg1` (Paris, déjà réglé dans
   `vercel.json`) : la même ville pour que chaque appel de base reste très court. La région d'un projet Supabase se choisit **à la création** et ne se
   change plus ensuite : à décider (avec le juriste) avant de créer le projet.
3. **Questions** : les 100 questions candidates sont insérées **inactives**. Rien n'est servi tant qu'Alex n'en a pas activé au moins 12 (`docs/QUESTIONS-A-VALIDER.md`).

## Architecture en un coup d'œil

```
Navigateur ──cookies de session Supabase (anonyme, puis Google lié)──▶ Route Handlers  src/app/api/**
                                                                          │  route() : même origine, erreurs → ApiErrorBody, dépendances
                                                                          ▼
                                       src/lib/server/*  (auth, validation zod, limites de débit, mappers, photos, push)
                                                                          │  Db.rpc("fl_*", args)  — clé service, jamais dans le navigateur
                                                                          ▼
                                       Postgres : fonctions SQL fl_* (SECURITY DEFINER, appelables par service_role seulement)
```

* **Toute la logique métier est en SQL** (fonctions `public.fl_*`, renvoyant du `jsonb`, avec un paramètre `p_now` pour tester le temps) : tirage, séances, flammes,
  classement, signalements, KPI. Les Route Handlers valident l'entrée (zod), authentifient, limitent le débit et traduisent.
* Une erreur métier est levée en SQL (`raise exception '<code du contrat>' using errcode = 'P0001'`) et traduite en `ApiError` (`translateDbError`) : statut HTTP et corps `ApiErrorBody` conformes à `CONTRACT.md`.
  Toute autre erreur de base devient `500 internal` sans détail pour le client (le détail est journalisé).
* **Le front ne lit jamais la base.** La RLS est activée sur toutes les tables en défense en profondeur (voir plus bas).
* Dépendances injectables (`Deps` : `db`, `auth`, `storage`, `push`, `moderator`, `config`) : les tests remplacent Supabase par PGlite et des faux.
* `src/proxy.ts` (Next 16 : ex-middleware) rafraîchit la session Supabase (`getClaims()`) seulement si un cookie `sb-` existe ; il n'intercepte pas les fichiers statiques.

## Schéma (migrations `supabase/migrations/`, 14 fichiers, à appliquer dans l'ordre)

| Fichier | Contenu |
| --- | --- |
| `20261208090000_schema` | Tables, contraintes, index. `settings` (une ligne), `questions`, `promos`, `profiles`, `invites`, `memberships`, `invite_unlocks`, `relations`, `blocks`, `poll_sessions`, `session_items`, `votes`, `flames`, `draw_counts`, `reports`, `events`, `activity_days`, `push_subscriptions`, `push_log`, `rate_limits`, `forbidden_names`, `staff` |
| `20261208090100_rls` | RLS partout, refus par défaut ; `anon` n'a aucun accès ; `authenticated` lit son profil, sa promo (colonnes non sensibles), ses flammes livrées **sans** `vote_id`, ses séances ; aucune écriture |
| `20261210135740_kudo_acquisition_growth` | Entrée publique, demandes de création (table fermée), liens personnels sans promo, progression d'acquisition, ouverture et notification de communauté; événements et KPI admin étendus. |
| `20261208090200_fn_core` | Utilitaires : erreurs, semaine (lundi 00:00 UTC), codes courts, périmètre de promo, ouverture, limites de débit, événements, `fl_touch` (activité + `return_d7`) |
| `20261208090300_fn_players` | Aperçu de promo, inscription, `Me`, modification, lien personnel, photo |
| `20261208090400_fn_polls` | Tirage de 4 prénoms, séances de 12, pause, déblocage par invitation, réponses |
| `20261208090500_fn_flames` | Flammes (livraison par lots, indice), classement hebdomadaire, données des cartes |
| `20261208090600_fn_moderation` | Signalements, retrait automatique à 3, blocages, résolution |
| `20261208090700_fn_admin` | Questions, promos, ambassadeur, liens, réglages, mots interdits, KPI |
| `20261208090800_fn_push` | Abonnements, plan d'envoi, réservation atomique (plafond 2/jour), entretien |
| `20261208090900_storage` | Bucket privé `avatars` (300 Ko, jpeg/png/webp) + politique restrictive |
| `20261208090950_seed_forbidden_names` | Mots interdits de départ pour les prénoms |
| `20261208099900_hardening` | `fl_*` appelables par `service_role` uniquement. **À relancer après toute migration qui ajoute une fonction `fl_*`** (les deux suivantes le font en fin de fichier). |
| `20261209090000_admin_photos_quiet_hours` | File de revue des photos (`fl_admin_photos`, `fl_admin_photo_review`), heures calmes et `pushFlameEnabled` dans les réglages |
| `20261209100000_promo_scope_ambassador` | `fl_promo_set_scope` : l'ambassadeur élargit / resserre le périmètre de SA promo |

Suppression de compte : `fl_delete_account` + cascade sur toutes les tables du joueur. Les **votes** gardent `voter_id = NULL` (le compliment reste chez son destinataire, sans aucun lien vers la personne partie) ; photos supprimées du stockage d'abord ; compte d'authentification supprimé ensuite ; cookie `fl_vid` effacé.

## Règles métier et où elles vivent

| Règle (SPEC) | Implémentation |
| --- | --- |
| Tirage de 4 prénoms | `fl_draw` : exclut soi-même, retirés, bloqués (dans les deux sens), « je ne connais pas », masqués ; respecte l'audience de la question (`all`/`boys`/`girls`) |
| Équité | Places réservées aux membres sous `min_draws_per_week` (8) d'après `draw_counts` ; poids ×4 « je connais », ×3 lien personnel du votant (ou de celui qui l'a invité), ×0,05 prénoms déjà proposés dans la séance |
| Séance de 12, pause d'1 h | `fl_session_state` / `fl_session_answer` ; `questions_per_session`, `pause_minutes` réglables |
| Mélanger : une fois par question ; passer : illimité | `session_items.shuffled` → `409 shuffle_used` ; `skip` sans limite |
| ~~Déblocage par invitation~~ | **Supprimé en v2** : aucun crédit, la pause finit à l'horloge (`tests/backend/api-session.test.ts`, matrice 9). |
| Seuil d'ouverture 20 | `fl_refresh_open` (par promo, `open_threshold` propre ou réglage global) ; une promo ouverte le reste ; sous le seuil : `Session.status = "locked"`. Après 7 jours sous le seuil : `PromoPublic.suggestWiden` (élargir à la filière / l'établissement, `promos.scope`) ; décision de l'admin ou de l'**ambassadeur de la promo** (`PATCH /api/admin/promos/{id}` avec `scope`, voir `fl_promo_set_scope` : il ne peut élargir que si `suggestWiden` est vrai, resserrer à tout moment) |
| Périmètre de tirage symétrique | Deux promos se voient seulement si **les deux** ont accepté l'élargissement |
| Flammes par lots | `fl_flame_deliver_at` : délai entre `flame_delivery_delay_hours_min/max` (2–6 h), arrondi sur une grille (`flame_batch_minutes`, 60). Visibilité = `deliver_at <= now()` calculée **à la lecture** : aucun cron nécessaire |
| ~~Indice sur le votant~~ | **Supprimé en v2** : un Kudo ne révèle rien sur son auteur (ni genre, ni filière, ni indice) ; `hint`, `hintLocked` n'existent plus. |
| ~~Classement hebdomadaire~~ | **Supprimé en v2** (`/api/leaderboard` → 404). |
| 3 signaleurs éligibles = quarantaine 24 h | v2 : `fl_report` (compte Auth ≥ 48 h, motifs `fake_profile` / `not_in_promo`) → `memberships.status = 'quarantined'` pendant 24 h, jamais de suppression ; l'**admin** (seul) classe, lève ou retire (`fl_admin_resolve_report`), journalisé. Voir « KUDO v2 » en haut. |
| Un compte par navigateur | Cookie visiteur `fl_vid` (posé à la lecture du lien, lié au profil à l'inscription) → `409 conflict`. **Contournable** en vidant les cookies : dissuasion, pas une garantie |
| Filtre de prénoms | `src/lib/server/names.ts` : accents, casse, séparateurs, chiffres (leet), lettres répétées. Mots de 6 lettres et plus refusés aussi à l'intérieur d'un mot ; les plus courts seulement s'ils sont seuls. Liste en base, complétée par l'admin |
| Entonnoir et KPI | `events` (+ `fl_admin_kpis`) : les 6 indicateurs, l'entonnoir, les tailles d'échantillon. `invite_click` posé par le serveur à la lecture du lien (pas pour `?preview=1` ni pour les robots d'aperçu) ; `return_d7` calculé par le serveur à la première activité à partir du 7e jour |
| Admin | `ADMIN_EMAILS` **et** identité Google liée, vérifiée en mode strict (`auth.getUser()`), jamais sur le seul e-mail d'un jeton |
| Ambassadeur | Rôle de membre (un seul actif par promo) : voit sa promo (membres, signalements, photos à vérifier, lien), traite ses signalements, approuve ou refuse les photos de sa promo, élargit ou resserre son périmètre ; ne peut pas faire pivoter le lien, nommer un autre ambassadeur ni changer le seuil d'ouverture |

## Photos

* Validation sur les **octets** (jamais le type déclaré) : JPEG/PNG/WebP, 300 Ko maximum, 64–1024 px, quasi carrée ; WebP animé refusé ; EXIF/GPS/XMP/IPTC/commentaires **retirés** des JPEG.
* Bucket **privé** `avatars`, accès réservé au serveur. Les joueurs reçoivent `/api/photos/{userId}?v={version}` (cookies de session, `Cache-Control: private`, `nosniff`, CSP restrictive), servie seulement aux membres du périmètre de la personne et à l'admin.
* `photo_status` : `none`, `unchecked`, `approved`, `rejected`, `removed` (masquée par un modérateur : plus servie). Voir « bloquant » ci-dessus.
* **Revue manuelle** (en attendant un modérateur automatique) : `GET /api/admin/photos?status=unchecked|approved` (admin : toutes les promos ; ambassadeur : la sienne) puis `POST /api/admin/photos/{userId}/review` `{ "action": "approve" | "reject" }` → `204` (`approve` : statut `approved` ; `reject` : statut `rejected` et fichier supprimé du stockage). Une nouvelle photo repasse en `unchecked`.
* Seules les métadonnées des JPEG sont retirées par le serveur ; les PNG et WebP sont stockés tels quels. Le front recadre et ré-encode la photo avant l'envoi (canvas, `src/lib/ui/image.ts`), ce qui supprime déjà les métadonnées ; le serveur ne s'y fie pas pour les JPEG.

## Notifications push

* Abonnements : `PUT/DELETE /api/me/push-subscription` (5 appareils maximum par joueur). Seuls les services push des navigateurs sont acceptés (FCM, Mozilla, Apple, Windows ; ajouter d'autres hôtes avec `PUSH_EXTRA_HOSTS`) : le serveur ne poste jamais vers une adresse choisie par un client (anti-SSRF).
* **v2** — messages autorisés uniquement (`src/lib/server/push-messages.ts`), toujours signés « Kudo », texte construit côté serveur à partir du type :
  `new_kudo` (« Nouveau Kudo », générique, opt-in, un envoi par lot), `welcome` (« Un Kudo de bienvenue de l'équipe t'attend »), `session_ready` (« Nouvelle session disponible »), `promo_new_members` (« Ta communauté a N nouveaux inscrits »). Le classement n'existe plus. (Le texte v1 « Flamme » / `flame_delivered` / `weekly_leaderboard` est obsolète.)
* **2 par jour maximum** par joueur (réservation atomique `fl_push_reserve`, même si plusieurs instances de la fonction tournent en même temps), 3 h d'écart minimum, pas de message pendant les **heures calmes** (22 h – 7 h UTC par défaut ; réglables par `pushQuietStartHour` / `pushQuietEndHour` dans `/api/admin/settings` ; début = fin les désactive), jamais deux fois le même événement (`tag`), jamais un message périmé (> 24 h).
* Sans clés VAPID : le dispatcher fait l'entretien mais **ne réserve et n'envoie rien**.
* Dispatcher : `GET|POST /api/cron/dispatch`, `Authorization: Bearer ${CRON_SECRET}` (comparaison à temps constant ; 401 si le secret n'est pas configuré). Deux déclencheurs :
  1. `supabase/cron/dispatch.sql` (pg_cron + pg_net, **toutes les 15 min**) : à exécuter à la main une fois (adresse du site et secret rangés dans Vault) ;
  2. `vercel.json` : une fois par jour à 17 h UTC (le plan Vercel Hobby n'autorise pas plus d'un passage par jour : simple filet de sécurité). Vercel envoie `Authorization: Bearer ${CRON_SECRET}` si la variable `CRON_SECRET` est définie sur le projet.
* La visibilité des flammes ne dépend d'**aucun** cron : seules les notifications en dépendent.

## Cartes de partage

`GET /api/share/flame/{id}` et `GET /api/share/promo-counter` : `ImageResponse` 1080×1920, PNG, `Cache-Control: private, max-age=300`, `nosniff`, 40 appels/min, `maxDuration = 30` s. Thème **clair (fond beige) par défaut** ; `?theme=dark` seulement si demandé, toute autre valeur donne le clair.
La flamme n'est rendue que pour son destinataire ; la carte ne contient jamais le nom du votant. Le rendu utilise les composants du front (`src/lib/share-card/`) avec ses polices ; en cas d'échec il retombe sur un rendu provisoire (`src/lib/server/share-card-fallback.tsx`) et journalise l'erreur.

## Limites de débit (compteurs en base, partagés entre toutes les instances des fonctions Vercel ; IP hachée avec `RATE_LIMIT_SALT`)

| Action | Limite |
| --- | --- |
| `GET /api/promos/by-invite/{code}` | 300 / 10 min / IP |
| `POST /api/join` | 8 / h / joueur + 200 / h / IP |
| `POST /api/session/answer` | 90 / min / joueur |
| `POST /api/reports` | 20 / h · `POST /api/blocks` 60 / h · `POST /api/events` 120 / min |
| `POST /api/me/photo` | 10 / h / joueur + 150 / h / IP |
| `PUT /api/me/push-subscription` | 20 / h |
| `GET /api/share/*` | 40 / min |

Dépassement : `429 rate_limited` + `Retry-After`. Les requêtes d'écriture venant d'une autre origine sont refusées (`403`), sauf le dispatcher (protégé par son secret).

## Déploiement : Vercel et Supabase (offres gratuites)

| Sujet | État dans le dépôt | À savoir |
| --- | --- | --- |
| Région des fonctions | `vercel.json` : `"regions": ["cdg1"]` (Paris) | Le plan Hobby n'accepte qu'**une** région. À associer à un projet Supabase **Paris (eu-west-3)** ; l'hébergement reste à valider avec le juriste (voir plus haut). |
| Accès à la base | Tout passe par `supabase-js` (`rpc`, HTTPS) | Pas de connexion Postgres directe : pas de saturation de connexions avec les fonctions Vercel. |
| Durée des fonctions | Cartes PNG : `maxDuration = 30` ; dispatcher : `maxDuration = 60` (budget interne de 45 s, le reste est repris au passage suivant) ; les autres routes (quelques appels SQL) gardent la valeur par défaut | Toutes ≤ 60 s : acceptable sur le plan Hobby avec ou sans « Fluid compute » (à confirmer dans Vercel > Settings > Functions ; un test (`spec-audit`) empêche d'en déclarer plus de 60). |
| Cron Vercel | `0 17 * * *` : **un seul passage par jour** | Le plan Hobby refuse les crons plus fréquents (le déploiement échouerait ; un test le vérifie). |
| Cron fin | `supabase/cron/dispatch.sql` : pg_cron + pg_net, **toutes les 15 min**, secret dans Vault | **C'est lui qui fait tourner les notifications.** Avec le seul cron Vercel, il n'y aurait qu'un passage par jour (17 h UTC) : une flamme serait annoncée avec jusqu'à 24 h de retard, et « Nouvelle session disponible » (pause d'1 h) serait souvent trop tardive (au-delà de 12 h elle n'est plus envoyée). Le jeu lui-même (flammes visibles à l'échéance, classement) n'en dépend **pas**. |
| Supabase gratuit | — | À vérifier avant le lancement (SPEC) : taille de base et de stockage, comptes actifs par mois (les comptes anonymes comptent comme des utilisateurs), mise en pause d'un projet inactif. |

## Variables d'environnement (`.env.example`, valeurs factices)

| Variable | Rôle | Obligatoire |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | URL publique, sans slash final (liens d'invitation, cartes) | oui |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client navigateur et sessions | oui |
| `SUPABASE_SERVICE_ROLE_KEY` | **Serveur uniquement** : appels `fl_*`, stockage, suppression de compte. Ne jamais préfixer par `NEXT_PUBLIC_` | oui |
| `ADMIN_EMAILS` | E-mails Google des admins, séparés par des virgules | oui (sinon aucun admin) |
| `CRON_SECRET` | Secret du dispatcher | oui pour les notifications |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push (`npx web-push generate-vapid-keys`) | pour les notifications |
| `RATE_LIMIT_SALT` | Sel du hachage des IP | recommandé |
| `SINGLE_ACCOUNT_PER_BROWSER` | `0` pour autoriser plusieurs comptes par navigateur (tests manuels) | non (défaut 1) |
| `PUSH_EXTRA_HOSTS` | Hôtes push supplémentaires acceptés | non |
| `PHOTOS_ENABLED` | `true` réactive les photos (v2 : absent = désactivées, routes en `410`) | non (défaut : désactivées) |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Clé **publique** Turnstile (captcha de la création du compte anonyme) | recommandé en production |
| `VERCEL_ENV` | Posée par Vercel ; `production` active la garde démo (`demo2026` → 404) | automatique |

Les valeurs de `CRON_SECRET` et des clés VAPID qui contiennent « placeholder » sont traitées comme non configurées (dispatcher refusé, push désactivé).

## Procédure de mise en ligne (à faire par Alex)

Rien n'a été créé sur un service distant : tout ce qui suit reste à faire.

1. **Projet Supabase** : créer un projet en région **Paris (eu-west-3)** (à valider avec le juriste, voir plus haut ; la région ne se change plus après la création), noter l'URL, la clé publique (anon) et la clé `service_role` (Project Settings > API).
2. **Migrations** : avec la CLI (`supabase link`, puis `supabase db push`) ou en collant les 14 fichiers de `supabase/migrations/` dans l'éditeur SQL, **dans l'ordre**. Ne pas pousser `supabase/seed/dev.sql` (données de démonstration).
3. **Questions** : exécuter `supabase/seed/questions-candidates.sql` (100 questions, **inactives**), les relire dans `docs/QUESTIONS-A-VALIDER.md`, puis les activer depuis `/admin/questions`.
4. **Auth** (Dashboard > Authentication) : activer *Anonymous sign-ins* ; activer *Manual linking* (Sign In / Providers) ; **désactiver** l'inscription par e-mail ; ajouter le fournisseur **Google** (client ID et secret créés dans Google Cloud Console, URI de redirection indiquée par Supabase) ; dans *URL Configuration*, `Site URL` = le domaine du site et `Redirect URLs` = `https://<domaine>/auth/callback`. Le `supabase/config.toml` ne couvre que le local (Google y est désactivé avec des variables factices).
5. **Stockage** : vérifier que le bucket `avatars` existe et est **privé** (créé par la migration `20261208090900_storage`).
6. **Clés VAPID** : `npx web-push generate-vapid-keys` ; mettre la clé publique dans `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, la privée dans `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:<adresse de contact>`.
7. **Vercel** : importer le projet, renseigner **toutes** les variables du tableau ci-dessus (Production et Preview), générer `CRON_SECRET` (`openssl rand -hex 32`) et `RATE_LIMIT_SALT`, `ADMIN_EMAILS=<ton e-mail Google>`, `NEXT_PUBLIC_SITE_URL=https://<domaine>`, puis déployer. La région des fonctions (`cdg1`) est dans `vercel.json` ; le plan Hobby suffit pour le pilote (voir « Déploiement »).
8. **Cron** : dans l'éditeur SQL de Supabase, activer les extensions `pg_cron` et `pg_net`, puis exécuter `supabase/cron/dispatch.sql` après avoir remplacé les deux valeurs entre chevrons (adresse du site, même `CRON_SECRET`). Vérifier avec les requêtes en bas du fichier. Le cron quotidien de `vercel.json` sert de filet.
9. **Admin** : ouvrir le site, se connecter avec Google (compte Google lié à ta session) avec l'e-mail de `ADMIN_EMAILS` ; créer la première promo (`/admin/promos`), copier son lien, nommer l'ambassadeur quand il s'est inscrit.
10. **Test de fumée** : créer dans `/admin/promos` une promo **de test** (ex. « TEST équipe », seuil 2), copier son code (fin du lien d'invitation), y inscrire **au moins 4 comptes de l'équipe** par le lien (un navigateur = un compte : 4 téléphones ou navigateurs différents), activer quelques questions (étape 3), puis, depuis le dépôt, avec `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY` du projet dans `.env.local` :
    ```bash
    SMOKE_BASE_URL=https://<domaine> SMOKE_INVITE_CODE=<code de la promo de test> npm run smoke
    ```
    Chaque étape affiche **OK** ou **KO** ; le code de sortie est non nul au moindre KO. Tout doit être OK avant d'aller plus loin (détails et limites : « Test de fumée »).
11. **Avant d'inviter du monde** : brancher la modération des photos ou garder la revue manuelle sur quelques promos de confiance (point bloquant n° 1), faire valider ARTCI et hébergement (n° 2), activer les questions (n° 3), vérifier le cron (étape 8), envoyer une notification de test à ton propre téléphone (le test de fumée ne couvre ni Google, ni les notifications, ni l'espace admin).

## Tests

```bash
npm run test:backend     # tout (219 tests, ≈ 1 min 30) : vitest + PGlite, aucune base ni réseau externes
npx vitest run --config tests/backend/vitest.config.ts tests/backend/sql-draw.test.ts   # un seul fichier
npx tsc --noEmit && npx eslint src/app/api src/lib/server scripts
npm run smoke            # test de fumée d'un site DÉPLOYÉ (variables : voir « Test de fumée »)
```

Les migrations réelles sont rejouées dans PGlite (Postgres en WebAssembly) avec des rôles `anon`, `authenticated`, `service_role` et des tables `auth.users` / `storage` factices.

* **SQL** (`sql-*.test.ts`) : tirage, équité, exclusions, audience ; séances, pause, déblocage par invitation, mélange, seuil d'ouverture ; flammes par lots, indice ≥ 10, classement et règle des 48 h ; signalements (3 distincts), blocages ; plafond de 2 notifications par jour ; suppression en cascade ; RLS (`anon` et `authenticated` n'accèdent à rien d'interdit, `vote_id` illisible) ; KPI et entonnoir ; questions de départ et données de démonstration.
* **Route Handlers** (`api-*.test.ts`) : les vrais modules de route appelés avec des requêtes `NextRequest`, authentification, stockage, push et modérateur factices : inscription, aperçu d'invitation, `me`, séance et réponses, flammes et cartes de partage (vrai rendu PNG), classement, signalements, blocages, événements, photos (EXIF retiré, accès par promo), suppression de compte, abonnements push (liste blanche anti-SSRF), dispatcher (secret, 2/jour, VAPID absent), administration (accès, questions, promos, ambassadeur, réglages, mots interdits).
* **Unitaires** (`unit.test.ts`) : filtre de prénoms, validation des photos, traduction des erreurs, configuration, cookie visiteur, robots d'aperçu.
* **Contrat** (`contract-conformance.test.ts`) : les **vraies réponses** des handlers (succès et erreurs) sont validées par les schémas zod de `src/lib/contracts/schemas.ts`, et chaque entrée du registre `RESPONSE_SCHEMAS` doit avoir été exercée. L'égalité schéma = type TypeScript est vérifiée par `tsc` : une divergence ne compile plus.
* **Revue des photos** (`api-admin-photos.test.ts`) : file `unchecked` / `approved`, approbation, refus (fichier supprimé), portée admin / ambassadeur, accès refusés.
* **Audit SPEC** (`spec-audit.test.ts`) : cibles et seuils d'arrêt du tableau de la SPEC (lus dans `docs/SPEC.md`) = ceux de l'API ; valeurs par défaut (20, 12, 1 h, 7 jours, 10, 3, 48 h) ; un seul ambassadeur par promo ; ni téléphone ni texte libre en base ; aucune route pour révéler le votant, payer, importer une liste de classe ni aucune dépendance de paiement ou d'IA ; `vercel.json` (une région, crons quotidiens) et `maxDuration` ≤ 60 s.
* **Test de fumée** (`smoke-script.test.ts`) : `scripts/smoke.mjs` exécuté tel quel dans un processus séparé contre un double local (voir « Test de fumée »).
* **v2** (agent BACK) : `api-moderation` (quarantaine, éligibilité 48 h, plafond 3/24 h, réponse `204` identique, admin seul, journal), `api-attribution` (matrice 14 : deux liens de la visite à l'activation, KPI de croissance, pas de contournement, `share_intent`), `api-push` (matrices 12 et 13 : heures calmes, plafond de 2 par jour, un envoi par lot, opt-in, quarantaine), `api-auth-callback` (matrice 10 : Google rattaché sans perte de données, même compte garanti), `api-anonymity-scan` (matrice 11 + scan des clés interdites `vote_id`/`voterId`/`voter_id`/`hint`/`gender`), `api-photos-disabled` (410), `api-demo-guard` (`demo2026`), `unit-security-headers` (en-têtes).

**Non vérifié** (aucun service distant, pas de `next build` ni de serveur de développement) : l'exécution réelle de `supabase-js`/`@supabase/ssr` côté serveur (adaptateurs d'authentification et de stockage, vérification des jetons par `getClaims()` avec les vraies clés de signature), l'envoi réel via `web-push` à de vrais navigateurs, `supabase/cron/dispatch.sql` (pg_cron, pg_net, Vault), la compilation de production Next (typage des routes), le comportement réel de Vercel (région, durée des fonctions, polices des cartes, cron), les limites réelles des offres gratuites, les performances sous charge réelle, la configuration Google OAuth, **et le test de fumée contre un vrai Supabase et un vrai Vercel** (il n'a tourné que contre le double local ; première exécution réelle = étape 10 de la mise en ligne).

## Test de fumée (`npm run smoke`)

`scripts/smoke.mjs` rejoue le parcours d'un nouveau joueur sur un site déployé et affiche **OK** ou **KO** par étape, avec la cause probable. Code de sortie : `0` tout est OK, `1` au moins un KO (ou une étape non exécutée), `2` configuration incomplète.

| Variable | Rôle |
| --- | --- |
| `SMOKE_BASE_URL` | Adresse du site, sans slash final (obligatoire) |
| `SMOKE_INVITE_CODE` | Code d'invitation d'une promo **de test déjà ouverte** (obligatoire) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Ceux du projet testé (clé publique : aucun secret). Lus aussi dans `.env.local` / `.env`, sans jamais remplacer une variable déjà définie |
| `SMOKE_VOTES` | Nombre de **vrais votes** (défaut 1 ; 0 = on ne fait que passer) |
| `SMOKE_NO_CLICK=1` | Consulte le lien avec `?preview=1` : aucun clic compté dans l'entonnoir (mais le cookie `fl_vid` n'est alors pas vérifié) |
| `SMOKE_TIMEOUT_MS` | Délai par requête (défaut 30 000 : démarrage à froid compris) |

**v2** : le script vérifie aussi les en-têtes de sécurité de la page d'accueil, l'absence de `gender` / `hint` dans les réponses, `GET /api/leaderboard` = `404` et les photos en `410 photos_disabled` (sauter cette dernière avec `SMOKE_EXPECT_PHOTOS=1` si le déploiement visé a `PHOTOS_ENABLED=true`). L'inscription n'envoie plus de genre.

Étapes (v1, complétées par la note ci-dessus) : session anonyme Supabase (cookies `@supabase/ssr`) → lecture du lien (cookie visiteur `fl_vid`) → inscription (`201`) → profil → séance (12 questions, 4 prénoms, hors soi) → « Mélanger » (une seule fois : le second appel doit renvoyer `409 shuffle_used`) → vote(s) → « Passer » → flammes → classement (semaine du lundi 00:00 UTC) → carte de partage PNG (rendu `next/og` sur Vercel) → suppression du compte de test, **toujours tentée** (même si une étape a échoué), puis contrôle que la session ne donne plus accès. Si le lien, la session Supabase ou l'inscription échouent, les étapes qui en dépendent sont marquées « non exécuté ».

**Effets de bord à connaître** : le script crée un VRAI compte « Smoke Test » dans la promo visée et y émet de VRAIS votes : un vote donne une flamme à un vrai membre de cette promo, et elle reste chez lui après la suppression du compte (le votant est alors anonymisé). **N'utiliser qu'une promo de test réservée à l'équipe.** Chaque exécution ajoute un clic dans l'entonnoir (sauf `SMOKE_NO_CLICK=1`), et la promo de test compte comme une promo ouverte dans l'indicateur « Promos ouvertes » (à soustraire à la main : l'API ne permet pas de supprimer une promo). Si le compte n'a pas pu être supprimé, le script le dit et donne son identifiant.

**Ce qui a été vérifié** (`tests/backend/smoke-script.test.ts`) : le script, lancé tel quel dans un processus séparé, contre un **double local** : un serveur HTTP qui imite `POST /auth/v1/signup` (connexion anonyme) et sert les **vrais** Route Handlers sur la base PGlite, l'identité étant lue dans le cookie de session que `@supabase/ssr` a réellement produit. Cas couverts : parcours complet (12 OK, compte et profil supprimés, flamme laissée au destinataire, votant anonymisé), `SMOKE_VOTES=0`, lien inconnu, promo non ouverte (KO avec consigne, nettoyage tout de même fait), Supabase injoignable, configuration incomplète.

**Ce qui n'est PAS vérifié** (à constater à la première exécution réelle) : le vrai Supabase Auth (connexion anonyme activée, jetons signés vérifiés par `getClaims()`, durée de vie des cookies), le vrai Vercel (variables d'environnement, `proxy.ts`, cookies `Secure`, démarrage à froid, polices des cartes, `maxDuration`), la latence réelle. Le script ne couvre ni la connexion Google, ni les notifications, ni l'espace d'administration, ni l'envoi de photo.

**En local** (non essayé ici : ni `supabase start` ni `next dev` n'ont été lancés) : `supabase start` puis `supabase db reset` (charge la promo de démonstration ouverte `demo2026`, 25 membres, 15 questions actives), `next dev`, puis `SMOKE_BASE_URL=http://localhost:3000 SMOKE_INVITE_CODE=demo2026 npm run smoke` avec l'URL et la clé anon affichées par `supabase status` dans `.env.local`.

## Audit de conformité à `docs/SPEC.md` (côté back)

Légende : **Oui** = implémenté ; **Testé** = fichier(s) de `tests/backend/`. « Front » = hors du périmètre du back. Tout écart trouvé a été corrigé (voir « Écarts corrigés »).

### Mécanique des sondages et des flammes

| SPEC | Implémenté | Testé |
| --- | --- | --- |
| 12 questions par session ; un vote = une flamme anonyme au prénom choisi (rejouer un vote n'en crée pas une seconde) | Oui | `sql-session`, `api-session`, `api-flames` |
| Banque de 100 questions, 5 thèmes, touche de nouchi ; validées par Alex = **activées** par lui (insérées inactives) | Oui (`supabase/seed/`) | `seed` (100, 20 par thème, aucun sujet amoureux ou physique, fichiers générés = source) |
| 4 prénoms : membres actifs de la promo, sans le votant ; Mélanger une fois par question ; Passer sans limite | Oui (`fl_draw`) | `sql-draw`, `sql-session`, `api-session` |
| 12 questions puis pause d'1 h réglable ; un camarade inscrit par mon lien débloque tout de suite la session suivante | Oui | `sql-session` |
| Flamme = compliment + indice (genre, filière, niveau), jamais le nom, aucune option payante | Oui ; l'indice est calculé à la lecture, `vote_id` illisible par les joueurs | `sql-flames`, `api-flames` (ni identifiant ni nom du votant dans la réponse), `sql-account-rls`, `spec-audit` (aucune route de révélation ou de paiement, aucune dépendance de paiement) |
| Option « à tester » : réserver l'indice aux joueurs avec notifications | Oui, réglage `hint_requires_notifications` (désactivé par défaut), `hintLocked` | `sql-flames`, `contract-conformance` |
| Équité : chaque membre actif proposé un nombre minimum de fois par semaine | Oui (`min_draws_per_week`, 8) | `sql-draw` |
| Classement : top 3 par question et par semaine, remis à zéro le lundi | Oui (lundi 00:00 UTC) | `sql-flames`, `api-flames` |

### Limites et décisions de conception

| Limite (décision V1) | Implémenté | Testé |
| --- | --- | --- |
| Seuls les inscrits de la promo apparaissent, jamais de liste de classe importée | Oui ; aucune route d'import | `sql-draw`, `spec-audit` (aucune route d'import ni de contacts) |
| Prénom + initiale + photo + surnom de classe ; rappel « Avec une photo… » | Oui pour les données (l'initiale est saisie par le joueur dans son prénom affiché, « Awa K. » est accepté ; la photo et le surnom départagent deux « Awa K. ») ; le rappel est du **front** | `unit`, `api-me`, `api-session` |
| Grandes promos : « Je ne connais pas » sort la personne des tirages ; « Je connais » et le lien du votant sont favorisés | Oui (`POST /api/people/{id}/relation`) | `sql-draw`, `api-session` |
| Petites promos : après 7 jours sous le seuil, proposer d'élargir (filière, établissement) | Oui : `suggestWiden`, périmètre symétrique, décision admin **ou ambassadeur** (corrigé, voir plus bas) | `sql-session`, `sql-draw`, `api-admin` |
| Questions par genre : genre demandé à l'inscription, questions garçons / filles / tous | Oui | `sql-draw`, `sql-session`, `api-join` |
| Aucune question amoureuse ni sur le corps | Oui pour les 100 questions de départ. Les questions ajoutées par l'admin ne sont **pas** filtrées automatiquement (seul le thème est contraint) | `seed` |
| Flammes livrées par lots, plusieurs heures après le vote, jamais en direct | Oui (2 à 6 h, grille de 60 min) ; notification regroupée | `sql-flames`, `sql-push` |
| Indice du genre seulement à partir de 10 inscrits de ce genre, sinon « Quelqu'un de ta promo » | Oui (la barre se calcule sur le genre du votant) | `sql-flames` |
| Faux comptes : lien par promo ; « pas de ma promo » : 3 signalements = retrait en attente de l'ambassadeur | Oui | `sql-moderation`, `api-moderation` |
| Usurpation : « Faux profil » traité en priorité ; la vraie personne peut réclamer son nom | Oui (file triée : faux profils et réclamations d'abord ; « réclamer » ne retire personne) | `sql-moderation` (ordre de la file, ajouté) |
| Auto-votes : votes d'un compte de moins de 48 h hors classement ; un compte par navigateur | Oui ; **le second est une dissuasion** (cookie `fl_vid`, contournable en vidant les cookies) | `sql-flames`, `api-join` |
| Concours de popularité : top 3 public seulement, chacun ne voit que ses flammes, tirages équitables | Oui | `sql-flames`, `sql-account-rls`, `api-flames`, `sql-draw` |
| Contacts du téléphone : réseau par les liens et « Je connais » | Oui (aucune route de contacts) | `spec-audit` |
| Charge de modération : ambassadeurs modérateurs de leur promo, file de signalements, retrait automatique à 3 | Oui (l'ambassadeur ne traite que sa promo ; jamais retiré automatiquement) | `sql-moderation`, `api-moderation`, `api-admin` |

### Notifications et relances honnêtes

| SPEC | Implémenté | Testé |
| --- | --- | --- |
| Jamais de faux vote ni de faux message ; tout message signé « Flamme » | Oui : titre fixe, texte construit côté serveur à partir du type (aucun texte libre), un message ne part que pour un événement réel | `api-push` (tous les messages), `contract-conformance` (le titre est « Flamme »), `sql-push` |
| « Ta promo a 3 nouveaux inscrits » | Oui à partir de 3 vrais nouveaux inscrits, le nombre annoncé est le vrai | `sql-push` (ajouté) |
| « Nouvelle session disponible » | Oui, une fois la pause écoulée, sauf si le joueur est déjà revenu | `sql-push` |
| « Le classement de la semaine est sorti » | Oui, le dimanche à partir de 17 h UTC, s'il y a eu des votes | `sql-push` |
| « Flamme de bienvenue de l'équipe Flamme » (présentée comme telle) | Oui | `sql-push` (ajouté), `sql-flames`, `api-push` |
| Canal : notifications web + pastille dans l'application | Oui : Web Push et `Me.flamesUnread` / `flamesTotal` ; l'installation sur iPhone est du **front** | `api-push`, `api-flames` (pastille = comptage des flammes, ajouté) |
| 2 notifications par jour au maximum | Oui (réservation atomique) | `sql-push` (journée complète de passages), `api-push` |
| Désactivables dans les réglages | Oui : `notificationsEnabled` (`PATCH /api/me`) et `DELETE /api/me/push-subscription` | `sql-push`, `api-me`, `api-push` |

Ajouts hors SPEC : « Tu as reçu une nouvelle flamme » (désactivable), 3 h d'écart minimum, heures calmes, jamais de message périmé.

### Sécurité, modération et données personnelles

| SPEC | Implémenté | Testé |
| --- | --- | --- |
| Pas de texte libre : seules les questions validées circulent | Oui : seuls le prénom affiché et le surnom sont saisis (filtrés, longueur et caractères limités) ; aucune colonne de texte dans `votes`, `flames`, `reports`, `relations`, `blocks` | `spec-audit`, `unit`, `api-join` |
| Prénoms affichés filtrés (mots interdits à l'inscription) | Oui, aussi à la modification du profil ; liste complétée par l'admin | `unit`, `api-join`, `api-me`, `api-admin` |
| Contrôle du joueur : signaler, bloquer, ne plus apparaître, supprimer son compte et ses données | Oui | `sql-moderation`, `sql-draw`, `sql-account-rls`, `api-me`, `api-moderation` |
| Données minimales : prénom, promo, genre, surnom, photo facultative visible par la promo ; aucun numéro de téléphone | Oui ; la liste des colonnes du profil est figée par un test | `spec-audit`, `sql-account-rls` (RLS), `api-me` (accès aux photos) |
| Photo vérifiée automatiquement avant publication | **Partiel** : interface prête, aucun fournisseur branché (choix d'Alex) ; revue manuelle admin / ambassadeur en attendant | `api-admin-photos`, `api-me` |
| Cadre légal ARTCI, hébergement hors du pays, juriste | **Hors code** : à faire valider (voir « bloquants ») | — |
| Pages obligatoires (conditions, confidentialité, suppression des données) | **Front** ; le back fournit `DELETE /api/me` | `api-me` |

### Indicateurs du pilote (`GET /api/admin/kpis`)

Cibles et seuils d'arrêt : identiques au tableau de la SPEC, **comparés automatiquement** (`spec-audit`). Définitions retenues (aussi en tête de `fl_admin_kpis`) :

| Indicateur (SPEC) | Définition retenue | Écart ou réserve |
| --- | --- | --- |
| Promos ouvertes (20 inscrits et plus) | Promos ouvertes à l'instant T | « Ouverte » = seuil de la promo atteint (20 par défaut, réglable) ; l'ouverture est collante (une promo qui retombe sous le seuil reste ouverte). Les promos de test comptent. |
| Joueurs ayant partagé au moins une carte | Parmi les inscrits de la fenêtre, part ayant déclaré un partage abouti (`share_completed`) | Calculé par cohorte de la fenêtre (28 jours par défaut = tout le pilote) ; un partage non confirmé par le navigateur n'est pas vu. |
| Nouveaux inscrits venus d'un lien partagé | Inscriptions de la fenêtre venues par le lien **personnel d'un joueur** (carte, invitation), pas par le lien de promo de l'ambassadeur | Interprétation de « lien partagé » : à confirmer par Alex. |
| Joueurs revenus 7 jours après l'inscription | Parmi les inscrits d'il y a au moins 7 jours, part revenue **à partir du 7e jour** (pas exactement le 7e) | Plus indulgent qu'un « jour 7 » strict. |
| Inscrits venus par joueur (coefficient viral) | Inscriptions de la fenêtre venues par un lien de joueur ÷ nombre total de joueurs | Fiable quand la fenêtre couvre le pilote : sur une fenêtre courte, le numérateur est limité et le dénominateur cumulé. |
| Temps entre le clic et le premier vote | Médiane en secondes, sur les joueurs de la fenêtre dont le clic d'invitation est connu | Les joueurs sans clic enregistré (lien d'aperçu, robots) sont exclus ; `sampleSizes.clickToFirstVote` donne l'effectif. |

Tests : `sql-kpis` (9), `api-admin`, `contract-conformance`, `spec-audit`.

### Écarts corrigés pendant l'audit

* **Périmètre élargi par l'ambassadeur** : le contrat parlait de « décision admin/ambassadeur » mais seul l'admin pouvait agir. `PATCH /api/admin/promos/{id}` accepte désormais `scope` de l'ambassadeur de la promo (migration `20261209100000`), avec garde-fous ; entrée au Changelog du contrat.
* **Tests manquants ajoutés** : ordre de la file de signalements (faux profil en premier), messages « Ta promo a N nouveaux inscrits » et « Flamme de bienvenue », pastille `Me.flamesUnread`, valeurs chiffrées de la SPEC, absence de téléphone / texte libre / paiement / IA tierce.

### Volontairement omis ou hors du back

* Pages légales, rappel « Avec une photo, on te choisit plus », fenêtres d'installation et de notifications, détection du navigateur intégré, bouton « Ouvrir dans Chrome », badge « Fondateur de promo » (affichage) : **front**.
* Modération automatique des photos : **choix d'Alex** (interface prête, revue manuelle en attendant). Aucun service tiers d'analyse d'image n'est intégré.
* Cadre légal (ARTCI, hébergement), kit ambassadeur, vidéos TikTok, récompenses hors application : **hors code**.
* Connexion Facebook : hors V1. Connexion Google : liaison côté Supabase et front, le back n'identifie un admin que par un compte Google lié (`ADMIN_EMAILS`).
* Aucun import de liste de classe ni lecture des contacts (voulu par la SPEC).
* Pas de filtre automatique sur le contenu des questions ajoutées par l'admin ; pas de suppression de promo par l'API (hors contrat).
* « Un compte par navigateur » : dissuasion seulement, jamais une garantie.

## Décisions et hypothèses à confirmer

* **Notification « Tu as reçu une nouvelle flamme »** : elle n'est pas dans la liste de la SPEC ; elle découle de « Active les notifs pour savoir quand quelqu'un te choisit ». Désactivable (`pushFlameEnabled`, `/admin/reglages`). À confirmer par Alex.
* **Classement hebdomadaire** : notification envoyée le dimanche à partir de 17 h UTC, seulement s'il y a eu des votes dans la semaine.
* **Heures calmes** 22 h – 7 h UTC (= Abidjan, UTC+0) : hors SPEC, ajoutées pour ne pas réveiller les gens ; réglables par `pushQuietStartHour` / `pushQuietEndHour` dans `GET/PATCH /api/admin/settings` (champs optionnels du contrat, à brancher dans `/admin/reglages` côté front).
* **Réservation consommée même si l'envoi échoue** : on préfère ne pas relancer que dépasser 2 messages par jour.
* **`receivedAt`** d'une flamme = heure de livraison (pas du vote) : le votant ne peut pas être déduit de l'heure.
* **Flamme de bienvenue** (équipe Flamme) 20 min après l'inscription : désactivable (`welcomeFlameEnabled`) ; question technique `is_system`, jamais tirée.
* **Votes d'un joueur supprimé** : conservés sans votant (le destinataire garde son compliment). À valider avec le juriste (finalité, durée).
* **Un navigateur = un compte** : conflit renvoyé en `409 conflict` (le contrat n'a pas de code dédié).
* **Admin sans profil joueur** : `GET /api/me` renvoie un `Me` synthétique (`isAdmin: true`) ; un joueur sans promo reçoit `404 not_found`.
* **Filtre de prénoms** : la lettre « v » n'est pas lue comme un « u » (« Pvte » passe) ; l'admin complète la liste, ou on étend la table de substitution. Le filtre ne remplace pas la modération humaine.
* **Google désactivé dans `config.toml`** (local) : identifiants à fournir en production via le tableau de bord.
* **Polices des cartes** : `next.config.ts` (zone du front) déclare déjà `outputFileTracingIncludes` pour `/api/share/**` ; l'étape « carte de partage » du test de fumée vérifie, sur le site déployé, que le PNG est bien rendu avec ses polices.
* **KPI** (voir en-tête de `fl_admin_kpis`) : *partageurs* = parmi les inscrits de la fenêtre, part ayant partagé ≥ 1 carte ; *nouveaux par lien partagé* = part des inscriptions venues par le lien personnel d'un joueur ; *coefficient viral* = ces inscriptions ÷ nombre total de joueurs ; *rétention J7* = parmi les inscrits d'il y a au moins 7 jours, part revenue à partir du 7e jour ; *médiane clic → premier vote* sur les joueurs dont le clic est connu. Les tailles d'échantillon sont dans `sampleSizes` : sur un pilote de quelques dizaines de joueurs, ces taux bougent beaucoup.
* **URL des notifications** : `/flammes`, `/sondage`, `/classement` (chemins du front, codés en dur dans `push-messages.ts`).

## Ajouts au contrat (tous additifs, détaillés dans le Changelog de `CONTRACT.md`)

`Me.membershipStatus?`, extras optionnels de `AdminSettings`, `Kpis.sampleSizes?`, `AdminMember.status?`, action `remove_photo`, `GET /api/photos/{userId}?v=`, `rotate` sur `invite-link`, `POST /api/join` en `201`, `GET /api/me` en `404` sans profil, forme de `POST /api/admin/forbidden-names` (`{ word }` → objet, `{ words }` → tableau), ouverture de `GET /api/admin/promos`, `…/members`, `…/reports` à l'ambassadeur (sa promo), route interne `/api/cron/dispatch`. Dernière série (2026-12-09) : `AdminPhoto` + `PhotoReviewAction` et les routes `GET /api/admin/photos`, `POST /api/admin/photos/{userId}/review` ; `AdminSettings.pushQuietStartHour?` / `pushQuietEndHour?` ; `PATCH /api/admin/promos/{id}` ouvert à l'ambassadeur pour `scope` ; thème des cartes de partage `light` par défaut. `src/lib/contracts/schemas.ts` (miroir zod) n'ajoute rien au contrat : il le vérifie.
