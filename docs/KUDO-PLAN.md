# KUDO — plan d'exécution (finalisation du MVP)

Document d'orchestration. Il fixe les **décisions d'interface** pour que les agents travaillent en parallèle sans se marcher dessus.
Source des décisions : spec CTO « KUDO » du fondateur + audit technique (F1, F2, F3). En cas de conflit, ce fichier prime sur
`docs/SPEC.md`, `docs/CONTRACT.md` (v1) et `docs/BACKEND.md` ; ces trois fichiers sont mis à jour par leur propriétaire en fin de travail.

## 0. Règles de travail

- **Marque** : visible = « Kudo » / « Kudos » (un compliment = un Kudo). Technique inchangé : tables `flames`, fonctions `fl_*`, cookies, identifiants.
  Ne pas toucher aux URLs de production. Vocabulaire : « communauté » plutôt que « école/promo » dans les textes (le pilote reste étudiant ; ne rien hardcoder).
- **Migrations additives** (`create or replace`, `add column if not exists`, nouveaux fichiers datés `20261210…` et suivants). Jamais de `drop table`/`drop column` ni de
  suppression de donnée. Les signatures de fonctions existantes restent compatibles (nouveaux paramètres avec `default`). Les anciennes migrations ne sont pas réécrites.
- **Aucun agent ne fait `git commit/push`** : l'orchestrateur intègre. Ne jamais lancer `npm run build` / `npm run smoke` (verrou `.next`) : réservé à l'orchestrateur et à QA.
  Chaque agent lance uniquement ses propres fichiers de test (`npx vitest run --config tests/backend/vitest.config.ts <fichier>`) + `npx tsc --noEmit` + `npx eslint <ses fichiers>`.
  Des échecs transitoires dus au travail en cours d'un autre agent sont normaux : ne pas « réparer » hors de son périmètre, le consigner dans `docs/KUDO-HANDOFF.md` (section de son agent).
- **Aucun secret dans Git.** Pas de service externe créé (ni Supabase, ni Vercel, ni Cloudflare). Pas de prestataire de modération photo.
- **Lecture obligatoire avant d'écrire du code Next.js** : `node_modules/next/dist/docs/` (Next 16 : `proxy.ts`, cacheComponents…), `AGENTS.md`.
- Fin de travail : chaque agent écrit dans `docs/KUDO-HANDOFF.md` (sa section) : fichiers modifiés, décisions, points ouverts, commandes exécutées + résultats réels.

## 1. Périmètres (propriété exclusive des fichiers)

| Agent | Possède |
| --- | --- |
| **DB** (Database & Security) | `supabase/**` (migrations, config.toml, seed, cron), `tests/backend/sql-*.test.ts`, `tests/backend/{migrations,seed,spec-audit}.test.ts`, `tests/backend/helpers/**`, `docs/DB-CONTRACT.md` (à créer, voir §3) |
| **BACK** (Backend & Growth) | `src/lib/server/**`, `src/app/api/**`, `src/app/auth/**`, `src/app/j/**` (partie serveur), `src/proxy.ts`, `next.config.ts`, `vercel.json`, `.env.example`, `src/lib/contracts/**`, `scripts/**`, `tests/backend/{api-*,unit,contract-conformance,smoke-script}.test.ts`, `tests/contract/**`, `docs/CONTRACT.md`, `docs/BACKEND.md` |
| **FRONT** (Product & Frontend) | `src/app/**` hors `api/` `auth/` , `src/components/**`, `src/lib/ui/**`, `src/lib/api/**` (client + mock), `src/lib/share-card/**` (visuels), `src/lib/inapp-browser.ts`, `public/**` (manifest, sw.js, icônes), `docs/FRONTEND.md`, `docs/BRANDING.md`, pages légales |
| **QA** (vague 2) | `tests/e2e/**`, `tests/security/**`, rapport final ; relit tout, ne modifie les fichiers d'un autre périmètre qu'en dernier recours et en le consignant |
| Orchestrateur | `docs/KUDO-PLAN.md`, `docs/KUDO-HANDOFF.md` (assemblage), `package.json` (dépendances), `docs/QUESTIONS-A-VALIDER.md` (régénéré) et `supabase/seed/questions-candidates.json` |

