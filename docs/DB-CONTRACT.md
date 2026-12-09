# DB-CONTRACT — contrat base de données KUDO (Agent DB → Agent BACK)

> **Statut : SQUELETTE (v0)** — signatures imposées par `docs/KUDO-PLAN.md` §3. Les sections marquées `[À CONFIRMER]`
> sont mises à jour par l'agent DB au fil des migrations (`supabase/migrations/20261210…`). Les signatures listées ici sont
> **stables** : seuls des paramètres avec `default` peuvent s'ajouter.

Toutes les fonctions `fl_*` sont `SECURITY DEFINER`, `search_path = public, pg_temp`, **exécutables par `service_role` uniquement**
(le serveur Next.js les appelle avec la clé service ; jamais `anon`/`authenticated`). Voir « Exceptions de privilèges ».

## 1. Signatures imposées

| Besoin | Signature | Retour |
| --- | --- | --- |
| Signalement | `fl_report(p_user uuid, p_kind text, p_target uuid, p_now timestamptz default now())` | `{ "quarantined": bool, "reportCount": int }` (compat : `autoRemoved` = `false` toujours) |
| Décision admin | `fl_admin_resolve_report(p_id bigint, p_action text, p_actor uuid, …)` | actions `dismiss` / `restore_member` / `remove_member` ; erreur `forbidden` si non admin `[À CONFIRMER : paramètres finaux]` |
| Lecture dossiers | `fl_admin_reports(...)` | admin seulement ; ajoute `quarantinedUntil`, `eligibleReporters` `[À CONFIRMER]` |
| Journal (lecture) | `fl_admin_audit_list(p_limit int default 50, p_before bigint default null)` | liste d'entrées `admin_audit_log` (plus récentes d'abord) `[À CONFIRMER]` |
| Journal (écriture, interne) | `fl_audit(p_actor uuid, p_action text, p_target uuid default null, p_promo uuid default null, p_report uuid default null, p_details jsonb default '{}')` | `void` ; jamais appelée par le serveur Next |
| Événements | `fl_record_event(p_user uuid, p_visitor text, p_event text, p_now timestamptz default now(), p_link_kind text default null, p_referrer uuid default null)` | `void`/`jsonb` `[À CONFIRMER]` |
| Visite via lien | `fl_promo_by_invite(...)` | renvoie aussi `linkKind` (`personal` / `community`) |
| KPI | `fl_admin_kpis(p_days int, p_now timestamptz)` | ajoute `growth` et `retention` `[À CONFIRMER : forme JSON]` |
| Push | `fl_push_plan` / `fl_push_reserve` | catégorie `new_kudo`, 2/jour toutes catégories, heures calmes 22–7 Africa/Abidjan, un envoi par lot `[À CONFIRMER]` |
| État membre | `fl_get_me(...)` | ajoute `membershipStatus` (`active`/`quarantined`/`removed`) et `quarantinedUntil` |

## 2. Codes d'erreur (`fl_err`) `[À CONFIRMER]`

À compléter : `forbidden`, `rate_limited`, `not_found`, … (liste finale après migrations).

## 3. Exceptions de privilèges (documentées)

`[À CONFIRMER]` — les seules fonctions exécutables par `anon`/`authenticated` sont les deux aides RLS de `app_private`
(liste finale ci-dessous une fois la migration de durcissement écrite). Le test `tests/backend/sql-privileges.test.ts` lit cette liste.

## 4. Revue RLS table par table `[À FAIRE]`

## 5. Audit d'anonymat des JSON `[À FAIRE]`
