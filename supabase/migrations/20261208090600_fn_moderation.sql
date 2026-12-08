-- =====================================================================
-- Flamme — logique métier (5/7) : signalements, blocages, modération
-- =====================================================================

-- Signalement d'un camarade.
--  * 3 signalements DISTINCTS (réglable) « pas de ma promo » / « faux profil »
--    = retrait automatique en attente de l'ambassadeur ;
--  * 3 signalements « photo inappropriée » = photo masquée ;
--  * « réclamer son nom » : file prioritaire, pas de retrait automatique.
-- Un même joueur ne peut pas signaler deux fois la même cible pour le même motif.
create or replace function public.fl_report(p_user uuid, p_kind text, p_target uuid, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  m public.memberships;
  tm public.memberships;
  s public.settings;
  v_n int := 0;
  v_auto boolean := false;
begin
  m := fl_active_membership(p_user);
  if p_kind not in ('fake_profile', 'not_in_promo', 'claim_name', 'inappropriate_photo') then
    perform fl_err('validation', 'Motif de signalement inconnu.');
  end if;
  if p_target = p_user then
    perform fl_err('validation', 'Tu ne peux pas te signaler toi-même.');
  end if;
  select * into tm from memberships where user_id = p_target;
  if not found or tm.promo_id not in (select fl_pool_promo_ids(m.promo_id)) then
    perform fl_err('not_found', 'Personne introuvable dans ta promo.');
  end if;
  select * into s from settings;

  insert into reports (reporter_id, target_user_id, promo_id, kind, created_at)
  values (p_user, p_target, tm.promo_id, p_kind, p_now)
  on conflict (reporter_id, target_user_id, kind) do nothing;

  if p_kind in ('not_in_promo', 'fake_profile') then
    select count(distinct r.reporter_id) into v_n
    from reports r
    where r.target_user_id = p_target and r.status = 'open' and r.kind in ('not_in_promo', 'fake_profile');
    if v_n >= s.reports_before_removal and tm.status = 'active' and tm.role <> 'ambassador' then
      update memberships
      set status = 'removed', removed_reason = 'auto_reports', removed_at = p_now
      where user_id = p_target;
      v_auto := true;
    end if;
  elsif p_kind = 'inappropriate_photo' then
    select count(distinct r.reporter_id) into v_n
    from reports r
    where r.target_user_id = p_target and r.status = 'open' and r.kind = 'inappropriate_photo';
    if v_n >= s.reports_before_removal then
      update profiles set photo_status = 'removed'
      where id = p_target and photo_status in ('unchecked', 'approved');
    end if;
  else
    select count(distinct r.reporter_id) into v_n
    from reports r
    where r.target_user_id = p_target and r.status = 'open' and r.kind = p_kind;
  end if;

  return jsonb_build_object('autoRemoved', v_auto, 'reportCount', v_n);
end
$$;

create or replace function public.fl_block(p_user uuid, p_target uuid, p_now timestamptz default now())
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  m public.memberships;
begin
  m := fl_active_membership(p_user);
  if p_target = p_user then
    perform fl_err('validation', 'Tu ne peux pas te bloquer toi-même.');
  end if;
  if not exists (
    select 1 from memberships tm
    where tm.user_id = p_target and tm.promo_id in (select fl_pool_promo_ids(m.promo_id))
  ) then
    perform fl_err('not_found', 'Personne introuvable dans ta promo.');
  end if;
  insert into blocks (blocker_id, blocked_id, created_at)
  values (p_user, p_target, p_now)
  on conflict do nothing;
end
$$;

-- Un acteur peut-il modérer cette promo ? (admin, ou ambassadeur actif de la promo)
create or replace function public.fl_can_moderate(p_actor uuid, p_is_admin boolean, p_promo uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select p_is_admin or exists (
    select 1 from memberships m
    where m.user_id = p_actor and m.role = 'ambassador' and m.status = 'active' and m.promo_id = p_promo
  )
$$;

-- File de signalements (une ligne par cible et par statut). Faux profils et
-- réclamations de nom en premier. Ambassadeur : sa promo seulement.
create or replace function public.fl_admin_reports(
  p_actor uuid, p_is_admin boolean, p_status text default 'open', p_now timestamptz default now()
)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_res jsonb;
begin
  if p_status not in ('open', 'dismissed', 'actioned') then
    perform fl_err('validation', 'Statut inconnu.');
  end if;
  with grp as (
    select r.target_user_id, r.promo_id, r.status,
           (array_agg(r.id order by r.created_at desc))[1] as id,
           count(distinct r.reporter_id)::int as cnt,
           min(r.created_at) as first_at,
           case
             when bool_or(r.kind = 'fake_profile') then 'fake_profile'
             when bool_or(r.kind = 'claim_name') then 'claim_name'
             when bool_or(r.kind = 'inappropriate_photo') then 'inappropriate_photo'
             else 'not_in_promo'
           end as kind
    from reports r
    where r.status = p_status
      and (p_is_admin or r.promo_id in (
            select m.promo_id from memberships m
            where m.user_id = p_actor and m.role = 'ambassador' and m.status = 'active'))
    group by r.target_user_id, r.promo_id, r.status
  )
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'id', g.id,
             'kind', g.kind,
             'status', g.status,
             'promoId', g.promo_id,
             'targetUserId', g.target_user_id,
             'targetDisplayName', p.display_name,
             'photoV', case when p.photo_status in ('unchecked', 'approved')
                            then (extract(epoch from p.photo_updated_at) * 1000)::bigint end,
             'reportCount', g.cnt,
             'createdAt', g.first_at)
           order by (g.kind in ('fake_profile', 'claim_name')) desc, g.cnt desc, g.first_at),
         '[]'::jsonb)
    into v_res
  from grp g
  left join profiles p on p.id = g.target_user_id;
  return v_res;
