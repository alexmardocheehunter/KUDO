-- =====================================================================
-- KUDO — ajouts de schéma (additifs : aucune table ni colonne supprimée, aucune donnée supprimée)
--
--  * genre facultatif (`profiles.gender` nullable) ;
--  * statut de membre `quarantined` + `quarantined_until` ;
--  * `reports.eligible` (le signalement d'un compte récent est enregistré mais ne compte pas) ;
--  * `admin_audit_log` (journal append-only) ;
--  * événements d'attribution (`share_intent`, `referral_visit`, `signup_attributed`, `session_completed`,
--    `referral_qualified`) + colonnes `link_kind` / `referrer_id` ;
--  * catégorie push `new_kudo` ;
--  * `votes.ranked` vaut vrai par défaut (règle des 48 h retirée : tout vote compte dès l'inscription).
-- Les tables `invite_unlocks` (crédits d'invitation) et la colonne `votes.ranked` sont conservées (historique).
-- =====================================================================

-- Genre : plus demandé à l'inscription
alter table public.profiles alter column gender drop not null;
-- le front n'a plus aucune raison de lire le genre
revoke select (gender) on public.profiles from authenticated;

-- Quarantaine
alter table public.memberships drop constraint if exists memberships_status_check;
alter table public.memberships
  add constraint memberships_status_check check (status in ('active', 'quarantined', 'removed'));
alter table public.memberships add column if not exists quarantined_until timestamptz;
alter table public.memberships drop constraint if exists memberships_quarantine_check;
alter table public.memberships
  add constraint memberships_quarantine_check check ((status = 'quarantined') = (quarantined_until is not null));
create index if not exists memberships_quarantine_idx on public.memberships (quarantined_until) where status = 'quarantined';

-- Signalements : éligibilité du signaleur évaluée au moment du signalement (compte auth ≥ 48 h)
alter table public.reports add column if not exists eligible boolean not null default true;
-- un signalement par (signaleur, cible), quel que soit le motif (garde logique dans fl_report ; index si les données le permettent)
do $$
begin
  create unique index if not exists reports_one_per_target_uq on public.reports (reporter_id, target_user_id);
exception when unique_violation then
  raise notice 'reports_one_per_target_uq non créé : des doublons historiques existent (fl_report applique la règle quand même)';
end
$$;

-- Votes : plus de règle des 48 h
alter table public.votes alter column ranked set default true;

-- Journal des actions d'administration (append-only)
create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,                              -- null = système (ex. expiration de quarantaine)
  actor_email text,
  action text not null check (char_length(action) between 2 and 80),
  target_user_id uuid,                        -- volontairement sans clé étrangère : le journal survit aux suppressions de compte
  promo_id uuid,
  report_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_audit_log_created_idx on public.admin_audit_log (id desc);
alter table public.admin_audit_log enable row level security;   -- aucune politique : aucun accès client
revoke all on table public.admin_audit_log from anon, authenticated;
-- le serveur ne lit que par fl_admin_audit_list ; aucune écriture directe possible (trigger ci-dessous)
revoke all on table public.admin_audit_log from service_role;
grant select on table public.admin_audit_log to service_role;

create or replace function public.fl_audit_log_immutable()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'admin_audit_log est en ajout seul (append-only)' using errcode = '42501';
end
$$;
drop trigger if exists admin_audit_log_no_change on public.admin_audit_log;
create trigger admin_audit_log_no_change before update or delete on public.admin_audit_log
  for each row execute function public.fl_audit_log_immutable();
drop trigger if exists admin_audit_log_no_truncate on public.admin_audit_log;
create trigger admin_audit_log_no_truncate before truncate on public.admin_audit_log
  for each statement execute function public.fl_audit_log_immutable();

-- Événements d'attribution
alter table public.events add column if not exists link_kind text check (link_kind in ('personal', 'community'));
alter table public.events add column if not exists referrer_id uuid references public.profiles (id) on delete set null;
alter table public.events drop constraint if exists events_event_check;
alter table public.events add constraint events_event_check check (event in (
  'invite_click', 'join', 'first_vote', 'install_prompt_shown', 'install_accepted',
  'notif_prompt_shown', 'notif_accepted', 'share_clicked', 'share_completed',
  'account_secured', 'return_d7',
  'share_intent', 'referral_visit', 'signup_attributed', 'session_completed', 'referral_qualified'));
drop index if exists public.events_once_user_uq;
create unique index events_once_user_uq on public.events (user_id, event)
  where user_id is not null and event not in ('share_clicked', 'share_completed', 'share_intent', 'referral_visit');
-- une visite par visiteur et par lien
create unique index if not exists events_visit_once_uq on public.events (visitor_id, invite_id)
  where event = 'referral_visit' and invite_id is not null;
-- un visiteur / appareil ne qualifie qu'un parrainage
create unique index if not exists events_qualified_visitor_uq on public.events (visitor_id)
  where event = 'referral_qualified' and visitor_id is not null;
create index if not exists events_referrer_idx on public.events (referrer_id, event) where referrer_id is not null;
create index if not exists flames_seen_idx on public.flames (recipient_id, seen_at) where seen_at is not null;

-- Push : catégorie « Nouveau Kudo » (les anciennes valeurs restent acceptées dans l'historique)
alter table public.push_log drop constraint if exists push_log_kind_check;
alter table public.push_log add constraint push_log_kind_check check (kind in (
  'new_kudo', 'flame_delivered', 'welcome', 'session_ready', 'promo_new_members', 'weekly_leaderboard'));

select app_private.fl_harden_functions();
