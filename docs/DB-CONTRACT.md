# DB-CONTRACT — contrat base de données KUDO (Agent DB → Agent BACK)

> **Version 1 — signatures FINALES (§6 revue RLS, §7 anonymat, §8 garde seed complétés)** (migrations `supabase/migrations/20261210…`). Les signatures sont **stables** : seuls des
> paramètres `default` pourront s'ajouter. Statut d'implémentation de chaque bloc : voir `docs/KUDO-HANDOFF.md` (section « DB »).
> Les noms `p_*` sont les noms d'arguments PostgREST (`rpc`). Toutes les fonctions `fl_*` sont `SECURITY DEFINER`,
> `search_path = public, pg_temp`, exécutables par **`service_role` uniquement** (jamais `anon` / `authenticated`).

## 1. Signatures (nouvelles ou modifiées)

| Besoin | Signature | Retour / remarques |
| --- | --- | --- |
| Signalement | `fl_report(p_user uuid, p_kind text, p_target uuid, p_now timestamptz default now())` | `{ "quarantined": bool, "reportCount": int, "autoRemoved": false }`. **Ne pas relayer ce JSON au client** (il révélerait si le signalement a compté) : répondre `204`. `quarantined` = la cible est en quarantaine après l'appel ; `reportCount` = signaleurs distincts **éligibles** (≥ 48 h) du même groupe de motifs. |
| Décision admin | `fl_admin_resolve_report(p_actor uuid, p_is_admin boolean, p_report uuid, p_action text, p_now timestamptz default now())` → `void` | actions `dismiss` / `restore_member` / `remove_member`. **`remove_photo` est supprimé** (photos désactivées) : toute autre valeur ⇒ `validation`. **`p_is_admin = false` ⇒ `forbidden`** (ambassadeurs exclus). Journalisé (`report_dismiss`, `report_restore_member`, `report_remove_member`). |
| Lecture dossiers | `fl_admin_reports(p_actor uuid, p_is_admin boolean, p_status text default 'open', p_now timestamptz default now())` | **admin seulement** (sinon `forbidden`). Éléments : `id, kind, status, promoId, targetUserId, targetDisplayName, photoV, reportCount, eligibleReporters, memberStatus, quarantinedUntil, createdAt`. |
| Journal (lecture) | `fl_admin_audit_list(p_limit int default 50, p_before bigint default null)` | tableau JSON, plus récent d'abord, `p_limit` borné à 1–200, `p_before` = `id` exclusif. Éléments : `id, actorId, actorEmail, action, targetUserId, promoId, reportId, details, createdAt`. L'autorisation admin est vérifiée par BACK. |
| Journal (écriture, interne) | `fl_audit(p_actor uuid, p_action text, p_target uuid default null, p_promo uuid default null, p_report uuid default null, p_details jsonb default '{}')` → `void` | Appelée par les fonctions `fl_admin_*` ; **BACK ne l'appelle pas**. `admin_audit_log` est append-only (UPDATE / DELETE / TRUNCATE refusés par trigger). |
| Événements | `fl_record_event(p_user uuid, p_visitor text, p_event text, p_now timestamptz default now(), p_link_kind text default null, p_referrer uuid default null)` → `void` | Anciens appels à 4 arguments toujours valides. `p_event` ∈ `invite_click, join, first_vote, install_prompt_shown, install_accepted, notif_prompt_shown, notif_accepted, share_clicked, share_completed, account_secured, return_d7` (anciens) + **`share_intent`, `referral_visit`**. Les événements `signup_attributed`, `session_completed`, `referral_qualified` sont **écrits uniquement par la base** : les passer ici ⇒ `validation`. `p_link_kind` ∈ `personal` / `community`. |
| Visite via lien | `fl_promo_by_invite(p_code text, p_visitor text default null, p_is_bot boolean default false, p_now timestamptz default now())` | `PromoPublic` + **`linkKind`** (`personal` / `community`). Écrit lui-même `referral_visit` (dédoublonné par visiteur + lien) et `invite_click` (ancien nom), sauf robot / sans visiteur. BACK n'a pas besoin d'appeler `fl_record_event` pour `referral_visit`. |
| Inscription | `fl_join(p_user uuid, p_invite_code text, p_display_name text, p_gender text default null, p_class_nickname text default null, p_visitor_id text default null, p_now timestamptz default now())` | `{ userId, promoId }`. **Genre facultatif** (`null` recommandé, valeur ignorée par le jeu). N'écrit plus d'`invite_unlocks`. Écrit `join` + `signup_attributed` (`link_kind`, `referrer_id`). |
| KPI | `fl_admin_kpis(p_days int default 28, p_now timestamptz default now())` | Champs existants inchangés + `growth` et `retention` (§3). |
| Push | `fl_push_plan(p_now timestamptz default now(), p_limit int default 500)` / `fl_push_reserve(p_user uuid, p_kind text, p_tag text, p_now timestamptz default now())` | Catégories : `new_kudo` (**remplace `flame_delivered`**), `welcome`, `session_ready`, `promo_new_members`. `weekly_leaderboard` n'est plus planifiée. Voir §4. |
| État membre | `fl_get_me(p_user uuid, p_is_anonymous boolean default true, p_now timestamptz default now())` | `membershipStatus` ∈ `active` / `quarantined` / `removed` + `quarantinedUntil` (ISO ou `null`). **Disparus du JSON : `gender`.** |
| Kudos | `fl_get_flames(p_user uuid, p_now timestamptz default now())` | `{ items: [{ id, kind ('vote'\|'welcome'), question{id,text,theme}, receivedAt, shared, seen }], unreadCount }`. **Disparus : `hint`, `hintLocked`.** Aucun lien vers un vote. Lisible aussi en quarantaine. |
| Classement | `fl_leaderboard` | **Supprimée** (aucune dépendance SQL ni dans `src/`). |
| Journal de lien | `fl_create_invite(p_promo uuid, p_owner uuid default null)` | `p_owner` non nul (lien **personnel**) ⇒ jeton aléatoire de **14** caractères `[a-hj-km-np-z2-9]` ; `null` (lien **communauté**) ⇒ code de 7 caractères. Les codes de 7 caractères existants restent valides (`invites.code ~ '^[a-z0-9]{4,16}$'`). |