Changement de contrat (`src/lib/contracts/*`) : **BACK seul**. FRONT lit `types.ts` ; s'il a besoin d'un champ, il l'écrit dans sa section de `KUDO-HANDOFF.md` et BACK l'ajoute.
Le v1 « ajouts seulement » est levé pour ce lot : le **contrat v2** supprime ce que la spec supprime (consigner chaque suppression dans le Changelog de `CONTRACT.md`).

## 2. Décisions produit → implémentation

### Communautés (A) et inscription (B)
- Une communauté devient **active** à 20 membres distincts éligibles (membership `active`, hors `removed`/`quarantined`), de façon « collante » ; on peut continuer à la rejoindre. Réglage existant `open_threshold` conservé. Tests : DB.
- Inscription = **prénom** + case « J'ai 18 ans ou plus » + auth anonyme Supabase + (plus tard) rattachement Google au **même** compte (`linkIdentity`) : jamais de second compte, votes et Kudos conservés.
- **Genre supprimé du parcours** : `profiles.gender` devient nullable (migration additive), `fl_join(p_gender default null)`. Plus d'indice par genre, plus de questions réservées à un genre
  (`audience` conservé en base mais ignoré : toute question non `all` est traitée comme `all` ; le seed reformule les 16 questions). Aucune colonne supprimée.
- Prénom : on garde les règles existantes de validation/anti-homonymes (le surnom de classe n'est plus demandé à l'écran ; colonne conservée).

### Sessions (C) et votes (D)
- 12 questions, 4 prénoms par question, une réponse par question, pas d'auto-vote, appartenance des candidats vérifiée serveur, **pause de 60 min côté serveur** (inchangé).
- **Crédits d'invitation supprimés (F3)** : plus aucun `invite_unlocks` créé ni consommé ; la pause n'est contournable par aucun lien/endpoint. Table conservée (historique), plus utilisée.
- **Règle des 48 h supprimée pour les votes** : tous les votes comptent dès l'inscription (`votes.ranked` n'est plus un filtre). **Classement Top 3 supprimé** (route, fonction, UI). Aucun compteur de votes affiché publiquement.
- Équilibrage du tirage (équité d'exposition) inchangé ; **aucun vote artificiel/généré** (vérifier qu'il n'en existe aucun, ex. flamme de bienvenue = message système, pas un vote ; le conserver tel quel s'il est étiqueté `welcome`, sinon le désactiver).

### Révélation (E) — anonymat réel
- Livraison par lots conservée. Aucune réponse API client, carte de partage, notification ou log client ne contient `vote_id`, identifiant ou indice du votant.
  Plus de fonction d'indice (`fl_hint_text` ne doit plus être appelée ; supprimer l'indice du payload `Candidate`/`Flame`).
