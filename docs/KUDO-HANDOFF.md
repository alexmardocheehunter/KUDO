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