Fonctions admin (toutes écrivent dans le journal ; `p_actor uuid default null` ajouté **en dernier paramètre** de chacune) :
`fl_admin_questions_create(p_items, p_actor)`, `fl_admin_question_update(p_id, p_patch, p_actor)`, `fl_admin_question_delete(p_id, p_now, p_actor)`,
`fl_admin_promo_create(p_data, p_now, p_actor)`, `fl_admin_promo_update(p_id, p_patch, p_now, p_actor)`, `fl_admin_set_ambassador(p_promo, p_user, p_actor)`,
`fl_admin_remove_ambassador(p_promo, p_user, p_actor)`, `fl_admin_invite_link(p_actor, p_is_admin, p_promo, p_rotate)` (journal à la création / rotation),
`fl_admin_settings_update(p_patch, p_now, p_actor)`, `fl_admin_forbidden_add(p_words, p_actor)`, `fl_admin_photo_review(p_actor, p_is_admin, p_user, p_action, p_now)`,
`fl_promo_set_scope(p_actor, p_is_admin, p_promo, p_scope, p_now)`. Exception documentée : `fl_admin_touch_staff` (enregistrement de la dernière connexion admin, pas une mutation métier).
**Ambassadeurs** : gardent `fl_admin_members`, `fl_admin_promos_list`, `fl_admin_invite_link` (lecture), `fl_promo_set_scope`, `fl_admin_photos` / `fl_admin_photo_review` ; **n'ont plus accès** à `fl_admin_reports` / `fl_admin_resolve_report`.

## 2. Règles et codes d'erreur (`fl_err`, SQLSTATE `P0001`, le message = code du contrat)