- Les heures de livraison par lot ne doivent pas permettre de relier un Kudo à un vote précis (vérifier la granularité exposée : `deliver_at` n'est pas exposé plus finement que nécessaire).

### Photos (F)
- **Désactivées** : `PHOTOS_ENABLED` (env, défaut absent = désactivé). Routes `POST/DELETE /api/me/photo`, `GET /api/photos/*`, `/api/admin/photos*` répondent `410` `{ error: "photos_disabled" }`.
  `Me.photoUrl`/`Candidate.photoUrl` toujours `null`/absents. UI sans photo (initiales/pastilles graphiques). Cartes de partage = modèles graphiques.
  Bucket `avatars` et données existantes **conservés** (rien n'est supprimé) ; la migration vérifie/consigne que le bucket reste privé.

### Signalements (F1) — quarantaine
- Motifs prédéfinis uniquement (`fake_profile`, `not_in_promo` comptent pour le seuil ; `claim_name`/`inappropriate_photo` stockés mais ne déclenchent plus de quarantaine).
- Signaleur éligible = compte **≥ 48 h** (calculé serveur depuis `auth.users.created_at`, jamais depuis le client). Un signalement d'un compte < 48 h est enregistré mais **ne compte pas** (réponse identique, aucun indice).
- 1 signalement par (signaleur, cible) quel que soit le motif ; **3 signalements max par signaleur sur 24 h glissantes** (au-delà : 429 `rate_limited`).
- 3 signaleurs distincts éligibles ⇒ `memberships.status = 'quarantined'`, `quarantined_until = now() + 24 h`. Jamais de suppression. Les ambassadeurs ne sont pas auto-mis en quarantaine.
- Effet : la cible n'est plus tirée comme candidat ni éligible aux interactions de jeu ; elle peut lire ses Kudos et son profil (`Me.membershipStatus = "quarantined"`, `quarantinedUntil`). À échéance : redevient active automatiquement (paresseusement + `fl_housekeeping`) ; le dossier reste `open` pour l'admin.
- **Admin KUDO seul** voit les signalements et décide : `dismiss` (classer), `restore_member` (lever la quarantaine), `remove_member` (sanction : retrait). Chaque décision écrit dans `admin_audit_log`. **Les ambassadeurs perdent l'accès aux signalements**
  (et n'ont jamais accès aux votes bruts ni aux identités de votants) ; ils gardent : liste des membres de leur communauté (prénoms, rôle, date) et élargissement de portée.

### Journal admin
- Table `admin_audit_log` (append-only : `id, actor_id, actor_email, action, target_user_id, promo_id, report_id, details jsonb, created_at`), RLS activée, aucun accès client, aucune policy.
- Toute mutation admin l'alimente (questions, communautés, ambassadeurs, réglages, mots interdits, liens d'invitation, signalements, quarantaine/levée/sanction, `quarantine_expired`).
  Lecture : `GET /api/admin/audit?limit=&before=` (admin seulement).

### Sécurité SQL (F2)
- Migration de durcissement : révoquer `EXECUTE` de `PUBLIC`, `anon`, `authenticated` sur **toutes** les fonctions de `public` (et `app_private` sauf les deux aides RLS documentées) ; `alter default privileges … revoke execute on functions from public` pour **chaque rôle créateur réel** (`postgres`, `supabase_admin`, rôle courant), dans `public` et `app_private` ; `grant execute … to service_role` explicite.
- Toute fonction `SECURITY DEFINER` a un `search_path` figé (`public, pg_temp`). Vérifier les fonctions existantes par requête sur `pg_proc.proconfig`.
- Test CI (`sql-privileges.test.ts`) : échoue si une fonction de `public`/`app_private` est exécutable par `anon`/`authenticated`, hors **liste d'exceptions documentée** (`docs/DB-CONTRACT.md`) ; échoue si une `SECURITY DEFINER` n'a pas de `search_path` ; PoC « fonction future » (créée après les migrations) non exécutable par `anon`.
- Le `service_role` ne va jamais côté navigateur (vérifier `NEXT_PUBLIC_*`).

### Croissance / attribution (7)
- Deux liens, attribution **serveur** : **personnel** (jeton opaque ≥ 12 caractères aléatoires, ne contient ni n'expose l'identifiant interne ; les codes existants de 7 caractères restent valides) et **communauté** (propriétaire null, ambassadeurs/admin).
- Événements (table `events`, contrainte étendue, additif) : `share_intent` (clic de partage dans l'app, jamais une preuve de diffusion), `referral_visit` (visite via lien, serveur, `link_kind` personal|community, dédoublonnée par visiteur+lien), `signup_attributed` (inscription attribuée : serveur dans `fl_join`, avec `link_kind` et `referrer_id`),
  `first_vote` (existant), `session_completed` (1re session terminée, unique par joueur), `referral_qualified` (nouvel utilisateur activé = inscription attribuée **et** 1re session terminée, visiteur distinct du parrain, pas d'auto-parrainage, un visiteur/appareil ne qualifie qu'une fois).
  Les anciens noms (`invite_click`, `share_clicked`, `return_d7`) restent acceptés en lecture (compatibilité) mais les nouveaux sont écrits.
- **KPI principal** : `activatedReferrals / activeUsers` (utilisateurs actifs = ≥ 1 action significative sur la période). Ventilation liens personnels / communauté : visites, inscriptions attribuées, activés. Exposé dans `fl_admin_kpis` → `Kpis.growth`.
- **Rétention** (`Kpis.retention`) : **D7 strict** (action significative exactement le 7e jour civil après l'inscription) et **D7–D13** (au moins une action entre J7 et J13 inclus). Action significative = vote, session terminée, ou Kudo consulté (`flames.seen_at`). Jours civils en **`Africa/Abidjan`**.

### Notifications (8)
- Nouveau type « Nouveau Kudo » **uniquement si l'utilisateur a activé les notifications** (abonnement + `notificationsEnabled`). Max **2 par jour** toutes catégories confondues, silence **22 h–7 h Africa/Abidjan** (réglages existants, fuseau explicite), **une seule notification par lot** livré (tag/lot), aucun indice du votant, texte générique sans contenu privé (pas de question, pas de prénom), titre « Kudo ».
  Désactivation possible à tout moment (`DELETE push-subscription`, `PATCH me`). Tests iOS (PWA installée) / Android Chrome : **non exécutables ici** → checklist manuelle dans la doc de livraison.

### Renforcement (9)
- **Turnstile** : captcha Supabase Auth (`[auth.captcha]` provider turnstile dans `config.toml`, secret via variable d'environnement, jamais en clair) ; front : widget Turnstile avant `signInAnonymously({ options:{ captchaToken } })` si `NEXT_PUBLIC_TURNSTILE_SITE_KEY` est défini (absent en dev = pas de widget). Limite d'inscriptions anonymes par IP relevée et documentée (NAT de campus) ; le captcha compense.
- Les limiteurs maison (`fl_rate_limit`) ne bloquent jamais une communauté entière sur IP commune : limites par compte/visiteur, pas par IP seule.
- **En-têtes** (`next.config.ts` `headers()`) : CSP (autorise Supabase, Turnstile, Google OAuth, polices locales), HSTS, X-Frame-Options/`frame-ancestors`, X-Content-Type-Options, Referrer-Policy, Permissions-Policy. Test unitaire dédié.
- **Seed démo** (`demo2026` + 25 faux comptes) : garde explicite dans `supabase/seed/dev.sql` (échoue si non local), exclu de toute procédure de mise en ligne, et refus serveur du code démo en production (`VERCEL_ENV=production`).
- Admin : vérification d'identité Google serveur conservée (`getUser` strict). RLS : revue de toutes les tables, aucune donnée sensible vers le front.

## 3. Contrat DB ↔ BACK (à tenir à jour par DB dans `docs/DB-CONTRACT.md`)

DB publie en **premier** (avant les migrations détaillées) `docs/DB-CONTRACT.md` : signatures finales des fonctions nouvelles/modifiées, forme des JSON retournés, codes d'erreur (`fl_err`), valeurs d'enum.
Noms imposés (pour que BACK avance en parallèle) :

| Besoin | Fonction / objet |
| --- | --- |
| Signalement | `fl_report(p_user, p_kind, p_target, p_now)` → `{ "quarantined": bool, "reportCount": int }` (compat : `autoRemoved` toujours `false`) |
| Décision admin | `fl_admin_resolve_report(p_id, p_action, p_actor, …)` actions `dismiss`/`restore_member`/`remove_member` ; erreur `forbidden` si non admin |
| Lecture dossiers | `fl_admin_reports(...)` admin seulement ; ajoute `quarantinedUntil`, `eligibleReporters` |
| Journal | `admin_audit_log` ; `fl_admin_audit_list(p_limit int default 50, p_before bigint default null)` ; `fl_audit(p_actor uuid, p_action text, p_target uuid default null, p_promo uuid default null, p_report uuid default null, p_details jsonb default '{}')` interne |
| Événements | `fl_record_event(p_user, p_visitor, p_event, p_now, p_link_kind default null, p_referrer default null)` (signature étendue, compatible) |
| Visite via lien | `fl_promo_by_invite(...)` renvoie aussi `linkKind`; l'écriture `referral_visit` se fait via `fl_record_event` depuis la route |
| KPI | `fl_admin_kpis(p_days, p_now)` renvoie en plus `growth` et `retention` (voir §2) |
| Push | `fl_push_plan` / `fl_push_reserve` : catégorie `new_kudo`, plafond 2/jour, heures calmes Abidjan, un envoi par lot |
| État membre | `fl_get_me` ajoute `membershipStatus` (`active`/`quarantined`/`removed`) et `quarantinedUntil` |

## 4. Tâches par agent (ordre conseillé)

### DB
1. `docs/DB-CONTRACT.md` (squelette dès le départ, complété ensuite). 2. Test d'exploitation F1/F2/F3 **avant** correction (reprendre les PoC de l'audit : `/tmp/claude-0/s/116652624669/scratchpad/zz-audit-poc.test.ts` s'il existe, sinon les réécrire), puis corrections.
3. Migrations : durcissement F2 ; genre nullable + suppression indices ; crédits supprimés ; règle 48 h/classement retirés ; quarantaine + éligibilité signaleur + plafond ; `admin_audit_log` + instrumentation de **toutes** les fonctions `fl_admin_*` ;
   événements étendus + attribution + KPI + rétention ; push (catégorie, plafond, lots, Abidjan) ; jetons de lien ≥ 12 caractères ; paramètres captcha/auth dans `config.toml` ; garde du seed démo ; vérifier le bucket `avatars` privé.
4. Tests SQL pour les points 1–9, 12, 13, 15, 16 de la spec (liste en §6) + conservation des 219 tests (adapter ceux qui testent des comportements supprimés, en consignant chaque changement).
5. Revue RLS table par table (consigner le résultat dans `DB-CONTRACT.md`).

### BACK
1. Sans attendre DB : contrat v2 (`types.ts`, `schemas.ts`, `CONTRACT.md`), suppression `/api/leaderboard`, drapeau `PHOTOS_ENABLED` (410), retrait genre/indices/crédits des schémas et services, textes push « Kudo » (`push-messages.ts`), garde démo prod, en-têtes de sécurité + test, `.env.example`.
2. Après `DB-CONTRACT.md` : routes/services pour quarantaine, audit (`GET /api/admin/audit`), reports admin-only, KPI étendus, événements d'attribution (`/j/[code]` + `by-invite` + `join` + session) avec cookie visiteur existant, push (Nouveau Kudo, opt-in), callback Google (même compte), `scripts/smoke.mjs` mis à jour.
3. Tests API : points 10, 11, 12–14 de la spec côté HTTP ; test « scan » qui échoue si un JSON client contient `vote_id`, `voterId`, `voter_id`, `hint`, `gender`.

### FRONT
1. Rebrand complet (titre, manifest, métadonnées OpenGraph, `sw.js`, cartes de partage, textes, pages légales avec mention « à valider juridiquement », admin). 2. Onboarding prénom + 18+ + Turnstile conditionnel ; rattachement Google dans Réglages (« Sécuriser mon compte »).
3. Retrait : classement, indices, photos (avatars graphiques), crédits/déblocage par invitation (l'écran de pause = compte à rebours + invitation de partage **sans promesse de déblocage**). 4. États quarantaine/retrait. 5. Opt-in notification « Nouveau Kudo » + explication heures calmes.
6. Partage : `share_intent` (jamais présenté comme preuve de diffusion). 7. Admin : signalements (admin), journal, KPI croissance/rétention ; onglet photos masqué ; l'ambassadeur ne voit plus les signalements. 8. Mock (`src/lib/api/mock`) aligné sur le contrat v2. 9. Captures Playwright (mobile 390 px + desktop) clair par défaut (thème clair prioritaire).

## 5. Questions (orchestrateur)
Reformulation des 16 questions ciblées par genre (n° 2, 3, 7, 8, 14, 15, 19, 20, 33, 34, 53, 54, 75, 76, 96, 97) en « Tous », audit des 100, régénération du Markdown, plan d'ajout de 50 questions avant la semaine 2. Le sélecteur continue de préférer les questions non récentes sans jamais bloquer si le stock inédit est épuisé.

## 6. Matrice des tests exigés (spec §10)
1 trois faux comptes récents ne retirent personne · 2 signalements < 48 h ignorés · 3 une cible = un signalement par compte · 4 plafond 3/jour · 5 3 signalements éligibles = quarantaine 24 h sans suppression · 6 admin examine/lève (journalisé) ·
7 fonction `SECURITY DEFINER` future non exécutable · 8 `anon`/`authenticated` sans accès aux fonctions sensibles · 9 parrainage multiplié sans contournement de la pause · 10 Google rattaché sans perte de données · 11 aucun vote visible côté utilisateur ·
12 pas de notification en heures calmes · 13 plafond quotidien · 14 attribution correcte des deux liens · 15 communauté active à 20 · 16 sessions sans invitation.
