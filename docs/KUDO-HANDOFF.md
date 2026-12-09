# KUDO — hand-off des agents

## DB (Database & Security)

> Section tenue à jour par l'agent DB après chaque bloc (reprise possible sans perte). État réel uniquement.

### Avancement (ordre de priorité du coordinateur)
- [x] 1. `docs/DB-CONTRACT.md` : signatures finales publiées (v1). Sections RLS / anonymat à compléter en fin de lot.
- [x] 2. F2 durcissement privilèges : `20261210090000_hardening_defaults.sql` (+ `20261210999900_hardening_final.sql`), `tests/backend/sql-privileges.test.ts` (14 tests passés) ; stub PGlite étendu (rôle `supabase_admin` + défauts Supabase)
- [x] 3. F1 quarantaine + éligibilité 48 h + plafond 3/24 h + journal admin : migrations `…090100` (schéma), `…090200` (fl_report, quarantaine paresseuse, fl_admin_resolve_report, journal), `…090300` (fonctions admin + `p_actor` + audit). Tests : `sql-quarantine.test.ts` (21 passés : matrice 1–6 et 15, journal append-only, couverture d'audit de chaque fonction admin) + `sql-moderation.test.ts` adapté (12 passés). Exploit F1 reproduit avant correctif (3 faux comptes : 6/6 victimes retirées) puis inversé (0 victime, 9 signalements refusés/ignorés).
- [x] 4. F3 crédits supprimés + règle 48 h/classement retirés + genre nullable + audience ignorée + Kudo sans indice : migration `…090400`. Tests : `sql-attribution.test.ts` (matrice 9 et 16 : 10 filleuls ne débloquent jamais la pause ; sessions sans invitation) + suites existantes adaptées (voir journal ci-dessous). Exploit F3 reproduit avant correctif (5 faux comptes = 5 crédits non consommés) puis inversé.
- [x] 5. attribution / KPI croissance / rétention : `…090400` (hooks `signup_attributed` / `session_completed` / `referral_qualified`) + `…090500` (`fl_record_event` 6 args, `fl_promo_by_invite` + `linkKind` + `referral_visit`, `fl_admin_kpis` growth + retention). Tests : `sql-attribution.test.ts` (13 passés : matrice 14, anti-fraude du parrainage, événements réservés à la base, jetons de 14 caractères + anciens codes de 7 valides, KPI croissance sur scénario chiffré, rétention D7 strict / D7–D13 aux bornes de jour civil).
- [x] 6. push `new_kudo` : migration `…090600_fn_push_kudo.sql` (`fl_push_is_quiet`, `fl_push_plan` / `fl_push_reserve` en `Africa/Abidjan`, catégorie `new_kudo` à un envoi par lot, membres actifs + opt-in seulement, plus de candidat classement ; `fl_housekeeping` lève les quarantaines échues). Tests : `sql-push.test.ts` 24 passés (matrice 12 et 13 + opt-in, lot, plan sans indice, housekeeping) ; adaptations consignées ci-dessous.
- [ ] 7. config.toml / garde seed démo / bucket avatars / revue RLS

### Tests adaptés (comportement volontairement supprimé) — journal
| Fichier | Test | Pourquoi / par quoi remplacé |
|---|---|---|
| sql-moderation | retrait automatique à 3 signalements ; ambassadeur peut signaler/résoudre ; rejet admin | F1 : plus de retrait automatique (quarantaine 24 h) ; signalements admin seul ; un rejet lève la quarantaine |
| sql-flames | « indice sur le votant (règle des 10) » (4 tests) | F3 : plus aucun indice → remplacés par « anonymat total des Kudos » (3 tests : aucune clé d'indice/identité, quel que soit le genre ou le réglage, votant supprimé) |
| sql-flames | flamme de bienvenue : `hint` = « Un compliment de l'équipe Flamme » | le Kudo n'a plus de `hint` ; on vérifie `kind = 'welcome'` |
| sql-flames | « classement hebdomadaire (top 3, règle des 48 h) » (5 tests) | `fl_leaderboard` supprimé → remplacés par 2 tests : fonctions absentes ; vote d'un compte < 48 h enregistré `ranked = true` |
| sql-session | déblocage de la pause par inscription via mon lien | F3 : inversé (« aucun crédit ») : 5 faux comptes ne débloquent jamais ; aucune colonne `credit` ; la pause finit à l'horloge |
| sql-session | `/^[a-z0-9]{7}$/` sur le code de pause | jeton personnel de 14 caractères (>= 12) |
| sql-session | question « filles » servie seulement si 4 filles | audience ignorée : servie comme les autres |
| sql-draw | filtre d'audience garçons/filles | audience ignorée : les deux genres sont tirés |
| sql-push | `flame_delivered` (plan, 3 tests) et `weekly_leaderboard` (réservation, annonce du dimanche) | catégorie renommée `new_kudo` ; classement supprimé → test « plus aucune annonce de classement » |
| spec-audit | colonnes d'e-mail interdites | `admin_audit_log.actor_email` (e-mail d'admin) autorisé, au même titre que `staff.email` |

### Baseline avant modifications
`npx vitest run --config tests/backend/vitest.config.ts tests/backend/sql-*.test.ts tests/backend/migrations.test.ts tests/backend/seed.test.ts tests/backend/spec-audit.test.ts` : 10 fichiers, **107 tests passés**, 0 échec (43 s).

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

> Section tenue à jour par l'agent FRONT après chaque bloc. État réel uniquement (aucun build, aucun smoke, aucun commit).

### Avancement
- [x] 1. Rebrand « Kudo » dans le périmètre front : layout/metadata/OpenGraph, manifest, offline.html, `sw.js` (notification signée « Kudo », texte générique « Tu as un nouveau Kudo. », URL en liste blanche), textes d'interface, pages légales (bandeau « à valider par un juriste » conservé, aucune affirmation de conformité ARTCI), cartes de partage (marque « Kudo », sans compteur de Kudos), aperçu `/j/[code]`.
- [x] 2. Inscription : prénom + case obligatoire « J'ai 18 ans ou plus » ; widget Cloudflare Turnstile seulement si `NEXT_PUBLIC_TURNSTILE_SITE_KEY` est défini, avant `signInAnonymously({ options: { captchaToken } })` ; « Sécuriser mon compte » (Google `linkIdentity`, même compte, « tes Kudos et tes votes sont conservés »).
- [x] 3. Retraits : classement (écran, onglet), indices, photos (envoi, recadrage, onglet admin), crédit / déblocage par invitation (le texte de partage n'a plus de promesse), affichage public du nombre de votes.
- [x] 4. États « en vérification 24 h » et « retiré » (écran Sondage + bandeau neutre sur les autres onglets) ; fenêtre explicative d'activation « Nouveau Kudo » (facultatif, 2/jour max, silence 22 h–7 h Abidjan, désactivable dans Réglages).
- [ ] 5. Admin (signalements admin seul, journal, KPI croissance / rétention).
- [ ] 6. Mock aligné contrat v2, vérifications, captures, docs FRONTEND/BRANDING.
