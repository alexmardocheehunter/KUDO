# Flamme — notes du back-end

Zone du back : `supabase/**`, `src/app/api/**`, `src/lib/server/**`, `src/lib/supabase/{server,admin}.ts`, `src/proxy.ts`, `vercel.json`,
`.env.example`, `tests/backend/**`, `docs/BACKEND.md`, `docs/QUESTIONS-A-VALIDER.md`. Le contrat avec le front est `docs/CONTRACT.md` + `src/lib/contracts/types.ts`.

## À lire en premier : ce qui bloque le lancement public

1. **BLOQUANT avant le lancement : modération automatique des photos.** Aujourd'hui aucun contrôle de contenu n'est branché
   (`NoopModerator`, `src/lib/server/moderation.ts`) : toute photo valide techniquement (JPEG/PNG/WebP, carrée, 64 à 1024 px, ≤ 300 Ko) est acceptée avec le statut
   `unchecked`. Le pilote peut tourner avec des photos signalées par les camarades et traitées par l'ambassadeur ou l'admin
   (`remove_photo`), mais **pas en public** : il faut brancher un fournisseur de détection (nudité, violence, visages d'enfants...) en
   implémentant l'interface `ImageModerator` et en remplaçant `new NoopModerator()` dans `createDefaultDeps` (`src/lib/server/deps.ts`). Verdicts : `approved`, `rejected` (la photo est refusée avant stockage),
   `unchecked`. Rien d'autre à changer : routes, base et tests sont déjà prêts. Tant que ce n'est pas fait, désactiver l'envoi de photo
   côté front ou n'ouvrir le pilote qu'à des promos de confiance.
2. **Déclaration ARTCI et hébergement** (Côte d'Ivoire) : données personnelles (prénom, genre déclaré, photo, votes anonymes, abonnements push)
   de personnes dont des étudiants de 18 ans et plus. À **faire valider par un juriste** : déclaration/autorisation auprès de l'ARTCI, lieu d'hébergement
   (région du projet Supabase, région Vercel), mentions légales, politique de confidentialité (`/confidentialite`), durée de conservation, transferts hors du pays.
   Ce dépôt ne contient aucun avis juridique.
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

## Schéma (migrations `supabase/migrations/20261208090000…099900`)

| Fichier | Contenu |
| --- | --- |
| `…090000_schema` | Tables, contraintes, index. `settings` (une ligne), `questions`, `promos`, `profiles`, `invites`, `memberships`, `invite_unlocks`, `relations`, `blocks`, `poll_sessions`, `session_items`, `votes`, `flames`, `draw_counts`, `reports`, `events`, `activity_days`, `push_subscriptions`, `push_log`, `rate_limits`, `forbidden_names`, `staff` |
| `…090100_rls` | RLS partout, refus par défaut ; `anon` n'a aucun accès ; `authenticated` lit son profil, sa promo (colonnes non sensibles), ses flammes livrées **sans** `vote_id`, ses séances ; aucune écriture |
| `…090200_fn_core` | Utilitaires : erreurs, semaine (lundi 00:00 UTC), codes courts, périmètre de promo, ouverture, limites de débit, événements, `fl_touch` (activité + `return_d7`) |
| `…090300_fn_players` | Aperçu de promo, inscription, `Me`, modification, lien personnel, photo |
| `…090400_fn_polls` | Tirage de 4 prénoms, séances de 12, pause, déblocage par invitation, réponses |
| `…090500_fn_flames` | Flammes (livraison par lots, indice), classement hebdomadaire, données des cartes |
| `…090600_fn_moderation` | Signalements, retrait automatique à 3, blocages, résolution |
| `…090700_fn_admin` | Questions, promos, ambassadeur, liens, réglages, mots interdits, KPI |
| `…090800_fn_push` | Abonnements, plan d'envoi, réservation atomique (plafond 2/jour), entretien |
| `…090900_storage` | Bucket privé `avatars` (300 Ko, jpeg/png/webp) + politique restrictive |
| `…090950_seed_forbidden_names` | Mots interdits de départ pour les prénoms |
| `…099900_hardening` | `fl_*` appelables par `service_role` uniquement. **À relancer après toute migration qui ajoute une fonction `fl_*`.** |

Suppression de compte : `fl_delete_account` + cascade sur toutes les tables du joueur. Les **votes** gardent `voter_id = NULL` (le compliment reste chez son destinataire, sans aucun lien vers la personne partie) ; photos supprimées du stockage d'abord ; compte d'authentification supprimé ensuite ; cookie `fl_vid` effacé.

## Règles métier et où elles vivent

| Règle (SPEC) | Implémentation |
| --- | --- |
| Tirage de 4 prénoms | `fl_draw` : exclut soi-même, retirés, bloqués (dans les deux sens), « je ne connais pas », masqués ; respecte l'audience de la question (`all`/`boys`/`girls`) |
| Équité | Places réservées aux membres sous `min_draws_per_week` (8) d'après `draw_counts` ; poids ×4 « je connais », ×3 lien personnel du votant (ou de celui qui l'a invité), ×0,05 prénoms déjà proposés dans la séance |
| Séance de 12, pause d'1 h | `fl_session_state` / `fl_session_answer` ; `questions_per_session`, `pause_minutes` réglables |
| Mélanger : une fois par question ; passer : illimité | `session_items.shuffled` → `409 shuffle_used` ; `skip` sans limite |
| Déblocage par invitation | Un inscrit venu par le lien personnel du joueur débloque aussitôt la séance suivante (`invite_unlocks`) |
| Seuil d'ouverture 20 | `fl_refresh_open` (par promo, `open_threshold` propre ou réglage global) ; une promo ouverte le reste ; sous le seuil : `Session.status = "locked"`. Après 7 jours sous le seuil : `PromoPublic.suggestWiden` (élargir à la filière / l'établissement, `promos.scope`, décision admin) |
| Périmètre de tirage symétrique | Deux promos se voient seulement si **les deux** ont accepté l'élargissement |
| Flammes par lots | `fl_flame_deliver_at` : délai entre `flame_delivery_delay_hours_min/max` (2–6 h), arrondi sur une grille (`flame_batch_minutes`, 60). Visibilité = `deliver_at <= now()` calculée **à la lecture** : aucun cron nécessaire |
| Indice sur le votant | Calculé à la lecture : « Une fille de L3 Droit » seulement si ≥ 10 membres du même genre dans la promo ; sinon « Quelqu'un de ta promo ». Option `hint_requires_notifications` (`hintLocked`) |
| Classement hebdomadaire top 3 par question | `fl_leaderboard`, semaine = lundi 00:00 UTC (= Abidjan) ; les votes d'un compte de moins de 48 h (`new_account_vote_delay_hours`) sont enregistrés mais **hors classement** (`votes.ranked = false`) |
| 3 signalements distincts = retrait | `fl_report` : retrait automatique de la promo (statut `removed`), l'ambassadeur ou l'admin confirme ou rétablit (`fl_admin_resolve_report`). « Réclamer son nom » ne retire personne |
| Un compte par navigateur | Cookie visiteur `fl_vid` (posé à la lecture du lien, lié au profil à l'inscription) → `409 conflict`. **Contournable** en vidant les cookies : dissuasion, pas une garantie |
| Filtre de prénoms | `src/lib/server/names.ts` : accents, casse, séparateurs, chiffres (leet), lettres répétées. Mots de 6 lettres et plus refusés aussi à l'intérieur d'un mot ; les plus courts seulement s'ils sont seuls. Liste en base, complétée par l'admin |
| Entonnoir et KPI | `events` (+ `fl_admin_kpis`) : les 6 indicateurs, l'entonnoir, les tailles d'échantillon. `invite_click` posé par le serveur à la lecture du lien (pas pour `?preview=1` ni pour les robots d'aperçu) ; `return_d7` calculé par le serveur à la première activité à partir du 7e jour |
| Admin | `ADMIN_EMAILS` **et** identité Google liée, vérifiée en mode strict (`auth.getUser()`), jamais sur le seul e-mail d'un jeton |
| Ambassadeur | Rôle de membre : voit sa promo (membres, signalements, lien) et traite ses signalements ; ne peut pas faire pivoter le lien ni nommer un autre ambassadeur |

## Photos

* Validation sur les **octets** (jamais le type déclaré) : JPEG/PNG/WebP, 300 Ko maximum, 64–1024 px, quasi carrée ; WebP animé refusé ; EXIF/GPS/XMP/IPTC/commentaires **retirés** des JPEG.
* Bucket **privé** `avatars`, accès réservé au serveur. Les joueurs reçoivent `/api/photos/{userId}?v={version}` (cookies de session, `Cache-Control: private`, `nosniff`, CSP restrictive), servie seulement aux membres du périmètre de la personne et à l'admin.
* `photo_status` : `none`, `unchecked`, `approved`, `rejected`, `removed` (masquée par un modérateur : plus servie). Voir « bloquant » ci-dessus.
* Seules les métadonnées des JPEG sont retirées par le serveur ; les PNG et WebP sont stockés tels quels. Le front recadre et ré-encode la photo avant l'envoi (canvas, `src/lib/ui/image.ts`), ce qui supprime déjà les métadonnées ; le serveur ne s'y fie pas pour les JPEG.

## Notifications push

* Abonnements : `PUT/DELETE /api/me/push-subscription` (5 appareils maximum par joueur). Seuls les services push des navigateurs sont acceptés (FCM, Mozilla, Apple, Windows ; ajouter d'autres hôtes avec `PUSH_EXTRA_HOSTS`) : le serveur ne poste jamais vers une adresse choisie par un client (anti-SSRF).
* Messages autorisés uniquement (`src/lib/server/push-messages.ts`), toujours signés « Flamme », texte construit côté serveur à partir du type :
  `welcome`, `session_ready` (« Nouvelle session disponible »), `promo_new_members` (« Ta promo a N nouveaux inscrits »), `weekly_leaderboard` (« Le classement de la semaine est sorti »), `flame_delivered` (« Tu as reçu une nouvelle flamme »).
* **2 par jour maximum** par joueur (réservation atomique `fl_push_reserve`, même avec plusieurs instances), 3 h d'écart minimum, jamais entre 22 h et 7 h (UTC), jamais deux fois le même événement (`tag`), jamais un message périmé (> 24 h).
* Sans clés VAPID : le dispatcher fait l'entretien mais **ne réserve et n'envoie rien**.
* Dispatcher : `GET|POST /api/cron/dispatch`, `Authorization: Bearer ${CRON_SECRET}` (comparaison à temps constant ; 401 si le secret n'est pas configuré). Deux déclencheurs :
  1. `supabase/cron/dispatch.sql` (pg_cron + pg_net, **toutes les 15 min**) : à exécuter à la main une fois (adresse du site et secret rangés dans Vault) ;
  2. `vercel.json` : une fois par jour à 17 h UTC (plan Hobby : filet de sécurité). Vercel envoie `Authorization: Bearer ${CRON_SECRET}` si la variable `CRON_SECRET` est définie sur le projet.
* La visibilité des flammes ne dépend d'**aucun** cron : seules les notifications en dépendent.

## Cartes de partage

`GET /api/share/flame/{id}` et `GET /api/share/promo-counter` : `ImageResponse` 1080×1920, PNG, `Cache-Control: private, max-age=300`, `nosniff`, 40 appels/min.
La flamme n'est rendue que pour son destinataire ; la carte ne contient jamais le nom du votant. Le rendu utilise les composants du front (`src/lib/share-card/`) avec ses polices ; en cas d'échec il retombe sur un rendu provisoire (`src/lib/server/share-card-fallback.tsx`) et journalise l'erreur.

## Limites de débit (compteurs en base, partagés entre instances ; IP hachée avec `RATE_LIMIT_SALT`)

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

Les valeurs de `CRON_SECRET` et des clés VAPID qui contiennent « placeholder » sont traitées comme non configurées (dispatcher refusé, push désactivé).

## Procédure de mise en ligne (à faire par Alex)

Rien n'a été créé sur un service distant : tout ce qui suit reste à faire.

1. **Projet Supabase** : créer un projet (région à valider avec le juriste, voir plus haut), noter l'URL, la clé publique (anon) et la clé `service_role` (Project Settings > API).
2. **Migrations** : avec la CLI (`supabase link`, puis `supabase db push`) ou en collant les 12 fichiers de `supabase/migrations/` dans l'éditeur SQL, **dans l'ordre**. Ne pas pousser `supabase/seed/dev.sql` (données de démonstration).
3. **Questions** : exécuter `supabase/seed/questions-candidates.sql` (100 questions, **inactives**), les relire dans `docs/QUESTIONS-A-VALIDER.md`, puis les activer depuis `/admin/questions`.
4. **Auth** (Dashboard > Authentication) : activer *Anonymous sign-ins* ; activer *Manual linking* (Sign In / Providers) ; **désactiver** l'inscription par e-mail ; ajouter le fournisseur **Google** (client ID et secret créés dans Google Cloud Console, URI de redirection indiquée par Supabase) ; dans *URL Configuration*, `Site URL` = le domaine du site et `Redirect URLs` = `https://<domaine>/auth/callback`. Le `supabase/config.toml` ne couvre que le local (Google y est désactivé avec des variables factices).
5. **Stockage** : vérifier que le bucket `avatars` existe et est **privé** (créé par la migration `…090900`).
6. **Clés VAPID** : `npx web-push generate-vapid-keys` ; mettre la clé publique dans `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, la privée dans `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:<adresse de contact>`.
7. **Vercel** : importer le projet, renseigner **toutes** les variables du tableau ci-dessus (Production et Preview), générer `CRON_SECRET` (`openssl rand -hex 32`) et `RATE_LIMIT_SALT`, `ADMIN_EMAILS=<ton e-mail Google>`, `NEXT_PUBLIC_SITE_URL=https://<domaine>`, puis déployer.
8. **Cron** : dans l'éditeur SQL de Supabase, activer les extensions `pg_cron` et `pg_net`, puis exécuter `supabase/cron/dispatch.sql` après avoir remplacé les deux valeurs entre chevrons (adresse du site, même `CRON_SECRET`). Vérifier avec les requêtes en bas du fichier. Le cron quotidien de `vercel.json` sert de filet.
9. **Admin** : ouvrir le site, se connecter avec Google (compte Google lié à ta session) avec l'e-mail de `ADMIN_EMAILS` ; créer la première promo (`/admin/promos`), copier son lien, nommer l'ambassadeur quand il s'est inscrit.
10. **Avant d'inviter du monde** : brancher la modération des photos (point bloquant n° 1), faire valider ARTCI et hébergement (n° 2), activer les questions (n° 3), envoyer une notification de test à ton propre téléphone.

## Tests

```bash
npm run test:backend     # tout (≈ 1 minute) : vitest + PGlite, aucune base ni réseau externes
npx vitest run --config tests/backend/vitest.config.ts tests/backend/sql-draw.test.ts   # un seul fichier
npx tsc --noEmit && npx eslint src/app/api src/lib/server
```

Les migrations réelles sont rejouées dans PGlite (Postgres en WebAssembly) avec des rôles `anon`, `authenticated`, `service_role` et des tables `auth.users` / `storage` factices.

* **SQL** (`sql-*.test.ts`) : tirage, équité, exclusions, audience ; séances, pause, déblocage par invitation, mélange, seuil d'ouverture ; flammes par lots, indice ≥ 10, classement et règle des 48 h ; signalements (3 distincts), blocages ; plafond de 2 notifications par jour ; suppression en cascade ; RLS (`anon` et `authenticated` n'accèdent à rien d'interdit, `vote_id` illisible) ; KPI et entonnoir ; questions de départ et données de démonstration.
* **Route Handlers** (`api-*.test.ts`) : les vrais modules de route appelés avec des requêtes `NextRequest`, authentification, stockage, push et modérateur factices : inscription, aperçu d'invitation, `me`, séance et réponses, flammes et cartes de partage (vrai rendu PNG), classement, signalements, blocages, événements, photos (EXIF retiré, accès par promo), suppression de compte, abonnements push (liste blanche anti-SSRF), dispatcher (secret, 2/jour, VAPID absent), administration (accès, questions, promos, ambassadeur, réglages, mots interdits).
* **Unitaires** (`unit.test.ts`) : filtre de prénoms, validation des photos, traduction des erreurs, configuration, cookie visiteur, robots d'aperçu.

**Non vérifié** (aucun service distant, pas de `next build` ni de serveur de développement) : l'exécution réelle de `supabase-js`/`@supabase/ssr` (adaptateurs d'authentification et de stockage), l'envoi réel via `web-push` à de vrais navigateurs, `supabase/cron/dispatch.sql` (pg_cron, pg_net, Vault), la compilation de production Next (typage des routes), les performances sous charge réelle, la configuration Google OAuth.

## Décisions et hypothèses à confirmer

* **Notification « Tu as reçu une nouvelle flamme »** : elle n'est pas dans la liste de la SPEC ; elle découle de « Active les notifs pour savoir quand quelqu'un te choisit ». Désactivable (`pushFlameEnabled`, `/admin/reglages`). À confirmer par Alex.
* **Classement hebdomadaire** : notification envoyée le dimanche à partir de 17 h UTC, seulement s'il y a eu des votes dans la semaine.
* **Heures calmes** 22 h – 7 h UTC (= Abidjan, UTC+0) ; réglables en base (`settings.push_quiet_*`), pas encore dans l'interface admin.
* **Réservation consommée même si l'envoi échoue** : on préfère ne pas relancer que dépasser 2 messages par jour.
* **`receivedAt`** d'une flamme = heure de livraison (pas du vote) : le votant ne peut pas être déduit de l'heure.
* **Flamme de bienvenue** (équipe Flamme) 20 min après l'inscription : désactivable (`welcomeFlameEnabled`) ; question technique `is_system`, jamais tirée.
* **Votes d'un joueur supprimé** : conservés sans votant (le destinataire garde son compliment). À valider avec le juriste (finalité, durée).
* **Un navigateur = un compte** : conflit renvoyé en `409 conflict` (le contrat n'a pas de code dédié).
* **Admin sans profil joueur** : `GET /api/me` renvoie un `Me` synthétique (`isAdmin: true`) ; un joueur sans promo reçoit `404 not_found`.
* **Filtre de prénoms** : la lettre « v » n'est pas lue comme un « u » (« Pvte » passe) ; l'admin complète la liste, ou on étend la table de substitution. Le filtre ne remplace pas la modération humaine.
* **Google désactivé dans `config.toml`** (local) : identifiants à fournir en production via le tableau de bord.
* **Polices des cartes** : le front écrit des chemins littéraux ; si le déploiement Vercel ne les embarque pas, ajouter `outputFileTracingIncludes` dans `next.config.ts` (zone du front).
* **KPI** (voir en-tête de `fl_admin_kpis`) : *partageurs* = parmi les inscrits de la fenêtre, part ayant partagé ≥ 1 carte ; *nouveaux par lien partagé* = part des inscriptions venues par le lien personnel d'un joueur ; *coefficient viral* = ces inscriptions ÷ nombre total de joueurs ; *rétention J7* = parmi les inscrits d'il y a au moins 7 jours, part revenue à partir du 7e jour ; *médiane clic → premier vote* sur les joueurs dont le clic est connu. Les tailles d'échantillon sont dans `sampleSizes` : sur un pilote de quelques dizaines de joueurs, ces taux bougent beaucoup.
* **URL des notifications** : `/flammes`, `/sondage`, `/classement` (chemins du front, codés en dur dans `push-messages.ts`).

## Ajouts au contrat (tous additifs, détaillés dans le Changelog de `CONTRACT.md`)

`Me.membershipStatus?`, extras optionnels de `AdminSettings`, `Kpis.sampleSizes?`, `AdminMember.status?`, action `remove_photo`, `GET /api/photos/{userId}?v=`, `rotate` sur `invite-link`, `POST /api/join` en `201`, `GET /api/me` en `404` sans profil, forme de `POST /api/admin/forbidden-names` (`{ word }` → objet, `{ words }` → tableau), ouverture de `GET /api/admin/promos`, `…/members`, `…/reports` à l'ambassadeur (sa promo), route interne `/api/cron/dispatch`.
