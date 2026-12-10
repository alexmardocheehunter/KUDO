# KUDO — hand-off des agents

## DB (Database & Security)

> Section tenue à jour par l'agent DB. État réel uniquement : ce qui est dit « passé » a été lancé, avec le résultat indiqué. Aucun commit, aucun build, aucun smoke.

### Avancement
- [x] 1. `docs/DB-CONTRACT.md` : signatures finales (v1) + §6 revue RLS table par table, §7 audit d'anonymat des JSON, §8 garde du seed.
- [x] 2. F2 privilèges : `…090000_hardening_defaults.sql` + `…999900_hardening_final.sql` (dernier fichier, rejoue le durcissement). `sql-privileges.test.ts` (14).
- [x] 3. F1 quarantaine / éligibilité 48 h / plafond 3 par 24 h / journal admin : `…090100`, `…090200`, `…090300`. `sql-quarantine.test.ts` (23) + `sql-moderation.test.ts` adapté (12).
- [x] 4. F3 crédits supprimés, règle 48 h et classement retirés, genre nullable, audience ignorée, Kudo sans indice : `…090400`. `sql-attribution.test.ts` (matrice 9 et 16).
- [x] 5. attribution / KPI croissance / rétention : `…090400` (hooks) + `…090500`. `sql-attribution.test.ts` (14), `sql-kpis.test.ts` (9).
- [x] 6. push « Nouveau Kudo » : `…090600`. `sql-push.test.ts` (24, matrice 12 et 13).
- [x] 7. `supabase/config.toml` (captcha Turnstile + limite anonyme NAT), garde `supabase/seed/dev.sql`, bucket `avatars` privé (vérifié, déjà privé depuis `…090900_storage.sql`), revue RLS (`sql-rls-review.test.ts`, 10), anonymat (`sql-anonymity.test.ts`, 9).