| Situation | Code |
| --- | --- |
| Membre en quarantaine ou retiré appelle une interaction de jeu (`fl_session_state`, `fl_session_answer`, `fl_set_relation`, `fl_block`, `fl_report`) | `forbidden` (détail : quarantaine jusqu'à …) |
| 4e signalement (nouvelle cible) en 24 h glissantes pour un même signaleur | `rate_limited` |
| Même signaleur, même cible (quel que soit le motif) | idempotent : aucune erreur, aucun comptage de plus |
| Ambassadeur (non admin) sur `fl_admin_reports` / `fl_admin_resolve_report` | `forbidden` |
| Événement réservé à la base passé à `fl_record_event` | `validation` |
| Statut `quarantined` | `memberships.status = 'quarantined'`, `quarantined_until` non nul ; jamais de suppression |

Quarantaine : **3 signaleurs distincts éligibles** (compte `auth.users.created_at` ≥ **48 h** au moment du signalement ; motifs `fake_profile` / `not_in_promo`) ⇒ `quarantined` pour **24 h** (`p_now + 24 h`).
Un signalement d'un compte < 48 h est **enregistré mais ne compte pas** (`reports.eligible = false`), réponse identique côté client.
`claim_name` / `inappropriate_photo` sont stockés et visibles de l'admin mais ne déclenchent plus de quarantaine. Un ambassadeur n'est jamais mis en quarantaine automatiquement.
Expiration **paresseuse** (au prochain appel de `fl_get_me`, `fl_session_state`, `fl_session_answer`, `fl_report`, `fl_set_relation`, `fl_block` et de toute fonction passant par `fl_active_membership`) **et** par `fl_housekeeping` : retour à `active`,
entrée de journal `quarantine_expired` (acteur `null`), dossier `open` conservé. La cible quarantainée est exclue des tirages (`fl_eligible`), du compte d'ouverture d'une communauté, des pushs ; elle lit ses Kudos (`fl_get_flames`) et son profil (`fl_get_me`).
Communauté « active » : ≥ `open_threshold` (20) membres `active` distincts, ouverture collante (`opened_at`).

## 3. Forme JSON des KPI (`fl_admin_kpis`)

```jsonc
{
  /* champs existants inchangés : windowDays, promosOpen, sharersRate, newViaSharedLinkRate, d7Retention,
     viralCoefficient, medianSecondsClickToFirstVote, funnel, sampleSizes */
  "growth": {
    "activeUsers": 12,            // utilisateurs distincts avec ≥ 1 action significative dans la fenêtre
    "activatedReferrals": 3,      // événements referral_qualified dans la fenêtre
    "activationRate": 0.25,       // KPI principal = activatedReferrals / activeUsers (0 si aucun actif)
    "shareIntents": 7,            // clics de partage (jamais une preuve de diffusion)
    "personal":  { "visits": 10, "signupsAttributed": 4, "activated": 2 },
    "community": { "visits": 8,  "signupsAttributed": 5, "activated": 1 }
  },
  "retention": {
    "timezone": "Africa/Abidjan",
    "d7Strict": { "cohort": 20, "retained": 5, "rate": 0.25 },   // action significative EXACTEMENT le 7e jour civil
    "d7to13":   { "cohort": 14, "retained": 6, "rate": 0.4286 }  // ≥ 1 action entre J7 et J13 inclus
  }
}
```
Action significative = **vote**, **session terminée** (`poll_sessions.finished_at`), ou **Kudo consulté** (`flames.seen_at`). Jours civils en `Africa/Abidjan`. Cohorte = inscrits de la fenêtre dont la période mesurée est **entièrement écoulée** (J7 ; J13).
`funnel` : chaque étape compte des **personnes distinctes** (utilisateur ou visiteur) ; il ventile aussi `share_intent`, `referral_visit`, `signup_attributed`, `session_completed`, `referral_qualified` (le nombre brut de clics de partage est dans `growth.shareIntents`).
`referral_qualified` (une ligne par nouvel utilisateur activé, `user_id` = filleul, `referrer_id` = parrain, `link_kind` = `personal` ou `community`) = inscription attribuée **et** 1re session terminée, avec : parrain ≠ filleul,
`profiles.visitor_id` du filleul **non nul** et différent de celui du parrain, **un visiteur/appareil ne qualifie qu'une fois**, filleul et parrain (le cas échéant) encore `active`.

## 4. Push (`fl_push_plan` / `fl_push_reserve`)

* Élément du plan : `{ userId, kind, tag, count }`. `kind = 'new_kudo'` : **opt-in** (`notifications_enabled` + au moins un abonnement), tag `kudo:<epoch du dernier lot livré>` = **un seul envoi par lot**, marque tous les Kudos livrés comme notifiés à la réservation.
  Texte **générique** côté BACK (aucun indice, aucune question, aucun prénom) ; `count` est le nombre de Kudos livrés non notifiés.
* **2 par jour toutes catégories**, jour civil `Africa/Abidjan` ; **heures calmes** : fuseau `Africa/Abidjan` (réglages `push_quiet_start_hour` / `push_quiet_end_hour`, 22 → 7 par défaut), appliquées au plan **et** à la réservation (`fl_push_reserve` renvoie `false`).
* Membres non `active` (quarantaine, retrait) ou sans notifications activées : ni plan ni réservation.
* `fl_housekeeping(p_now)` renvoie en plus `quarantinesLifted` (quarantaines échues levées, journalisées `quarantine_expired`).

## 5. Exceptions de privilèges (documentées, lues par `tests/backend/sql-privileges.test.ts`)

Aucune fonction de `public` ni de `app_private` n'est exécutable par `anon` / `authenticated`, **sauf** ces deux aides RLS (exécutables par `authenticated` seulement, jamais `anon`) :

* `app_private.my_promo_ids()`
* `app_private.promo_mate_ids()`

Elles sont `SECURITY DEFINER` à `search_path` figé et ne renvoient que des lignes liées à `auth.uid()`. Toute fonction `SECURITY DEFINER` a `search_path = public, pg_temp`.
Rôles créateurs couverts par `alter default privileges` : `postgres`, `supabase_admin`, rôle courant (voir migration `20261210090000_hardening_defaults.sql`).

## 6. Revue RLS table par table (encodée dans `tests/backend/sql-rls-review.test.ts`)

Principe : **tout passe par les fonctions `fl_*` appelées avec `service_role`** ; un client (`anon` / `authenticated`) n'a au mieux qu'une lecture par colonnes, filtrée par la RLS. RLS activée (non forcée) sur les 25 tables de `public` ; aucune vue.
`anon` : **aucun** privilège (tables, colonnes, séquences). `authenticated` : `SELECT` seulement (aucune écriture, aucun `TRUNCATE`), uniquement les colonnes ci-dessous. Le test échoue si une table/colonne lisible change sans revue.

| Table | Politique `authenticated` (SELECT) | Colonnes lisibles | Colonnes jamais lisibles / remarques |
| --- | --- | --- | --- |
| `profiles` | soi-même ou camarade de promo **active** (`promo_mate_ids`) | `id, display_name, class_nickname, photo_status, photo_updated_at, created_at` | `gender` (révoqué), `visitor_id`, `photo_path`, `notifications_enabled`, `hidden_from_polls`, `last_seen_at`, `adult_confirmed_at`, `secured_at`, `app_installed`. Un membre en quarantaine / retiré **disparaît** des camarades. |
| `memberships` | soi-même ou camarade actif | `user_id, promo_id, role, status, joined_at` | `referrer_id`, `invite_id`, `via_player_link`, `quarantined_until`, `removed_reason`, `removed_at` (la quarantaine se lit par `fl_get_me`). |
| `promos` | promos de **ses** appartenances actives (`my_promo_ids`) | `id, etablissement, filiere, niveau, annee, scope, scope_changed_at, open_threshold, opened_at, created_at` | Un membre en quarantaine ne voit plus sa promo (écran « en vérification » alimenté par `fl_get_me`). |
| `flames` | destinataire **et** `deliver_at <= now()` | `id, recipient_id, question_id, kind, deliver_at, seen_at, shared_at` | `vote_id` (lien vers le votant) et `notified_at` : **jamais**. Le votant ne voit pas le Kudo qu'il a envoyé. `deliver_at` = grille de lots (heure pleine), pas l'instant du vote. |
| `poll_sessions` | ses propres sessions | `id, user_id, promo_id, total, started_at, finished_at` | `unlocked_by_invite`. |
| `questions` | actives, non système, non supprimées | `id, text, theme, audience` | `audience` est ignoré (F3). |
| `relations`, `blocks` | ses propres lignes | `relation/target_id/updated_at/user_id`, `blocker_id/blocked_id/created_at` | — |
| `votes`, `session_items` | **aucune** | — | Identité du votant : jamais accessible à un client. |
| `reports` | **aucune** | — | Identité des signaleurs : seulement via la base (`service_role`), jamais dans `fl_admin_reports` ni dans le journal. |
| `admin_audit_log` | **aucune** | — | Ajout seul (trigger UPDATE/DELETE/TRUNCATE refusés, y compris superutilisateur) ; `service_role` : `SELECT` seulement ; lecture par `fl_admin_audit_list`. |
| `events`, `activity_days`, `draw_counts`, `push_log`, `push_subscriptions`, `rate_limits`, `invites`, `invite_unlocks`, `forbidden_names`, `settings`, `staff`, `promo_creation_requests`, `discovery_referrals` | **aucune** | — | Tables serveur seulement. Les demandes ne copient pas l'e-mail du demandeur : l'admin le lit depuis `auth.users`. Les codes sans promo restent isolés de `invites`. |

Stockage : bucket `avatars` **privé** (`public = false`), politique **RESTRICTIVE** `avatars_server_only` (refuse `anon` / `authenticated` même si une politique permissive large est ajoutée plus tard) ; lecture/écriture par le serveur seulement. Données et bucket conservés (photos désactivées côté API).
Fonctions : `app_private.my_promo_ids()` / `promo_mate_ids()` = seules exceptions exécutables par `authenticated` (§5). Aucune fonction `STABLE` n'appelle de fonction qui écrit (`fl_active_membership`, `fl_quarantine_expire`, `fl_audit`, `fl_promo_for_member`, `fl_touch`, `fl_housekeeping`) : testé.
Limite connue (voir HANDOFF) : `profiles.created_at` reste lisible par les camarades actifs (date d'arrivée dans la promo).

## 7. Audit d'anonymat des fonctions qui renvoient du JSON (testé dans `tests/backend/sql-anonymity.test.ts`)

| Fonction | Contenu exposé | Verdict |
| --- | --- | --- |
| `fl_get_flames` | `{ items: [{ id, kind, question{id,text,theme}, receivedAt, seen, shared }], unreadCount }` | Aucune clé `hint` / `vote_id` / votant / genre. `receivedAt` = heure de lot (grille). |
| `fl_flame_card_data` | `{ question, promoLabel, flameCount, inviteCode }` | Rien sur le votant. (`flameCount` : à ne pas afficher publiquement.) |
| `fl_session_state` / `fl_session_answer` | question + 4 candidats `{ userId, displayName, … }` du **votant** ; pause `{ resumeAt, invite }` | Les candidats sont des camarades que le votant choisit ; aucun genre, aucun compteur de votes reçus, aucune trace d'autres votants. |
| `fl_get_me` | profil du joueur, `membershipStatus`, `quarantinedUntil`, `promo` | `gender` retiré ; rien sur les votes reçus au-delà des compteurs de Kudos du destinataire. |
| `fl_push_plan` / `fl_push_subscriptions` | `{ userId, kind, tag, count }` / ses propres abonnements | Exactement 4 clés ; ni question, ni prénom, ni indice. |
| `fl_admin_kpis` | nombres et libellés | Aucun identifiant (testé : aucun UUID dans le JSON). |
| `fl_admin_reports` / `fl_admin_audit_list` | dossiers par cible ; journal | **Jamais** d'identifiant ni de prénom de signaleur (testé). |
| `fl_admin_members` | membres d'une promo (prénom, rôle, date) | Pas de votes. |

Tests : scan récursif des clés interdites (`voter*`, `vote_id`, `hint*`, `gender`, `reporter*`, `visitor*`, `referrerId`, `candidateId`) et des valeurs (identifiant et prénom du votant absents) sur des promos 10/10, 9/3 et 3/9, après suppression du compte du votant, et pour un tiers. Pas de vote artificiel : la flamme de bienvenue est `kind = 'welcome'` sans `vote_id` (contrainte de table).

## 8. Garde du seed de démonstration

`supabase/seed/dev.sql` **échoue** (`P0001`) hors base locale : il exige le secret JWT public de la pile locale (`app.settings.jwt_secret`) **ou** `set kudo.allow_demo_seed = 'on'`, et refuse toujours une base contenant de vraies données (compte non anonyme, promo autre que la démonstration). À ne jamais lancer en production.
