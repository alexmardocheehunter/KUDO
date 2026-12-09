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

> Section tenue à jour par l'agent BACK après chaque bloc. État réel uniquement (ce qui a été lancé et son résultat).

### Avancement
- [x] 1a. Contrat v2 : `src/lib/contracts/{types,schemas}.ts` (genre, indices, classement, règles 48 h retirés ; `Me.membershipStatus` + `quarantinedUntil` ; `Flame` sans `hint`/`hintLocked` ; `FunnelEvent` étendu + `ClientFunnelEvent` + `LinkKind` ; `Kpis.growth` / `Kpis.retention` ; `AdminAuditEntry` ; `AdminReport.eligibleReporters/quarantinedUntil/targetStatus`). `tsc` : aucune erreur dans mon périmètre ; les erreurs restantes sont dans le front (voir « Demandes au FRONT »).
- [x] 1b. `/api/leaderboard` supprimé ; `PHOTOS_ENABLED` (absent = désactivé) → `410 { "error": "photos_disabled" }` sur `POST/DELETE /api/me/photo`, `GET /api/photos/*`, `GET /api/admin/photos`, `POST /api/admin/photos/*/review` ; `photoUrl` toujours `null` (mappers) ; `gender` retiré du join (`p_gender` n'est plus envoyé) ; réglages d'indice/48 h retirés de `AdminSettings` (liste blanche `toAdminSettings`) ; `audience` des questions retirée du contrat (ignorée).
- [x] 2. Textes push « Kudo » (`push-messages.ts` : `new_kudo`, `welcome`, `session_ready`, `promo_new_members`, texte générique, tag de lot) ; garde démo (`demo2026` → 404 si `VERCEL_ENV=production`, `assertInviteCodeAllowed`) ; en-têtes de sécurité (`next.config.ts`, test `tests/backend/unit-security-headers.test.ts` : 6 passés) ; `.env.example` complet.
- [x] 3a (code seul, **non testé** tant que les migrations `20261210…` de quarantaine/attribution/KPI/audit/push n'existent pas) : `/api/reports` (204 toujours), `/api/admin/reports` + `/resolve` admin seulement, `GET /api/admin/audit`, KPI `growth`/`retention` (mapper aligné sur `docs/DB-CONTRACT.md` §3), `p_actor` passé à toutes les fonctions `fl_admin_*`, `/api/events` (`share_intent`, `share_clicked` → `share_intent`), by-invite (`linkKind` retiré de la réponse), dispatcher (un message par joueur/passage, tag de lot).
- [ ] 3b. callback Google, `scripts/smoke.mjs`, docs `BACKEND.md` / `CONTRACT.md`.
- [ ] 4. Tests API (adaptation des existants, matrice 10–14, test « scan »).

### Demandes au FRONT (conséquences du contrat v2, voir Changelog de `docs/CONTRACT.md`)
- Types retirés : `Gender`, `QuestionAudience`, `LeaderboardEntry/Response`, `Flame.hint/hintLocked`, `Me.gender`, `AdminQuestion.audience`, `AdminSettings.{minHintGroupSize,hintRequiresNotifications,newAccountVoteDelayHours}`, action `remove_photo`.
- `POST /api/events` n'accepte plus `join`/`first_vote` (écrits par le serveur) ni les événements d'attribution ; utiliser `share_intent` (l'ancien `share_clicked` reste accepté).

## FRONT (Produit & Frontend)

> Section tenue à jour par l'agent FRONT après chaque bloc. État réel uniquement (aucun build, aucun smoke, aucun commit).

### Avancement
- [x] 1. Rebrand « Kudo » dans le périmètre front : layout/metadata/OpenGraph, manifest, offline.html, `sw.js` (notification signée « Kudo », texte générique « Tu as un nouveau Kudo. », URL en liste blanche), textes d'interface, pages légales (bandeau « à valider par un juriste » conservé, aucune affirmation de conformité ARTCI), cartes de partage (marque « Kudo », sans compteur de Kudos), aperçu `/j/[code]`.
- [x] 2. Inscription : prénom + case obligatoire « J'ai 18 ans ou plus » ; widget Cloudflare Turnstile seulement si `NEXT_PUBLIC_TURNSTILE_SITE_KEY` est défini, avant `signInAnonymously({ options: { captchaToken } })` ; « Sécuriser mon compte » (Google `linkIdentity`, même compte, « tes Kudos et tes votes sont conservés »).
- [x] 3. Retraits : classement (écran, onglet), indices, photos (envoi, recadrage, onglet admin), crédit / déblocage par invitation (le texte de partage n'a plus de promesse), affichage public du nombre de votes.
- [x] 4. États « en vérification 24 h » et « retiré » (écran Sondage + bandeau neutre sur les autres onglets) ; fenêtre explicative d'activation « Nouveau Kudo » (facultatif, 2/jour max, silence 22 h–7 h Abidjan, désactivable dans Réglages).
- [ ] 5. Admin (signalements admin seul, journal, KPI croissance / rétention).
- [ ] 6. Mock aligné contrat v2, vérifications, captures, docs FRONTEND/BRANDING.