### Failles reproduites avant correctif, puis inversées en test
- **F1** : 3 faux comptes récents mettaient 6 victimes sur 6 hors jeu (retrait automatique). Maintenant : 0 victime ; les signalements de comptes < 48 h sont enregistrés mais ne comptent pas ; plafond de 3 signalements par 24 h ; quarantaine de 24 h (jamais de suppression) ; décisions admin seul et journalisées (`sql-quarantine.test.ts`, matrice 1 à 6).
- **F2** : une fonction `SECURITY DEFINER` créée après les migrations était exécutable par `anon` et `authenticated`. Maintenant : privilèges par défaut révoqués pour `postgres`, `supabase_admin` et le rôle courant ; `search_path` figé partout ; le test échoue sinon (`sql-privileges.test.ts`, matrice 7 et 8).
- **F3** : 5 faux comptes inscrits par mon lien = 5 crédits non consommés, la pause se contournait. Maintenant : aucun crédit (plus de lecture ni d'écriture de `invite_unlocks`), 10 filleuls (dont 4 qualifiés) ne lèvent jamais la pause (`sql-session`, `sql-attribution`, matrice 9 et 16).

### Migrations ajoutées (toutes additives, aucune colonne ni table supprimée, chacune finit par `app_private.fl_harden_functions()`)
| Fichier | Rôle |
|---|---|
| `20261210090000_hardening_defaults` | aide `app_private.fl_harden_functions()` ; privilèges par défaut des fonctions (postgres, supabase_admin, rôle courant) |
| `20261210090100_schema_additions` | `quarantined_until`, `reports.eligible` + unicité (reporter, cible), `admin_audit_log` (ajout seul), colonnes `events.link_kind` / `referrer_id` + événements v2, `profiles.gender` nullable (lecture client révoquée), `votes.ranked` par défaut vrai, `push_log` kind `new_kudo` |
| `20261210090200_fn_quarantine_audit` | `fl_audit`, `fl_admin_audit_list`, `fl_quarantine_expire`, `fl_active_membership` (levée paresseuse), `fl_report`, `fl_admin_reports`, `fl_admin_resolve_report` (actions `dismiss` / `remove_member` / `restore_member`, `remove_photo` supprimé) |
| `20261210090300_fn_admin_audit` | fonctions `fl_admin_*` avec `p_actor` (défaut null) + journal ; anciennes surcharges supprimées |
| `20261210090400_fn_players_polls` | `fl_join` (genre facultatif, attribution), jetons personnels de 14 caractères, sessions sans crédit, `fl_get_me` (`membershipStatus`, `quarantinedUntil`), `fl_get_flames` sans indice, `fl_leaderboard` et `fl_hint_text` supprimés |
| `20261210090500_fn_growth_kpis` | `fl_record_event` à 6 arguments, `fl_promo_by_invite` + `linkKind` + `referral_visit`, `fl_admin_kpis` : `growth`, `retention`, tunnel avec les 5 événements v2 |
| `20261210090600_fn_push_kudo` | `fl_push_is_quiet`, `fl_push_plan` / `fl_push_reserve` (`Africa/Abidjan`, `new_kudo` à un envoi par lot, membres actifs), `fl_housekeeping` lève les quarantaines |
| `20261210999900_hardening_final` | dernier fichier : rejoue le durcissement (testé : doit rester le dernier) |
Autres fichiers : `supabase/config.toml`, `supabase/seed/dev.sql` (garde + genre nul), `supabase/cron/dispatch.sql` (commentaires), `tests/backend/helpers/{stub.sql,seed.ts}` (rôle `supabase_admin`, ancienneté d'un compte via `auth.users.created_at`).

### Tests ajoutés
`sql-quarantine` (23), `sql-attribution` (14), `sql-anonymity` (9), `sql-rls-review` (10), `sql-privileges` (14), + tests ajoutés dans `sql-push` (9 de plus, matrice 12 et 13), `seed` (3 tests de garde), `spec-audit` (4 tests sur `config.toml`).

### Tests adaptés (comportement volontairement supprimé) — journal
| Fichier | Test | Pourquoi / par quoi remplacé |
|---|---|---|
| sql-moderation | retrait automatique à 3 signalements ; ambassadeur peut signaler/résoudre ; rejet admin | F1 : plus de retrait automatique (quarantaine 24 h) ; signalements admin seul ; un rejet lève la quarantaine |
| sql-flames | « indice sur le votant (règle des 10) » (4 tests) | plus aucun indice : remplacés par « anonymat total des Kudos » (3 tests) |
| sql-flames | flamme de bienvenue : `hint` | le Kudo n'a plus de `hint` ; on vérifie `kind = 'welcome'` |
| sql-flames | « classement hebdomadaire » (5 tests) | `fl_leaderboard` supprimé : 2 tests (fonctions absentes ; vote d'un compte < 48 h compté) |
| sql-session | déblocage de la pause par inscription via mon lien | F3 : inversé (aucun crédit) |
| sql-session | `/^[a-z0-9]{7}$/` sur le code de pause | jeton personnel de 14 caractères |
| sql-session | question « filles » servie seulement si 4 filles | audience ignorée |
| sql-draw | filtre d'audience garçons/filles | audience ignorée : les deux genres sont tirés |
| sql-push | `flame_delivered` (3 tests), `weekly_leaderboard` (réservation, annonce du dimanche) | catégorie `new_kudo` ; classement supprimé |
| sql-kpis | liste exacte des clés du tunnel | le tunnel ventile aussi les 5 événements v2 |
| spec-audit | colonnes d'e-mail interdites | `admin_audit_log.actor_email` (e-mail d'admin) autorisé, comme `staff.email` |
| seed | `dev.sql` | exige l'accord explicite (`kudo.allow_demo_seed`) ou le secret JWT local ; base vierge pour le test de peuplement |

### Commandes lancées et résultats réels (2026-12-09)
- Baseline avant modifications : 10 fichiers, **107 tests passés**.
- `npx vitest run --config tests/backend/vitest.config.ts` (toute la suite backend, API de BACK incluse) : **32 fichiers, 341 passés, 1 échec** (122 s). L'échec est hors de mon périmètre (voir « Points ouverts » n° 1).
- Fichiers de mon périmètre (`sql-*`, `migrations`, `seed`, `spec-audit`) : 188 tests, tous passés dans ce même lancement.
- `npx tsc --noEmit` : aucune erreur. `npx eslint tests/backend/sql-*.test.ts tests/backend/seed.test.ts tests/backend/spec-audit.test.ts tests/backend/helpers` : aucune erreur, aucun avertissement.

### Points ouverts (non vérifiés ou à décider)
1. **1 test rouge chez BACK** : `tests/backend/api-attribution.test.ts:181` attend `funnel.share_intent = avant + 3` pour une personne qui clique 3 fois ; le tunnel compte des **personnes distinctes** (règle existante, testée dans `sql-kpis`), donc `+ 1`. Le nombre brut de clics est bien `growth.shareIntents` (+ 3, vérifié). Correction côté BACK : attendre `+ 1` sur le tunnel.
2. **Aucune vérification contre un vrai Postgres Supabase** (ni `supabase start`, ni projet hébergé) : tout est vérifié sous PGlite avec un stub de rôles. Sur l'hébergé, les privilèges par défaut du rôle `supabase_admin` ne sont peut-être pas modifiables par `postgres` (le bloc est protégé par `exception when insufficient_privilege`) : une fonction créée plus tard depuis le tableau de bord par ce rôle n'est couverte que par `fl_harden_functions()` rejoué à la prochaine migration. Le test de privilèges le détecte en local seulement.
3. **Garde de `dev.sql`** : repose sur `app.settings.jwt_secret` = secret JWT public de la pile locale ; je n'ai pas pu confirmer cette valeur sur un vrai `supabase start`. Repli documenté : `set kudo.allow_demo_seed = 'on'`. Le fichier refuse aussi toute base avec compte non anonyme ou promo réelle.
4. **`config.toml`** : captcha Turnstile déclaré mais `enabled = false` en local ; en production, il se règle dans le tableau de bord (la section `[auth]` n'est pas poussée). Limite de connexions anonymes par IP fixée à 300 par heure : valeur arbitraire à valider selon la taille des campus.
5. **Qualification d'un parrainage** : exige un `visitor_id` non nul ; si le parrain est en quarantaine ou retiré au moment où le filleul termine sa première session, elle n'est jamais réévaluée (l'événement `session_completed` est unique par joueur).
6. **Suppression de compte** : les événements du compte supprimé suivent le profil (clé étrangère en cascade), donc les KPI historiques peuvent baisser.
7. **Après une quarantaine échue**, seul un NOUVEAU signalement éligible d'un autre compte en relance une (rejouer un signalement existant ne fait rien) ; le dossier reste ouvert pour l'admin.
8. `profiles.created_at` reste lisible par les camarades actifs ; `fl_flame_card_data` renvoie encore `flameCount` (à ne pas afficher publiquement).
9. Tests de notification sur appareils (iOS PWA, Android Chrome) : non exécutables ici.

## BACK (Backend & Growth)

> Section tenue à jour par l'agent BACK après chaque bloc. État réel uniquement (ce qui a été lancé et son résultat). Dernière mise à jour : fin du lot BACK (étapes 1 à 3).

### Avancement
- [x] 1. Contrat v2 (`src/lib/contracts/{types,schemas}.ts`, `docs/CONTRACT.md` + une ligne de Changelog par retrait / ajout) ; `/api/leaderboard` supprimé ; `PHOTOS_ENABLED` absent = `410 { "error": "photos_disabled" }` (5 routes photo) ; `photoUrl` toujours `null` ; genre, indices, crédits, règle des 48 h (réglages) retirés.
- [x] 2. Push « Kudo » (une catégorie `new_kudo`, texte générique, un envoi par lot) ; garde démo (`demo2026` → 404 si `VERCEL_ENV=production`) ; en-têtes de sécurité (`next.config.ts`) ; `.env.example` documenté sans secret.
- [x] 3. Quarantaine (`/api/reports` toujours 204, 429 au plafond), `/api/admin/reports` + `/resolve` admin seulement, `GET /api/admin/audit`, KPI `growth` / `retention`, attribution (visite / inscription / activation, deux liens), `/api/events` (`share_intent`, événements serveur refusés), dispatcher (un message par joueur et par passage, tag de lot), callback Google serveur (même compte garanti), `scripts/smoke.mjs`, `docs/BACKEND.md` (section « KUDO v2 », étapes manuelles, checklist iPhone / Android) et `docs/CONTRACT.md`.
- [x] 4. Tests API : existants adaptés (journal ci-dessous), matrice 10, 11, 12–13, 14 + test « scan » + tests photos 410, garde démo, callback Google, en-têtes.

### Fichiers (mon périmètre)
- Contrat : `src/lib/contracts/types.ts`, `src/lib/contracts/schemas.ts`.
- Serveur : `src/lib/server/{config,schemas,mappers,service,http,db,push-messages,dispatch,share-card,share-card-fallback}.ts(x)` ; nouveau `src/lib/server/auth-callback.ts`.
- Routes : `src/app/api/{join,events,reports,session,session/answer,me/photo,photos/[userId],promos/by-invite/[code]}/route.ts`, `src/app/api/admin/{reports,reports/[id]/resolve,settings,questions,questions/[id],promos,promos/[id],promos/[id]/ambassador,promos/[id]/members,photos,photos/[userId]/review}/route.ts`, **nouveau** `src/app/api/admin/audit/route.ts`, **supprimé** `src/app/api/leaderboard/route.ts`, **nouveau** `src/app/auth/callback/route.ts` (remplace `page.tsx`, supprimée).
- Config : `next.config.ts` (en-têtes), `.env.example`, `scripts/smoke.mjs`, `docs/BACKEND.md`, `docs/CONTRACT.md`.
- Tests : nouveaux `unit-security-headers`, `api-attribution`, `api-anonymity-scan`, `api-auth-callback`, `api-photos-disabled`, `api-demo-guard` ; adaptés `api-admin`, `api-admin-photos`, `api-flames`, `api-join`, `api-me`, `api-moderation`, `api-push`, `api-session`, `contract-conformance`, `smoke-script`, `seed` (assertion d'audience, demande de l'orchestrateur). Aucun fichier `supabase/**` ni helper `tests/backend/helpers/**` touché.

### Décisions
- Réponses joueur par **liste blanche** (mappers) : `gender`, `hint`, `vote_id`, `voterId` ne sont jamais recopiés d'une ligne SQL. Test « scan » : parcourt plus de 60 réponses (joueur, erreurs, quarantaine, admin, notification, carte) et échoue si une clé interdite apparaît, plus une vérification par valeur (aucun identifiant ni prénom de votant chez le destinataire).
- `POST /api/reports` ne relaie jamais le JSON de `fl_report` (il révélerait si le signalement a compté) : `204` toujours, mêmes en-têtes (testé).
- Les anciens clients ne sont pas cassés : `gender` (join) et `audience` (questions) sont **ignorés** (pas de 422), jamais stockés ni renvoyés ; `share_clicked` est enregistré comme `share_intent`.
- `POST /api/events` : liste blanche client (`install_*`, `notif_*`, `share_intent`, `share_clicked`, `share_completed`, `account_secured`) ; `join`, `first_vote`, `invite_click`, `referral_visit`, `signup_attributed`, `session_completed`, `referral_qualified`, `return_d7` → `422`. Limite : `share_completed` / `account_secured` restent déclaratifs (un navigateur ne peut pas prouver une diffusion).
- Attribution : la base écrit elle-même `referral_visit` (via `fl_promo_by_invite`) et `signup_attributed` / `referral_qualified` ; la route ne retourne pas `linkKind`. Le cookie visiteur `fl_vid` est émis par `by-invite` ou, à défaut, à l'inscription.
- KPI : `funnel` complet (16 clés) : valeur de la base sinon déduite de `growth` ; `session_completed` = 0 tant que la base ne le ventile pas (voir points ouverts).
- Photos 410 **avant** l'authentification (aucune fuite sur l'identité ou les droits) ; corps `{ "error": "photos_disabled" }` volontairement différent d'`ApiErrorBody` (consigne de l'orchestrateur).
- Callback Google : Route Handler serveur ; le client Supabase est injecté (testable sans réseau) ; erreurs en codes courts (`?auth_error=`), jamais le message brut du fournisseur ; `next` limité aux chemins internes (pas de redirection ouverte) ; si l'échange remplaçait un compte joueur par un autre (hors cible `/admin`), la session précédente est restaurée.
- CSP statique avec `script-src 'unsafe-inline'` : un CSP à nonce rendrait toutes les pages dynamiques (incompatible avec le rendu statique / `cacheComponents`). Compromis documenté dans `docs/BACKEND.md`.

### Tests adaptés (comportement volontairement supprimé) — journal
| Fichier | Test | Pourquoi / par quoi remplacé |
|---|---|---|
| seed | garçons / filles > 3 par audience | les 100 questions sont toutes « Tous » (demande de l'orchestrateur) : assertion inversée |
| api-admin | KPI : entonnoir de 11 clés | 16 événements (v2) + forme `growth` / `retention` vérifiée |
| api-admin | questions : `audience: "boys"` créée / modifiée | genre supprimé : `audience` ignorée à la création, `PATCH { audience }` seul = 422 (corps vide) ; pas de propriété `audience` en sortie |
| api-admin | réglages : `minHintGroupSize`, `hintRequiresNotifications`, `newAccountVoteDelayHours` | retirés : on vérifie leur absence ; les écrire seul = 422 |
| api-admin-photos, api-me | tests des photos | exécutés avec `PHOTOS_ENABLED=true` (code conservé derrière le drapeau) ; comportement par défaut = nouveau `api-photos-disabled` ; `flame_delivered` → `new_kudo` dans le test des heures calmes |
| api-flames | « indice générique tant que < 10 personnes du genre du votant » | indices supprimés : remplacé par « aucun indice, quel que soit la taille de la promo » ; `hintLocked` retiré de la forme attendue |
| api-flames | `GET /api/leaderboard` | classement supprimé : remplacé par « la route n'existe plus » |
| api-join | `gender` dans le corps, `gender: "x"` = 422, `Me.gender` | genre supprimé : corps sans genre ; un `gender` envoyé est ignoré (test dédié) |
| api-moderation | « 3 signalements retirent la personne (`removed`) » | quarantaine de 24 h sans suppression, 5 tests ajoutés (éligibilité 48 h, réponse identique, plafond 3/24 h, expiration, lecture des Kudos) |
| api-moderation | événements : `invite_click`, `return_d7` refusés ; `share_clicked` compté | liste étendue des événements serveur ; `share_clicked` stocké `share_intent` |
| api-moderation | « l'ambassadeur ne traite que sa promo » (signalements) | l'ambassadeur n'a plus accès aux signalements : `403` sur liste et décision |
| api-push | « signé Flamme », « Tu as reçu une nouvelle flamme », classement | signé « Kudo », « Nouveau Kudo », catégories v2, `weekly_leaderboard` ignoré ; tag de lot |
| api-session | « une invitation acceptée par le lien personnel débloque la session suivante » | crédits supprimés : inversé (matrice 9), 6 inscriptions ne débloquent rien, la pause finit à l'horloge |
| contract-conformance | flammes avec indice, classement, `remove_photo`, `join`/`first_vote` côté client, membre `removed` | adapté à la v2 (Kudos sans indice, quarantaine, événements client, audit couvert dans le registre) ; photos testées avec le drapeau |
| smoke-script | 12 étapes, classement, `gender` | 14 étapes : en-têtes, classement 404, photos 410, sans genre ; double local sert `/` avec les en-têtes de `next.config.ts` |

### Commandes lancées et résultats RÉELS (fin du lot)
- `npx vitest run --config tests/backend/vitest.config.ts tests/backend/api-*.test.ts tests/backend/unit*.test.ts tests/backend/contract-conformance.test.ts tests/backend/smoke-script.test.ts` : **17 fichiers, 154 tests passés, 0 échec** (≈ 69 s).
- `npx vitest run --config tests/contract/vitest.config.ts` : 1 fichier, **2 tests passés**.
- `npx tsc --noEmit` : **aucune erreur** (projet entier, front compris).
- `npx eslint src/lib/server src/app/api src/app/auth src/lib/contracts next.config.ts scripts tests/backend/api-*.test.ts tests/backend/unit*.test.ts tests/backend/contract-conformance.test.ts tests/backend/smoke-script.test.ts` : **0 problème**.
- Pas lancés (réservés à l'orchestrateur / QA ou hors périmètre) : `npm run build`, `npm run smoke` réel, suites `sql-*` de l'agent DB.
- Remarque : le test `api-push › contrat DB §4` a échoué tant que la migration `20261210090600_fn_push_kudo.sql` n'existait pas ; il passe depuis qu'elle est livrée (il détecte un écart du plan push avec `docs/DB-CONTRACT.md` §4).

### Points ouverts
1. **DB** : `fl_admin_kpis.funnel` ne ventile pas les 5 événements v2 ; `session_completed` reste à 0 dans `Kpis.funnel` (les 4 autres sont déduits de `growth`). Demande : les ajouter à `funnel`, ma route les prendra automatiquement.
2. **DB** : `fl_admin_resolve_report` accepte encore `remove_photo` en SQL (l'API le refuse en `422`, contrat v2).
3. **Non vérifiable ici** : vrai Supabase Auth (`linkIdentity`, `exchangeCodeForSession`, captcha Turnstile), vrai Web Push (FCM / APNs), en-têtes réellement servis par Vercel, PWA iOS : voir la checklist manuelle (iPhone installé, Android Chrome) dans `docs/BACKEND.md`.
4. **Limite connue** : le cookie visiteur identifie un navigateur ; vider les cookies permet de faire qualifier plusieurs faux comptes (protection de fond = captcha Turnstile + règle « 1re session terminée »). À surveiller dans `growth.activationRate`.
5. `share_completed` / `account_secured` restent des événements déclaratifs.

### Variables d'environnement requises (aucune valeur dans le dépôt ; voir `.env.example`)
`NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (serveur seul), `ADMIN_EMAILS`, `CRON_SECRET`, `RATE_LIMIT_SALT`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` + `VAPID_SUBJECT`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (recommandée). Optionnelles : `PHOTOS_ENABLED` (absent = photos désactivées), `SINGLE_ACCOUNT_PER_BROWSER`, `PUSH_EXTRA_HOSTS`. Posée par Vercel : `VERCEL_ENV` (garde démo).

### Demandes au FRONT (conséquences du contrat v2, voir Changelog de `docs/CONTRACT.md`)
- Types retirés : `Gender`, `QuestionAudience`, `LeaderboardEntry/Response`, `Flame.hint/hintLocked`, `Me.gender`, `AdminQuestion.audience`, `AdminSettings.{minHintGroupSize,hintRequiresNotifications,newAccountVoteDelayHours}`, action `remove_photo`.
- `POST /api/events` n'accepte plus `join`/`first_vote` (écrits par le serveur) ni les événements d'attribution ; utiliser `share_intent` (l'ancien `share_clicked` reste accepté).
- **`/auth/callback` est maintenant un Route Handler serveur** (la page cliente `src/app/auth/callback/page.tsx` est supprimée) : il redirige en `303` vers `?next=` ; en cas d'échec, l'URL de retour porte `?auth_error=<code>` (`identity_already_exists`, `access_denied`, `oauth_error`, `missing_code`, `exchange_failed`, `session_mismatch`). Le front doit lire ce paramètre au retour (Réglages) pour afficher un message explicite et ne jamais annoncer un succès à tort.
- Photos : les routes répondent `410 { "error": "photos_disabled" }` (corps ≠ `ApiErrorBody`) ; `photoUrl` est toujours `null`.
- Signalements et journal admin : `403` pour l'ambassadeur (masquer l'onglet signalements / journal pour ce rôle) ; `GET /api/admin/audit?limit=&before=` (curseur sur `id`).

## FRONT (Produit & Frontend)

> Section tenue à jour par l'agent FRONT. État réel uniquement (aucun build, aucun smoke, aucun commit lancés par FRONT). Dernière mise à jour : fin du lot FRONT (blocs 1 à 6), après la publication du contrat v2 final par BACK.

### Avancement
- [x] 1. Rebrand « Kudo » : titre, métadonnées / OpenGraph (`/j/[code]`, titre `absolute`), manifeste PWA, `offline.html`, `sw.js` (version `v3` : notification signée « Kudo », corps générique « Tu as un nouveau Kudo. », URL limitée à `/flammes`, `/sondage`, `/reglages`), textes d'interface, admin, pages légales (bandeau « à valider juridiquement » conservé, **aucune affirmation de conformité ARTCI**), cartes de partage (signature « Kudo », aucun compteur de Kudos). « Communauté » partout à l'écran. Thème clair beige par défaut et jaune secondaire inchangés. Noms techniques (flames, `fl_`, clés, cookies, routes `/flammes`) inchangés.
- [x] 2. Inscription : prénom + case obligatoire « J'ai 18 ans ou plus » (ni genre, ni surnom, ni photo). Widget Cloudflare Turnstile seulement si `NEXT_PUBLIC_TURNSTILE_SITE_KEY` est défini, jeton à usage unique, puis `signInAnonymously({ options: { captchaToken } })` ; pas de mot de passe. « Sécuriser mon compte » : Google `linkIdentity` sur le même compte (« tes Kudos et tes votes sont conservés »).
- [x] 3. Retraits : classement (écran, onglet, route), indices, photos (envoi, recadrage, onglet admin, `lib/ui/image.ts`), crédit / déblocage par invitation (l'invitation ne promet plus rien), affichage public des votes reçus. Pause = compte à rebours d'affichage de 60 minutes à partir de `resumeAt` (le serveur décide).
- [x] 4. États « en vérification pendant 24 h » (neutre, Kudos lisibles) et « retiré » (écran Sondage + bandeau neutre ailleurs) ; le front n'appelle plus `/api/session` si le membre n'est pas actif. Fenêtre d'activation « Nouveau Kudo » (facultatif, 2 par jour au maximum, silence 22 h à 7 h heure d'Abidjan, désactivable dans Réglages) ; bandeau facultatif et fermable.
- [x] 5. Retour Google (message de BACK : `/auth/callback` est maintenant un Route Handler serveur) : `?auth_error=<code>` lu une fois, adresse nettoyée, message clair en français (Réglages et toutes les routes de l'app, accueil, connexion admin) ; code inconnu = message générique (jamais de texte de l'adresse). Réussite : aucun marqueur côté serveur, donc drapeau local « rattachement en cours » + confirmation (toast et `account_secured`) seulement si `Me.isAnonymous` est devenu faux. Ancien composant `AuthCallback.tsx` et `completeAuthCallback` supprimés.
- [x] 6. Admin : signalements réservés à l'administrateur (décisions `dismiss`, `restore_member`, `remove_member` avec confirmation de retrait), nouvel écran « Journal » (`GET /api/admin/audit`, curseur `before`, lecture seule), tableau de bord avec croissance et rétention (D7 strict, D7 à D13, tailles d'échantillon), entonnoir v2, onglet Photos retiré, questions sans public cible, ambassadeur limité à « Ma communauté ».
- [x] 7. Mock aligné sur le contrat v2 (`Db.v: 2`, clé `fl_mock_db_v2`), `?fl_role=` et `?fl_state=`, test de contrat adapté ; vérifications ; `docs/FRONTEND.md` et `docs/BRANDING.md` réécrits.

### Fichiers modifiés ou créés (périmètre FRONT)
- Application : `src/app/{layout,error,not-found}.tsx`, `globals.css` (jetons inchangés, commentaires), `(app)/{layout,flammes/page,flammes/[id]/page}.tsx`, `admin/layout.tsx` et **nouveau** `admin/journal/page.tsx`, `j/[code]/{page,opengraph-image}.tsx`, `conditions|confidentialite|suppression-donnees/page.tsx`, `mock/share/*`. **Supprimés** : `(app)/classement`, `admin/photos`.
- Composants `app` : AppProvider, AppShell (`MemberStatusBanner`), HomeLanding, InviteHero, PollScreen, PollStates, FlamesScreen, ShareCardScreen, SettingsScreen, ProfileForm, PromptSheets, NotifBanner, SecureAccountCard, useInviteShare ; **nouveaux** `Turnstile.tsx`, `AuthReturn.tsx`. **Supprimés** : LeaderboardScreen, PhotoCropper, AuthCallback.
- Composants `admin` : AdminShell, Dashboard, ReportsAdmin, PromosAdmin, SettingsAdmin, QuestionsAdmin, fields ; **nouveau** JournalAdmin ; **supprimé** PhotosAdmin. `ui` : Button, Display (`Avatar` initiales seules), Form, Icon, TabBar (3 onglets), Toast. `legal` : LegalPage, DeleteAccountPanel.
- Bibliothèques : `src/lib/api/{admin,auth,endpoints,errors}.ts`, `src/lib/api/mock/{data,router}.ts`, `src/lib/ui/{format,share,storage,track,theme}.ts(x)`, **nouveaux** `src/lib/ui/{member,auth-return}.ts`, **supprimé** `src/lib/ui/image.ts` ; `src/lib/share-card/{FlameCard,Parts,PromoCounterCard}.tsx` ; `public/{manifest.webmanifest,offline.html,sw.js}`.
- Documentation : `docs/FRONTEND.md`, `docs/BRANDING.md`. Test hors `tests/backend` : `tests/contract/mock-vs-schemas.test.ts` adapté à la v2 (à signaler : il n'est pas dans mon périmètre listé, il valide le simulé contre les schémas Zod de BACK).

### Décisions
- Aucune modification de `src/lib/contracts/**`, `src/lib/server/**`, `supabase/**`, `tests/backend/**`, `next.config.ts`. Types du front importés de `@/lib/contracts/types`.
- Les cartes d'un Kudo ignorent `flameCount` (pas d'affichage public de décompte). L'endpoint `POST /api/flames/{id}/shared` est encore appelé après un partage natif mais n'est jamais présenté comme preuve ; `share_intent` part au clic.
- Le front ne reçoit ni genre, ni indice, ni classement, ni crédit, ni photo ; `ReportKind.inappropriate_photo` reste affiché « Ancien motif : photo » dans l'admin tant que le contrat le contient.
- L'admin affiche la rétention du serveur (`Kpis.retention`) sans la recalculer ; l'ancien indicateur `d7Retention` reste listé « ancien calcul ».
- Accessibilité : contraste texte >= 4,5:1 et contours >= 3:1 (clair et sombre), cibles >= 44 px, anneau de focus visible (Tailwind 4 : `outline-none` seul supprime l'anneau, d'où `focus-visible:outline-solid` sur les champs), `role="alert"` pour les erreurs.

### Demandes à BACK (aucune ne bloque le front)
1. `FlameCardProps.flameCount` n'est plus utilisé : à retirer du contrat des cartes si possible.
2. `src/lib/server/push-messages.ts` : l'URL de push `/classement` et le titre « Flamme » (`PUSH_TITLE`) sont de votre périmètre ; la route `/classement` n'existe plus côté front (404). Le service worker n'ouvre de toute façon que `/flammes`, `/sondage`, `/reglages`.
3. `POST /api/me/photo` existe toujours dans le registre (410 par défaut) : le front ne l'appelle plus.
4. CSP : prévoir `challenges.cloudflare.com` (script, frame, connect) pour le widget Turnstile.
5. Racine : `README.md` et `package.json` (`name: "flamme"`) portent encore l'ancien nom (hors périmètre front).

### Commandes lancées et résultats RÉELS
- `npx tsc --noEmit` (projet entier, relancé après le dernier changement) : **code de sortie 0, aucune erreur**.
- `npx eslint src tests/contract` : **code de sortie 0, 0 problème**.
- `npx vitest run --config tests/contract/vitest.config.ts` : **1 fichier, 2 tests passés** (le simulé respecte les schémas v2).
- `next dev` en mode simulé (`NEXT_PUBLIC_API_MOCKS=1`, port 3147) + Playwright Chromium, arrêté ensuite (port libre vérifié) : parcours complet en 4 configurations (mobile 390 px et bureau 1280 px, clair et sombre) : inscription (erreurs en direct), 12 questions, pause, Kudos, carte de partage, Réglages, fenêtre « Nouveau Kudo », vérification de 24 h, retrait, légal, admin (tableau de bord, signalements, journal, communautés, questions, réglages, ambassadeur redirigé hors signalements). Aucun défilement horizontal, aucune cible < 44 px (hors zones étendues par pseudo-élément), focus visible au clavier.
- Retour Google (simulé par `?auth_error=`) en mobile clair et bureau sombre : `identity_already_exists`, `access_denied`, `session_mismatch`, `exchange_failed` et un code piégé (`<script>`) donnent le bon message (le code piégé donne le message générique), l'adresse est nettoyée, la croix de fermeture fait 44 x 44 px, accueil et connexion admin affichent leur message. Drapeau + compte sécurisé : toast « Compte sécurisé » affiché une fois puis drapeau effacé ; sans drapeau : rien.
- Non lancés (réservés à l'orchestrateur) : `npm run build`, `npm run smoke`, suites `tests/backend`.

### Captures (non versionnées, dossier de travail de la session : `/tmp/claude-0/s/116652624669/scratchpad/captures/`)
100 fichiers, préfixes `m-light_`, `m-dark_`, `d-light_`, `d-dark_` : `01-landing`, `02-invite`, `03-onboarding` (+ `b` erreurs, `c` rempli), `04-poll`, `05-pause`, `06-kudos`, `07-share-card`, `08-settings`, `09-notif-optin`, `10-quarantine`, `11-quarantine-kudos`, `12-removed`, `13-removed-settings`, `20-admin-dashboard`, `21-admin-reports`, `22-admin-journal`, `23-admin-communautes`, `24-admin-questions`, `25-admin-settings`, `26-admin-ambassador-reports-redirect` ; `auth-error-m-light`, `auth-error-d-dark`, `auth-error-landing`. Les anciennes captures `docs/screenshots/` (v1, marque « Flamme ») sont périmées et non régénérées.

### Points ouverts
1. **Non vérifié** : vrai Supabase Auth (`signInAnonymously`, `linkIdentity`, callback serveur réel), vrai widget Turnstile (aucune clé ni accès réseau : seuls le blocage sans jeton et le chemin d'erreur ont été exercés avec un simulacre), vrai push (FCM / APNs), partage natif, iOS installé, appareils Android d'entrée de gamme, rendu sur Vercel.
2. `npm run build` non lancé : le poids JS de la v1 consigné avant ce lot n'a pas été remesuré (retiré de `docs/FRONTEND.md`).
3. Console de développement : l'erreur « instant navigation ... instant-unrendered-segment » de Next 16 en mode dev apparaît sur toutes les routes, y compris `/admin` non modifié ; elle précède ce lot.
4. Le front compte sur `Me.membershipStatus` : si BACK ajoute un état, `memberStatus` (`src/lib/ui/member.ts`) le traitera comme actif.
5. Captures du lot hors dépôt : à copier dans `docs/screenshots/` si l'équipe veut les versionner (hors de mon périmètre).

## FRONT — marque (système « La Voix »)

> Section tenue à jour par l'agent FRONT pendant la mission « marque KUDO » (branche `feat/kudo-branding`). État réel uniquement ; **aucun commit, aucun push, aucun `npm run build`, aucun smoke** lancés par FRONT. Détail de la marque : `docs/BRANDING.md` ; détail du front : `docs/FRONTEND.md`. Source : `docs/brand/KUDO-Systeme-de-marque.html`.

### Avancement
- [x] A. Tokens et logo : `src/app/globals.css` (palette chocolat jour / nuit, 3 thèmes corail / bleu / rose, rayons 8/14/20/28, espacements, courbes, durées 180/320/600 ms), `src/lib/ui/theme-boot.ts` + `theme.tsx` (`data-mode` jour / nuit et `data-theme` corail / bleu / rose posés avant le premier rendu), Gelasio (`layout.tsx`), `src/components/ui/Brand.tsx` (`KudoMark`, `KudoLogo`, ouverture ≤ 700 ms), manifeste.
- [x] B. Composants : `Button` (chocolat « avancer », `vote` accent, ligne, ghost, désactivé), `Display` (badges Nouveau / Anonyme / Vote enregistré, états vides), `Form` (segmenté, bascule, case, champ 52 px), `Toast` (entre par le bas avec rebond), `TabBar`, `Icon`.
- [x] C. Écrans et mouvements : accueil et accueil de communauté, inscription (prénom + 18+), séance (barre de 12, question 28/32, 4 noms en lignes, vague de vote + `navigator.vibrate`, transition gauche / droite 350 ms), pause (compte à rebours), Mes Kudos (retournement 1000 ms + reflet 1400 ms), partage, Réglages (Jour / Nuit / Auto + 3 couleurs), vérification de 24 h / accès retiré, pages légales, admin, 404 / erreur. Voix : tutoiement, « Tu fais sensation. », « La hype se vote ici. ».
- [x] D. Icônes (`docs/brand/make-icons.cjs` → `public/icons/*`, `src/app/favicon.ico`), `public/offline.html`, `public/sw.js` (v4), cartes de partage (Gelasio, symbole K, sans photo, sans décompte) et aperçu d'invitation.
- [x] E. Captures, docs (`BRANDING.md` réécrit, `FRONTEND.md` mis à jour), vérifications finales.

### Fichiers modifiés (perimètre FRONT uniquement)
- **Nouveaux** : `src/components/ui/Brand.tsx`, `src/lib/ui/motion.ts`, `docs/brand/make-icons.cjs`, 4 polices `src/lib/share-card/fonts/gelasio-latin-{400-normal,400-italic,500-normal,700-normal}.woff`.
- **Supprimés** : `src/lib/share-card/fonts/{inter-latin-400,500,700-normal,source-serif-4-latin-500-normal}.woff` (plus référencés nulle part).
- **Réécrits** : `src/app/globals.css` (tête, jetons, mouvements), `src/lib/ui/theme-boot.ts`, `src/lib/ui/theme.tsx`, `src/lib/share-card/{tokens,fonts,Parts,FlameCard,PromoCounterCard}.ts(x)`, `public/offline.html`, `docs/BRANDING.md`.
- **Restylés** : `src/app/{layout,not-found,error}.tsx`, `src/app/j/[code]/opengraph-image.tsx`, `src/app/mock/share/*` (paramètre `accent`), `src/components/ui/*` (Button, Display, Form, Icon, ScoreBar, TabBar, Toast), `src/components/app/*` (PollScreen, PollStates, FlamesScreen, ShareCardScreen, SettingsScreen, ProfileForm, InviteHero, HomeLanding, PromptSheets, NotifBanner, SecureAccountCard, AppShell, AuthReturn), `src/components/admin/*`, `src/components/legal/*`, `public/{manifest.webmanifest,sw.js}`, `public/icons/*` (régénérés), `src/app/favicon.ico` (régénéré), `tests/e2e/screens.cjs`, `tests/e2e/screenshots/*` (9 captures), `docs/FRONTEND.md`.
- **Non touchés** : `supabase/**`, `vercel.json`, `src/lib/server/**`, `src/lib/contracts/**`, `package.json` et `package-lock.json` (aucun paquet désinstallé).

### Décisions et arbitrages (le fichier de marque contredit `docs/KUDO-PLAN.md` : non implémenté)
- **Pas de classement** : ni carrousel « En tête », ni « Ça monte / Tendances », ni « ma cote +12 votes », ni « Les tops de la semaine ». L'accueil reste l'accueil existant (compteur de communauté, séance, Kudos reçus), habillé aux couleurs de la marque.
- **Pas de nombre de votes** sur une carte partagée ni en public, pas de « titre gagné ».
- **Pas de photo** : la couverture 9:16 est un modèle graphique (symbole, question, communauté, logotype, lien). **La photo locale facultative est reportée après le pilote** (notée dans `docs/FRONTEND.md`).
- **Thème de couleur non lié au genre** (non collecté) : corail par défaut, choix libre en Réglages (3 pastilles), stocké sur l'appareil (`fl_accent`, `fl_theme`), aucun champ serveur. Jour par défaut même si le téléphone est en sombre ; « Auto » est le seul réglage qui suit le téléphone.
- **Cartes de partage** : toujours anonymes (jamais le nom du votant, jamais un décompte ; `flameCount` ignoré). Exports et `FlameCardProps` inchangés (BACK importe `FlameCard`, `PromoCounterCard`, `loadShareCardFonts`, `CARD_WIDTH`, `CARD_HEIGHT`). `accent` est un paramètre **facultatif local** de la carte (le serveur n'en passe pas : carte corail).
- Noms techniques conservés : routes `/flammes`, clés `fl_`, variable `--flame` (= le point du thème), `FlameMark` (alias de `KudoMark`), `FlameCard`.
- `.a-flicker` (boucle de flamme) neutralisé : plus aucune animation en boucle dans l'interface (seul le squelette de chargement `fl-shimmer` boucle, comme avant).

### Commandes lancées et résultats réels
- `node docs/brand/make-icons.cjs` : 7 fichiers écrits (`icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `badge-96.png`, `src/app/favicon.ico`) ; `icon-512.png` contrôlé à l'œil.
- `npx tsc --noEmit` : **0 erreur** (dernière exécution après tous les changements de code).
- `npx eslint src tests/contract docs/brand/make-icons.cjs tests/e2e/screens.cjs` : **0 problème** (code de sortie 0).
- `npx vitest run --config tests/contract/vitest.config.ts` : **2 tests passés** (le simulé respecte les schémas v2).
- `npx vitest run --config tests/backend/vitest.config.ts tests/backend/qa-anonymity.test.ts` : **31 tests passés** (dont le test qui rend `FlameCard` et vérifie : aucun décompte, aucun « votant »). Suite backend complète non relancée.
- `BASE=http://localhost:3147 node tests/e2e/screens.cjs` (serveur `NEXT_PUBLIC_API_MOCKS=1 next dev -p 3147`) : **OK** — aucun « Flamme » visible, aucun décompte de Kudos reçus, aucun défilement horizontal sur les 14 contrôles (accueil, inscription, séance, nuit, bleu, pause, Kudos, carte, réglages, conditions, confidentialité, suppression, hors-ligne, manifeste). Seules erreurs console : « Could not validate that a segment in your UI has instant navigation » (mode développement de Next 16, déjà présent avant ce lot).
- Contrôles Playwright complémentaires : 390 / 768 / 1280 px en jour, 390 px en nuit et en bleu, admin (tableau de bord, questions, communautés, signalements, réglages, journal) et pages légales à 390 px : **aucun défilement horizontal**, aucune cible < 44 px sauf un lien dans un paragraphe de `/confidentialite` (« Suppression des données », 178 × 20, lien de texte). Téléphone en sombre sans réglage : `data-mode="jour"`, `data-theme="corail"`, `theme-color #FFFFFF` ; `fl_theme=system` + téléphone sombre : nuit. `prefers-reduced-motion` : `animation-name: none` sur le point, le fût, les branches et les lettres du logo. Focus clavier : contour plein 2 px couleur d'action.
- Captures versionnées (`tests/e2e/screenshots/`, 390 px) : `01-accueil`, `02-inscription`, `03-seance`, `04-pause`, `05-kudos`, `06-carte-partage`, `06b-carte-image` (1080×1920), `07-nuit-seance`, `08-theme-bleu-seance` (anciennes `04-kudos` et `05-carte-partage` remplacées).
- Serveur de développement arrêté en fin de mission.

### Points ouverts
1. **`package.json`** : `@fontsource/inter` (`^5.3.1`) et `@fontsource/source-serif-4` (`^5.3.2`) ne sont plus importés ; à retirer (et le lockfile) par l'orchestrateur. Rien n'a été désinstallé par FRONT.
2. **`src/lib/server/share-card-fallback.tsx` (BACK)** : la carte de secours (rendue seulement si la carte principale échoue) garde l'ancienne palette beige / jaune (`#F4EDE0`, `#F6CB4E`, `#ED6636`) et sans police. À aligner sur `src/lib/share-card/tokens.ts` si BACK veut une carte de secours à la marque. Le commentaire de `src/lib/server/share-card.tsx` parle encore de « fond beige ».
3. **Couleur de la carte** : le serveur ne connaît pas `fl_accent`, la carte téléchargée est toujours corail. Pour la suivre, il faudrait un paramètre `accent` (liste blanche) sur `/api/share/*` : proposition, non faite (hors périmètre).
4. **Photo locale** (couverture avec photo) : reportée après le pilote.
5. Lien « Suppression des données » de `/confidentialite` : lien dans un paragraphe, hauteur 20 px (exception admise pour un lien de texte).
6. Carte de partage : au-delà de 40 caractères, le libellé de communauté passe de 36 à 30 px ; au-delà de ~55 caractères il irait à la ligne dans la pastille (largeur maximale 900 px). À revoir si des libellés dépassent cette longueur.
7. Non vérifié : rendu sur de vrais appareils (Android d'entrée de gamme), police Georgia native iOS / macOS contre Gelasio, `npm run build`, aperçu OpenGraph réel dans WhatsApp / TikTok.

## QA (Quality & Security Testing)

> Section tenue par l'agent QA. État réel uniquement : ce qui est dit « passé » a été lancé, avec le résultat indiqué. Aucun commit, aucun `npm run build`, aucun `npm run smoke`. Aucun fichier d'un autre périmètre n'a été modifié (`git status` : seuls `tests/backend/qa-*.test.ts` et `tests/e2e/` sont nouveaux).

### Résumé
Aucune fuite d'identité du votant trouvée. Les 16 points de la matrice sont prouvés par des tests dont j'ai relu les assertions ; un test était creux (point 9, défaut Q-1) et a été renforcé. **Défauts ouverts : Q-2 à Q-5 (gravité moyenne), Q-6 à Q-9 (faible / information).** Les plus importants : les textes légaux promettent l'effacement des votes alors que la base les conserve anonymisés (Q-2) ; rien n'empêche un admin de régler un délai de livraison qui relie un Kudo à l'instant du vote (Q-3) ; deux limites de fréquence par IP peuvent bloquer toute une communauté derrière une même IP (Q-4, Q-5).

### 1. Matrice de la spec (plan §6) : test qui prouve, et verdict
| # | Exigence | Tests (fichier › nom) | Verdict |
|---|---|---|---|
| 1 | trois faux comptes récents ne retirent personne | `sql-quarantine` › « matrice 1 » (3 comptes de 1 h × 6 victimes : 9 signalements enregistrés, 0 éligible, 6 victimes `active`, aucun `quarantine_started` au journal) ; `api-moderation` › « matrice 1 et 2 » | ✅ |
| 2 | signalements < 48 h ignorés | `sql-quarantine` › « matrice 2 » (47 h = 0 compté ; 48 h − 1 s refusé, 48 h pile accepté ; ancienneté lue dans `auth.users`, jamais le profil) ; `api-moderation` › « matrice 1 et 2 » (réponse identique) | ✅ |
| 3 | une cible = un signalement par compte | `sql-quarantine` › « matrice 3 » (une ligne quel que soit le motif ; unicité imposée en base par insertion directe) | ✅ |
| 4 | plafond 3 / 24 h | `sql-quarantine` › « matrice 4 » (4e = `rate_limited`, relecture non comptée, fenêtre glissante) ; `api-moderation` › « matrice 4 » (429) | ✅ |
| 5 | 3 éligibles = quarantaine 24 h sans suppression | `sql-quarantine` › « matrice 5 » (données conservées, Kudos lisibles, session fermée, levée auto à 24 h ; 2 éligibles + 1 non = rien) ; `api-moderation` › « ADAPTÉ (v2, matrice 5) » | ✅ |
| 6 | l'admin examine / lève, journalisé | `sql-quarantine` › « matrice 6 » (classer, retirer, rétablir ; acteur + e-mail au journal ; joueur et ambassadeur = `forbidden`) ; `api-moderation` › « matrice 6 » ; `qa-spec-gaps` › c | ✅ |
| 7 | `SECURITY DEFINER` future non exécutable | `sql-privileges` › fonction créée plus tard par `postgres`, par `supabase_admin` (public et `app_private`), et « détectée par le test de CI (il échouerait) » | ✅ sous PGlite (voir §8 pour l'hébergé) |
| 8 | `anon` / `authenticated` sans accès aux fonctions sensibles | `sql-privileges` › « toutes les fonctions… fermées à anon, authenticated et PUBLIC », « anon ne peut appeler concrètement aucune fonction » ; `sql-account-rls` › « authenticated : aucune fonction fl_* appelable » ; `qa-anonymity` › A | ✅ |
| 9 | parrainage multiplié sans contournement de la pause | `sql-attribution` › « matrice 9 » ; `api-session` › « ADAPTÉ (v2, matrice 9) » ; **`qa-spec-gaps` › « matrice 9 (renforcée) »** | ✅ après renforcement (**Q-1**) |
| 10 | Google rattaché sans perte de données | `api-auth-callback` › « matrice 10 : base de données… même identifiant avant/après » et « completeOAuthCallback… même compte garanti » (`session_mismatch`, `identity_already_exists`) | ⚠️ le rattachement est **simulé** par un jeton portant `googleEmail` ; le vrai `linkIdentity` n'est pas vérifiable ici (§8) |
| 11 | aucun vote visible côté utilisateur | `api-anonymity-scan` (scan de plus de 60 réponses + vérification par valeur) ; `sql-anonymity` ; **`qa-anonymity`** (31 tests) | ✅ |
| 12 | pas de notification en heures calmes | `sql-push` › « matrice 12 » (21:59 envoie, 22:00 se tait, 06:59 se tait, 07:00 reprend ; fuseau de session sans effet) ; `api-push` › « matrice 12 » | ✅ (push réel : §8) |
| 13 | plafond quotidien | `sql-push` › « matrice 13 » (3e refusé toutes catégories ; boucle toutes les 15 min pendant 48 h ≤ 2 par jour civil) ; `api-push` › « matrice 13 » | ✅ |
| 14 | attribution correcte des deux liens | `sql-attribution` › « matrice 14 » ; `api-attribution` › « matrice 14 » | ✅ |
| 15 | communauté active à 20 éligibles | `sql-quarantine` › « matrice 15 » (19 = fermée, quarantaine exclue, 20e ouvre, collante) ; `sql-session` › « promo sous le seuil : locked + compteur, puis ouverture à 20 » | ✅ |
| 16 | sessions sans invitation | `sql-attribution` › « matrice 16 » (joueur sans filleul : 4 sessions ou plus, `unlocked_by_invite` = 0) ; `sql-session` › « F3 : … ne débloquent JAMAIS la pause » | ✅ |

### 2. Anonymat : ce que j'ai essayé, et le résultat (`tests/backend/qa-anonymity.test.ts`, 31 tests)
| Canal attaqué | Tentative | Résultat |
|---|---|---|
| Lecture directe (clé anon + JWT, comme PostgREST) | catalogue complet des colonnes lisibles par `authenticated` ; `select *`, `count(*)`, jointure sur chaque table, en `authenticated` **et** `anon`, avec des lignes réelles | 15 tables sans aucune colonne lisible (`votes`, `reports`, `invites`, `events`, `settings`, `admin_audit_log`, `push_log`, `push_subscriptions`, `staff`, `session_items`, `draw_counts`, `rate_limits`, `forbidden_names`, `activity_days`, `invite_unlocks`) : tous refusés. Aucune autre table n'est entièrement fermée sans figurer sur la liste. |
| `flames` → `votes` | `vote_id`, `created_at`, `notified_at` colonne par colonne, jointure, sous-requête corrélée | tous refusés ; seul le lot (`deliver_at`) est lisible. Un vote émis n'est pas relisible même par son auteur. |
| Isolement des lignes | 2 communautés, votes réels : étranger et camarade lisent profils, Kudos, sessions, relations, blocages | étranger : 0 ligne ; camarade : 0 ligne de `poll_sessions` (horaires de vote), `flames`, `relations`, `blocks` des autres, y compris un blocage qui le vise. Contrôles positifs inclus. |
| Fonctions SQL `fl_*` (≈ 85) | recherche de `voter_id`, `vote_id`, `votes` dans le code de toutes les fonctions | 3 seulement : `fl_session_answer` (écrit le vote et le Kudo), `fl_admin_kpis` (agrégats), `fl_admin_question_delete`. Aucune fonction joueur de lecture (`fl_get_flames`, `fl_get_me`, `fl_flame_card_data`, `fl_push_plan`) ne touche aux votes ; `fl_get_flames` = liste blanche. |
| Code TypeScript | `.from("…")`, `voter`, `vote_id` dans `src/` | aucun accès direct aux tables (tout passe par `db.rpc`) ; aucune référence au votant hors textes d'interface |
| Horodatage | 400 appels de `fl_flame_deliver_at` | toujours sur la grille, ≥ vote + min, ≤ vote + max, jamais l'instant du vote ; 5 créneaux par défaut (2–6 h, grille 60 min), test de plancher ≥ 3. **Mais voir Q-3.** |
| Identifiants | `flames.id` vs `votes.id`, ordre | différents, uuid v4 (non ordonné), `deliver_at` ≠ `votes.created_at` |
| Côté votant, par valeur | `fl_get_me`, `fl_session_state`, `fl_get_flames`, `fl_get_invite` et la réponse à un vote | aucun identifiant de vote ni de Kudo donné ; aucune clé `recipient` / `deliver` |
| Cartes de partage | **rendu réel** de `FlameCard` et du `FallbackFlameCard`, `flameCount` = 7342, thèmes clair et sombre | pas de « 7342 », pas de « N Kudos », aucun mot « votant » ; question et communauté bien rendues. Aucun test ne protégeait cela avant (seulement un commentaire). Capture `05-carte-partage.png`. |
| Notifications | relu `sql-push` (« le plan ne porte que { userId, kind, tag, count } ») et `api-anonymity-scan` | solides, non refaits |
| **Les tests sont-ils creux ?** | 4 mutations appliquées **uniquement dans la base PGlite en mémoire** : `grant select (vote_id)`, politique `poll_sessions using (true)`, réglages `min = max = 0` + grille 1 min, regex de carte | chacune détectée. La mutation des **fichiers** du dépôt (`src/`, migrations) a été refusée par le système de permissions et **n'a pas été exécutée** ; `git status` vérifié, rien modifié. |

Réserve inhérente : le destinataire d'un Kudo apprend une fenêtre de plusieurs heures pendant laquelle le vote a eu lieu. C'est le but du design par lots ; voir Q-3 pour le cas où un admin la réduit.

### 3. Résidus
- **« Flamme » visible : 0** (`src/`, `public/`, champs affichés du manifeste, et écrans rendus). Restent des identifiants techniques voulus : noms de cache `flamme-shell-*` / `flamme-static-*` du service worker (et nettoyage des anciens), sel par défaut `"flamme"` (voir Q-7), URL `/flammes`.
- **« promo »** : aucun mot visible dans les écrans joueur (« communauté » partout) ; reste dans des identifiants et valeurs (`scope: "promo"`).
- **Genre, indice, classement, crédit, photo** : aucun reste dans l'interface joueur. L'admin garde des libellés d'historique voulus (« Ancien motif : photo », « Ancienne action : photo… », « ancien calcul » du D7).
- **Code mort** : aucun composant ni module orphelin (2 faux positifs, imports dynamiques). Routes sans appelant côté front : `/api/me/photo`, `/api/photos/[userId]`, `/api/admin/photos*` (410 par défaut derrière `PHOTOS_ENABLED`, documenté).
- **`NEXT_PUBLIC_*`** : 6 variables, toutes publiques par nature (`API_MOCKS`, `SITE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `TURNSTILE_SITE_KEY`, `VAPID_PUBLIC_KEY`). Test de garde ajouté : toute nouvelle variable doit être relue.
- **Secrets** : `git grep` sur motifs de clés (clé privée, JWT, Stripe, AWS, Google, GitHub, Slack, affectations de `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `RATE_LIMIT_SALT`) : aucun secret réel, seulement les valeurs factices de `.env.example`, seul fichier `.env*` suivi. Test de garde ajouté. **Limite : arbre courant seulement, l'historique git n'a pas été scanné.**

### 4. Sécurité complémentaire
- **(a) En-têtes** : `unit-security-headers` (6 tests) relu : HSTS 2 ans, `DENY`, `nosniff`, referrer, permissions, CSP sans `unsafe-eval` ni `*` / `http:` en production. Valeurs de `next.config.ts` seulement, pas les en-têtes réellement servis (§8). `script-src 'unsafe-inline'` : compromis documenté par BACK.
- **(b) Code de démonstration en production** : `api-demo-guard` (4 tests) relu : `demo2026` → 404 quand `VERCEL_ENV=production`, intact ailleurs.
- **(c) `/api/admin/**`** : `qa-spec-gaps` › c, **parcours exhaustif par glob des 15 fichiers `route.ts` (21 endpoints)**, donc une route admin ajoutée sans garde est détectée. Visiteur 401, joueur 403, compte anonyme portant l'e-mail admin 403, ambassadeur 403 sur tout sauf ses 4 endpoints `requireModerator` (liste, membres, élargissement, lien de **sa** communauté) ; étanchéité entre communautés vérifiée ; la rotation du lien lui est refusée ; routes photo 410. Contrôle positif : l'admin passe.
- **(d) Quarantaine ≠ suppression** : `sql-quarantine` › matrice 5 et 6 relus (données, Kudos et profil conservés ; retrait réversible).
- **(e) Journal append-only** : `sql-quarantine` › « UPDATE, DELETE et TRUNCATE sont refusés, même pour un superutilisateur » et « anon et authenticated : aucun droit ; service_role : lecture seule » relus.
- **(f) Limites de fréquence derrière une même IP** : limites par compte indépendantes ✅ ; 30 inscrits derrière une IP sans 429 ✅ ; **mais deux limites par IP bloquent une communauté (Q-4, Q-5), reproduites avec chiffres.**

### 5. Captures (`tests/e2e/screenshots/`, script `tests/e2e/screens.cjs`)
5 fichiers PNG (les 4 demandées + la carte de partage) : `01-accueil`, `02-inscription`, `03-seance`, `04-kudos`, `05-carte-partage`. 390 × 844, échelle 1, thème clair, **mode simulé** (`NEXT_PUBLIC_API_MOCKS=1 next dev -p 3193`), serveur arrêté ensuite (plus rien n'écoute, aucun processus `next`). Le badge « Next.js Dev Tools » (mode dev seulement) est masqué dans les captures. Contrôle automatique sur 11 écrans et pages : **0 « flamme » visible, 0 décompte de Kudos reçus, 0 défilement horizontal à l'arrêt** (transitoire : Q-8). Console : seule l'erreur « instant navigation » de Next 16 en dev, déjà documentée par FRONT.
Incident : ma première capture de la carte montrait un aperçu vide (image encore en chargement) ; je l'ai refaite après avoir attendu l'image, et je ne tire aucune conclusion de la première.
Observation produit (pas un défaut) : l'écran « Mes Kudos » affiche « 3 compliments reçus » à son propriétaire. Cohérent avec « aucun affichage **public** », à confirmer si la règle vise aussi le compteur privé.

### 6. Défauts
| ID | Gravité | Description | Fichier(s) | Statut |
|---|---|---|---|---|
| Q-1 | Basse (test) | Le test de la matrice 9 insérait la « ancienne ligne de crédit » avec une requête qui échouait en silence : `joined_user_id` (NOT NULL) jamais renseigné et `.catch(() => undefined)`. Cette partie du test ne s'exécutait jamais. | `tests/backend/sql-attribution.test.ts:245-258` | **Corrigé** par `qa-spec-gaps` › matrice 9 (6 vraies lignes, vérifiées présentes puis non consommées, pause exacte de 60 min). Test d'origine non modifié (hors périmètre). |
| Q-2 | **Moyenne** (légal / transparence) | Les textes disent « tes votes sont effacés / supprimés » alors que `fl_delete_account` met `votes.voter_id` à `NULL` et **conserve** les votes émis (avec `candidate_id`, `promo_id`, `created_at`). C'est voulu : `flames.vote_id … on delete cascade`, donc supprimer les votes effacerait les Kudos des destinataires. C'est le **texte** qui est inexact. | `src/app/suppression-donnees/page.tsx:15`, `src/app/confidentialite/page.tsx:71`, `src/components/legal/DeleteAccountPanel.tsx:76`, `src/components/app/SettingsScreen.tsx:277` | **Ouvert** (texte juridique « à valider », non modifié). Proposition : « tes votes envoyés restent, sans aucun lien avec toi ». |
| Q-3 | **Moyenne** (anonymat / configuration) | Aucun plancher sur le délai de livraison : SQL `check (max >= min)` seulement, API `min(0).max(72)`. Un admin peut régler min = max = 0 et grille 1 min : le Kudo arrive dans la minute du vote, ce qui permet de le relier à une personne vue en ligne. **Prouvé** : la base accepte ce réglage. Valeurs par défaut correctes. | `supabase/migrations/20261208090000_schema.sql:28-40`, `src/lib/server/schemas.ts:129-145` | **Ouvert** (DB + BACK). Proposition : exiger au moins 3 créneaux (ex. `max − min ≥ 2 h` et grille ≤ 60 min) dans `fl_admin_settings_update` et le schéma Zod. Le test `qa-anonymity` › C épingle déjà les défauts. |
| Q-4 | **Moyenne** (disponibilité) | `GET /api/promos/by-invite/[code]` limite **par IP seule** (300 / 10 min), contraire au plan §2. **Mesuré** : le 301e visiteur d'une même IP reçoit 429 (`Retry-After: 190`), 20 sur 320 bloqués. Wi-Fi de campus et CGNAT d'opérateur mobile. | `src/app/api/promos/by-invite/[code]/route.ts:19` | **Ouvert** (BACK). Test `it.fails` dans `qa-spec-gaps` › f : devient rouge à la correction, retirer alors `.fails`. |
| Q-5 | **Moyenne** (disponibilité) | `POST /api/join` plafonne à 200 inscriptions / heure par IP pour toute la communauté. **Mesuré** : le 201e nouvel inscrit légitime reçoit 429 ; le même depuis une autre IP passe (201). Le jour du lancement d'une promo sur un campus, c'est atteignable. | `src/app/api/join/route.ts:17` | **Ouvert** (BACK). Même mécanisme `it.fails`. Piste : limiter par visiteur / compte, relever fortement ou retirer le plafond IP et compter sur Turnstile. |
| Q-6 | Basse (non vérifié) | `fetchPromoPreview` (rendu serveur, mis en cache par code) appelle la route Q-4 depuis le serveur : si toutes ces requêtes partagent l'IP de sortie, le budget de 300 / 10 min pourrait être consommé par des codes personnels distincts. Dégradation attendue : aperçus de lien génériques, pas de panne (la page retombe sur `null`). **Non vérifié sans déploiement.** | `src/lib/api/server.ts` | **Ouvert** |
| Q-7 | Basse | `RATE_LIMIT_SALT` absent retombe silencieusement sur le sel public `"flamme"`, y compris en production (`CRON_SECRET` et VAPID sont gardés, pas lui). | `src/lib/server/config.ts:59` | **Ouvert** (BACK) : refuser le démarrage en production sans sel |
| Q-8 | Info (cosmétique) | Débordement horizontal **transitoire** (~300 ms, `scrollWidth` 418 pour 390) à l'entrée de `/sondage` pendant l'animation `a-slide`. Nul au repos. | animation d'entrée du sondage (FRONT) | **Ouvert** |
| Q-9 | Info | `fl_flame_card_data` renvoie encore `flameCount` (et `FlameCardProps.flameCount`) : jamais affiché (testé), mais donnée inutile transportée. Déjà signalé par FRONT et DB. | `supabase/migrations/20261208090500_fn_flames.sql`, `src/lib/contracts/types.ts:220` | **Ouvert** |

Contrôlé et **non retenu** comme défaut : sur `POST …/invite-link`, un ambassadeur reçoit 404 (communauté inconnue) ou 403 (autre communauté) : l'existence d'un identifiant est donc devinable, sans portée pratique (uuid v4).

### 7. Fichiers ajoutés et commandes lancées, résultats RÉELS (2026-12-09)
- **Nouveaux fichiers** : `tests/backend/qa-anonymity.test.ts` (31 tests), `tests/backend/qa-spec-gaps.test.ts` (17 tests, dont 2 `it.fails` qui documentent Q-4 et Q-5), `tests/e2e/screens.cjs`, `tests/e2e/screenshots/*.png`. Placés dans `tests/backend/` (et non `tests/security/`) pour être exécutés par `npm test` sans toucher à `package.json`.
- `npm ci` : 440 paquets. `npx next typegen` puis `npx tsc --noEmit` : **0 erreur**. Sans `typegen`, `tsc` donne 8 erreurs `PageProps` / `LayoutProps` : artefact d'un clone sans `.next/`, pas un défaut du code (à retenir pour la CI).
- `npx eslint` (projet entier) : **0 problème** ; `qa-*.test.ts` : 0 ; `tests/e2e/screens.cjs` : `require` volontaire (Playwright n'est résolu que par `require`), règle désactivée avec justification.
- `npm test` : **backend 34 fichiers, 390 tests passés ; contrat 1 fichier, 2 tests passés** (avant mes ajouts : 32 fichiers, 342 tests). Après une dernière retouche (import inutile retiré), `qa-anonymity` + `qa-spec-gaps` relancés : 2 fichiers, **48 tests passés**.
- Mesures de Q-4 / Q-5 : fichier temporaire, supprimé après usage.
- `node tests/e2e/screens.cjs` contre `NEXT_PUBLIC_API_MOCKS=1 next dev -p 3193` : **OK** (voir §5). Serveur arrêté, vérifié par `curl` (code 000) et liste des processus.
- **Non lancés** : `npm run build` (consigne), `npm run smoke`.
- Faux départs, consignés : (1) un script de mutation qui modifiait temporairement `src/` et les migrations a été **refusé** par le système de permissions, non exécuté, remplacé par des mutations en mémoire ; (2) mon test des cartes comparait du texte échappé (`&#x27;`) : erreur de mon test, corrigée, le rendu était juste ; (3) ma liste blanche d'ambassadeur était trop stricte (l'ambassadeur peut lire et créer le lien de sa communauté) : corrigée d'après le code (`requireModerator`).

### 8. Ce qui n'est PAS vérifiable ici
- **Supabase réel** : Auth, RLS sous vrai Postgres + PostgREST, privilèges par défaut de `supabase_admin` (le test local ne le prouve qu'avec le stub de rôles), `config.toml` réellement appliqué, bucket `avatars`. Tout a été exécuté sous PGlite.
- **Cloudflare Turnstile** : widget réel, validation du captcha par Supabase Auth, jeton à usage unique.
- **Google OAuth** : `linkIdentity`, `exchangeCodeForSession`, `identity_already_exists` réel. Le « même compte, aucune perte » (matrice 10) est vérifié sur la logique serveur et la base, avec un rattachement simulé.
- **Web Push** : FCM / APNs, abonnement réel, heures calmes sur appareil ; PWA iOS installée, Android Chrome (checklist manuelle de `docs/BACKEND.md`).
- **Vercel** : en-têtes réellement servis (CSP, HSTS), IP vue dans `x-forwarded-for` (Q-4, Q-5, Q-6), `VERCEL_ENV=production` réel, tâche planifiée, cache `use cache`.
- **Appareils** : Android d'entrée de gamme, navigateurs intégrés (WhatsApp, TikTok), partage natif.
- **`npm run smoke`** sur un déploiement ; le **mode réel** du front (seul le mode simulé a été exercé dans un navigateur).
- **Historique git** : non scanné pour des secrets.


## Orchestrateur : suites de la QA (2026-12-09)

Défauts de la section QA traités après sa livraison (PR #1) ; `npm test` : 35 fichiers, 394 tests backend + 2 tests contrat passés, eslint et tsc propres.

| ID | Décision | Changement |
|---|---|---|
| Q-3 | **Corrigé** | Plancher de livraison des Kudos : migration `20261211090000_delivery_floor.sql` (délai min ≥ 1 h, grille de lots ≥ 15 min, réglages existants relevés), API admin alignée (`src/lib/server/schemas.ts`), test `sql-delivery-floor.test.ts`. |
| Q-4 | **Corrigé** | `invite-lookup` par IP : 300 → 3000 / 10 min (simple filet ; le test `it.fails` est devenu une protection permanente). |
| Q-5 | **Corrigé** | `join-ip` : 200 → 3000 / h (filet) ; les limites utiles restent par compte (8 / h), Turnstile et limite d'inscriptions anonymes Supabase. Test converti. |
| Q-7 | **Corrigé** | `RATE_LIMIT_SALT` : plus de sel public ; en production, sel absent ou « placeholder » ⇒ les limiteurs par IP refusent de fonctionner (échec fermé, erreur explicite). |
| Q-2 | **Textes corrigés, à valider juridiquement** | Les pages confidentialité / conditions / suppression disent maintenant ce que fait la base : les votes déjà émis sont **anonymisés, pas supprimés** (voter_id mis à NULL), car ils fondent les Kudos des autres. Décision de fond (conserver ou effacer) à confirmer par la validation juridique. |
| Q-6 | Ouvert (à observer) | Aperçus de lien rendus côté serveur : surveiller les 429 de `by-invite` après déploiement. |
| Q-8 | Ouvert (cosmétique) | Débordement transitoire (~300 ms) à l'entrée de `/sondage`. |
| Q-9 | Ouvert (info) | `fl_flame_card_data` renvoie encore `flameCount` (jamais affiché ; carte de secours corrigée). |

---

## Admin — vérification en navigateur (orchestrateur, 10 déc. 2026)

**Ce qui a été fait** : l'admin n'avait été vérifié que par les tests d'API. Il a été ouvert dans Chromium en mode simulé (`NEXT_PUBLIC_API_MOCKS=1`),
sur bureau (1280 px) et mobile (390 px), avec les rôles administrateur, ambassadeur et joueur.

- `tests/e2e/admin.cjs` : 6 pages × 3 rôles (rendu, erreurs console/HTTP, débordement horizontal, mot « Flamme », refus d'accès). Admin : 6 pages affichées ;
  ambassadeur : redirigé vers « Ma communauté » (une seule entrée de menu) ; joueur : « Accès réservé » sur les 6 pages.
- `tests/e2e/admin-actions.cjs` (40 contrôles) : navigation du menu, période du tableau de bord, signalements (classer sans suite, retirer avec confirmation et annulation,
  lever la vérification, onglets), questions (ajout, import en lot, activation, suppression avec confirmation), communautés (création, « Gérer »),
  réglages (enregistrement, persistance après rechargement, planchers), journal (chaque action est inscrite, aucune identité de votant ou de signaleur).
- Captures : `tests/e2e/screenshots/admin-*.png`.

**Défauts trouvés et corrigés**
1. Réglages : le formulaire acceptait un délai minimum de livraison à 0 h et une grille de lots à 1 min (le serveur refuse : plancher 1 h et 15 min), puis affichait une erreur
   après coup. Les bornes du formulaire reprennent maintenant celles du serveur (`settingsPatchSchema`), « Enregistrer » est bloqué avec un message, et « délai maximum < minimum » aussi.
2. Mode simulé : il acceptait ces valeurs et les doublons de questions, contrairement au vrai serveur. Il applique désormais les mêmes bornes et refuse les doublons.

**Non vérifié (limites assumées)** : connexion Google admin réelle (`ADMIN_EMAILS`), RLS et privilèges sur la vraie base, données réelles, appareils réels.
L'avertissement console « Could not validate that a segment in your UI has instant navigation » est un message de développement de Next (validation non bloquante,
absent du build) ; il apparaît aussi sur les écrans joueur, car les pages s'affichent côté client après lecture de la session. Les scripts le filtrent.

**Observation à décider** : « Signaleurs distincts avant vérification » accepte une valeur de 1 ou 2 (serveur et base : minimum 1). Le défaut est 3 (spec F1) ; descendre en dessous
affaiblit la protection contre les signalements abusifs. À verrouiller à 3 si vous le souhaitez.

---

## Photos de profil (réactivées à la demande du fondateur, 10 déc. 2026)

Décision : les photos sont réactivées (elles étaient désactivées pour le pilote). Le serveur existait déjà (`POST/DELETE /api/me/photo`, `GET /api/photos/{id}`,
bucket privé `avatars`, validation sur les octets, EXIF retiré, revue admin) ; il manquait tout l'écran.

- **Choix, recadrage, envoi** : `src/components/app/PhotoEditor.tsx` (Réglages → « Ajouter / Modifier ma photo »). Recadrage carré au doigt (glisser, pincer, zoom, flèches du clavier), masque rond, export JPEG 512 px
  vers ~150 Ko (EXIF/GPS perdus par construction), orientation EXIF respectée, fichier non image refusé, suppression possible.
- **Affichage** : `src/components/ui/Avatar.tsx` (photo, sinon initiale ; repli sur l'initiale si la photo ne charge pas) dans le sondage, les réglages et l'admin.
- **Carte de partage** : la personne choisie voit SA photo au centre de sa carte (`/api/share/flame/{id}`) ; jamais la photo d'une autre personne, et jamais sur l'aperçu public du lien d'invitation.
- **Modération** (sans fournisseur tiers, comme décidé) : photo visible tout de suite par la communauté, page `/admin/photos` (valider / retirer), signalement « Photo inappropriée » (3 signalements distincts masquent la photo), journal d'audit.
- **À activer** : variable `PHOTOS_ENABLED=1` (Vercel). Absente : les routes photo répondent 410 et les écrans restent sur les initiales.
- **Vérifié** : `tests/e2e/photo.cjs` (mode simulé, 12 contrôles) ; captures `tests/e2e/screenshots/photo-*.png`.
- **Non vérifié** : envoi réel vers le stockage Supabase (bucket `avatars`), appareils réels (appareil photo, mémoire sur Android bas de gamme), affichage de la carte sur WhatsApp.
- **Risque assumé** : sans modération automatique, une photo inappropriée peut être vue par la communauté avant retrait. Le pilote est limité à des communautés de 18 ans et plus avec ambassadeurs.
