-- =====================================================================
-- Flamme — sécurité : RLS activée partout, refus par défaut.
--
-- Le front ne lit JAMAIS la base : tout passe par les Route Handlers
-- (clé service, qui contourne la RLS). Cette couche est une défense en
-- profondeur au cas où la clé publique (anon) serait utilisée directement
-- contre l'API de données :
--   * `anon` : aucun accès à rien ;
--   * `authenticated` : son profil + les membres de sa promo (colonnes
--     non sensibles uniquement), les questions actives, ses flammes
--     livrées SANS lien vers le votant, ses sessions, ses relations,
--     ses blocages. Aucune écriture.
--   * `votes`, `reports`, `events`, `push_*`, `invites`, `settings`,
--     `rate_limits`, `forbidden_names`, `staff`... : aucune politique =
--     aucun accès pour les rôles client.
-- =====================================================================

-- Fonctions d'aide pour les politiques (schéma privé, non exposé par l'API)
create schema if not exists app_private;
revoke all on schema app_private from public;
grant usage on schema app_private to authenticated, service_role;

create or replace function app_private.my_promo_ids()
returns setof uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select m.promo_id from public.memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
$$;

create or replace function app_private.promo_mate_ids()
returns setof uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select m2.user_id
  from public.memberships m1
  join public.memberships m2 on m2.promo_id = m1.promo_id and m2.status = 'active'
  where m1.user_id = (select auth.uid()) and m1.status = 'active'
$$;

revoke all on function app_private.my_promo_ids() from public, anon;
revoke all on function app_private.promo_mate_ids() from public, anon;
grant execute on function app_private.my_promo_ids() to authenticated, service_role;
grant execute on function app_private.promo_mate_ids() to authenticated, service_role;

-- RLS sur TOUTES les tables du schéma public
alter table public.settings enable row level security;
alter table public.questions enable row level security;
alter table public.promos enable row level security;
alter table public.profiles enable row level security;
alter table public.invites enable row level security;
alter table public.memberships enable row level security;
alter table public.invite_unlocks enable row level security;
alter table public.relations enable row level security;
alter table public.blocks enable row level security;
alter table public.poll_sessions enable row level security;
alter table public.session_items enable row level security;
alter table public.votes enable row level security;
alter table public.flames enable row level security;
alter table public.draw_counts enable row level security;
alter table public.reports enable row level security;
alter table public.events enable row level security;
alter table public.activity_days enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.push_log enable row level security;
alter table public.rate_limits enable row level security;
alter table public.forbidden_names enable row level security;
alter table public.staff enable row level security;

-- Privilèges : on retire tout aux rôles client, puis on redonne le strict nécessaire.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant usage on schema public to anon, authenticated, service_role;

-- Lectures (colonnes non sensibles uniquement)
grant select (id, display_name, class_nickname, gender, photo_status, photo_updated_at, created_at)
  on public.profiles to authenticated;
grant select (user_id, promo_id, role, status, joined_at) on public.memberships to authenticated;
grant select on public.promos to authenticated;
grant select (id, text, theme, audience) on public.questions to authenticated;
grant select (id, recipient_id, question_id, kind, deliver_at, seen_at, shared_at) on public.flames to authenticated;
grant select (id, user_id, promo_id, total, started_at, finished_at) on public.poll_sessions to authenticated;
grant select on public.relations to authenticated;
grant select on public.blocks to authenticated;

-- Politiques (aucune écriture : tout passe par le serveur)
create policy profiles_select_self_or_promo on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or id in (select app_private.promo_mate_ids()));

create policy memberships_select_self_or_promo on public.memberships
  for select to authenticated
  using (user_id = (select auth.uid()) or user_id in (select app_private.promo_mate_ids()));

create policy promos_select_mine on public.promos
  for select to authenticated
  using (id in (select app_private.my_promo_ids()));

create policy questions_select_active on public.questions
  for select to authenticated
  using (active and not is_system and deleted_at is null);

-- Une flamme n'est visible que de son destinataire, une fois sa livraison échue.
-- La colonne vote_id (lien vers le votant) n'est pas accordée.
create policy flames_select_own_delivered on public.flames
  for select to authenticated
  using (recipient_id = (select auth.uid()) and deliver_at <= now());

create policy poll_sessions_select_own on public.poll_sessions
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy relations_select_own on public.relations
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy blocks_select_own on public.blocks
  for select to authenticated
  using (blocker_id = (select auth.uid()));