end
$$;

-- Traitement d'un signalement : s'applique à tous les signalements ouverts de la cible.
--   dismiss        : classer sans suite (restaure un retrait automatique)
--   remove_member  : retirer la personne de la promo
--   restore_member : la remettre dans la promo
--   remove_photo   : masquer sa photo (ajout au contrat)
create or replace function public.fl_admin_resolve_report(
  p_actor uuid, p_is_admin boolean, p_report uuid, p_action text, p_now timestamptz default now()
)
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  r public.reports;
  tm public.memberships;
begin
  if p_action not in ('dismiss', 'remove_member', 'restore_member', 'remove_photo') then
    perform fl_err('validation', 'Action inconnue.');
  end if;
  select * into r from reports where id = p_report;
  if not found then
    perform fl_err('not_found', 'Signalement introuvable.');
  end if;
  if not fl_can_moderate(p_actor, p_is_admin, r.promo_id) then
    perform fl_err('forbidden', 'Tu ne peux pas traiter ce signalement.');
  end if;
  select * into tm from memberships where user_id = r.target_user_id;

  if p_action = 'dismiss' then
    update reports set status = 'dismissed', resolved_at = p_now, resolved_by = p_actor
    where target_user_id = r.target_user_id and promo_id = r.promo_id and status = 'open';
    if found and tm.user_id is not null and tm.status = 'removed' and tm.removed_reason = 'auto_reports' then
      update memberships set status = 'active', removed_reason = null, removed_at = null
      where user_id = tm.user_id;
    end if;
    update profiles set photo_status = 'unchecked'
    where id = r.target_user_id and photo_status = 'removed' and photo_path is not null
      and not exists (
        select 1 from reports x
        where x.target_user_id = r.target_user_id and x.kind = 'inappropriate_photo' and x.status = 'actioned');

  elsif p_action = 'remove_member' then
    if tm.user_id is null then
      perform fl_err('not_found', 'Membre introuvable.');
    end if;
    if tm.role = 'ambassador' and not p_is_admin then
      perform fl_err('forbidden', 'Seul un admin peut retirer un ambassadeur.');
    end if;
    update memberships
    set status = 'removed', removed_reason = 'moderator', removed_at = p_now, role = 'player'
    where user_id = tm.user_id;
    update reports set status = 'actioned', resolved_at = p_now, resolved_by = p_actor
    where target_user_id = r.target_user_id and promo_id = r.promo_id and status = 'open';

  elsif p_action = 'restore_member' then
    if tm.user_id is null then
      perform fl_err('not_found', 'Membre introuvable.');
    end if;
    update memberships set status = 'active', removed_reason = null, removed_at = null
    where user_id = tm.user_id;
    update reports set status = 'dismissed', resolved_at = p_now, resolved_by = p_actor
    where target_user_id = r.target_user_id and promo_id = r.promo_id and status = 'open';

  else -- remove_photo
    update profiles set photo_status = 'removed'
    where id = r.target_user_id and photo_status in ('unchecked', 'approved');
    update reports set status = 'actioned', resolved_at = p_now, resolved_by = p_actor
    where target_user_id = r.target_user_id and promo_id = r.promo_id and status = 'open';
  end if;
end
$$;
