-- =====================================================================
-- Flamme — vérification manuelle des photos (interim sans modération automatique)
-- et heures calmes réglables des notifications.
--
-- * fl_admin_photos        : file des photos à vérifier (admin : toutes ; ambassadeur : sa promo)
-- * fl_admin_photo_review  : approuver (statut `approved`) ou refuser (photo retirée, statut `rejected`)
-- * fl_settings_json / fl_admin_settings_update : + pushQuietStartHour / pushQuietEndHour
-- La fin du fichier réapplique le verrouillage des fonctions `fl_*` (voir …099900_hardening).
-- =====================================================================

create index if not exists profiles_photo_review_idx
  on public.profiles (photo_updated_at, id)
  where photo_path is not null and photo_status in ('unchecked', 'approved');

create or replace function public.fl_admin_photos(
  p_actor uuid, p_is_admin boolean, p_status text default 'unchecked'
)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_res jsonb;
begin
  if p_status not in ('unchecked', 'approved') then
    perform fl_err('validation', 'Statut inconnu.');
  end if;
  select coalesce(jsonb_agg(x.item order by x.at, x.uid), '[]'::jsonb)
    into v_res
  from (
    select p.photo_updated_at as at, p.id as uid,
           jsonb_build_object(
             'userId', p.id,
             'displayName', p.display_name,
             'photoV', (extract(epoch from p.photo_updated_at) * 1000)::bigint,
             'promoId', pr.id,
             'promoLabel', fl_label(pr),
             'createdAt', p.photo_updated_at) as item
    from profiles p
    join memberships m on m.user_id = p.id
    join promos pr on pr.id = m.promo_id
    where p.photo_path is not null
      and p.photo_status = p_status
      and fl_can_moderate(p_actor, p_is_admin, m.promo_id)
    order by p.photo_updated_at, p.id
    limit 200
  ) x;
  return v_res;
end
$$;

-- approve : la photo est validée (les signalements « photo inappropriée » ouverts sont classés sans suite).
-- reject  : la photo est retirée (chemin renvoyé pour suppression dans le stockage) et les signalements sont clos.
create or replace function public.fl_admin_photo_review(
  p_actor uuid, p_is_admin boolean, p_user uuid, p_action text, p_now timestamptz default now()
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  p public.profiles;
  v_promo uuid;
  v_old text;
begin
  if p_action not in ('approve', 'reject') then
    perform fl_err('validation', 'Action inconnue.');
  end if;
  select * into p from profiles where id = p_user for update;
  if not found or p.photo_path is null then
    perform fl_err('not_found', 'Aucune photo à vérifier.');
  end if;
  select promo_id into v_promo from memberships where user_id = p_user;
  if not p_is_admin and (v_promo is null or not fl_can_moderate(p_actor, false, v_promo)) then
    perform fl_err('forbidden', 'Tu ne peux pas vérifier cette photo.');
  end if;

  if p_action = 'approve' then
    if p.photo_status not in ('unchecked', 'approved') then
      perform fl_err('conflict', 'Cette photo a déjà été retirée.');
    end if;
    update profiles set photo_status = 'approved' where id = p_user;
    update reports set status = 'dismissed', resolved_at = p_now, resolved_by = p_actor
    where target_user_id = p_user and kind = 'inappropriate_photo' and status = 'open';
    return jsonb_build_object('oldPath', null);
  end if;

  v_old := p.photo_path;
  update profiles
  set photo_path = null, photo_status = 'rejected', photo_updated_at = p_now
  where id = p_user;
  update reports set status = 'actioned', resolved_at = p_now, resolved_by = p_actor
  where target_user_id = p_user and kind = 'inappropriate_photo' and status = 'open';
  return jsonb_build_object('oldPath', v_old);
end
$$;

-- Réglages : ajout des heures calmes (lecture et écriture)
create or replace function public.fl_settings_json()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'openThreshold', s.open_threshold,
    'questionsPerSession', s.questions_per_session,
    'pauseMinutes', s.pause_minutes,
    'minHintGroupSize', s.min_hint_group_size,
    'reportsBeforeRemoval', s.reports_before_removal,
    'newAccountVoteDelayHours', s.new_account_vote_delay_hours,
    'hintRequiresNotifications', s.hint_requires_notifications,
    'flameDeliveryDelayHoursMin', s.flame_delivery_delay_hours_min,
    'flameDeliveryDelayHoursMax', s.flame_delivery_delay_hours_max,
    'flameBatchMinutes', s.flame_batch_minutes,
    'minDrawsPerWeek', s.min_draws_per_week,
    'widenAfterDays', s.widen_after_days,
    'welcomeFlameEnabled', s.welcome_flame_enabled,
    'pushFlameEnabled', s.push_flame_enabled,
    'pushQuietStartHour', s.push_quiet_start_hour,
    'pushQuietEndHour', s.push_quiet_end_hour
  )
  from settings s
$$;

create or replace function public.fl_admin_settings_update(p_patch jsonb, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  r record;
begin
  update settings set
    open_threshold = coalesce((p_patch ->> 'openThreshold')::int, open_threshold),
    questions_per_session = coalesce((p_patch ->> 'questionsPerSession')::int, questions_per_session),
    pause_minutes = coalesce((p_patch ->> 'pauseMinutes')::int, pause_minutes),
    min_hint_group_size = coalesce((p_patch ->> 'minHintGroupSize')::int, min_hint_group_size),
    reports_before_removal = coalesce((p_patch ->> 'reportsBeforeRemoval')::int, reports_before_removal),
    new_account_vote_delay_hours = coalesce((p_patch ->> 'newAccountVoteDelayHours')::int, new_account_vote_delay_hours),
    hint_requires_notifications = coalesce((p_patch ->> 'hintRequiresNotifications')::boolean, hint_requires_notifications),
    flame_delivery_delay_hours_min = coalesce((p_patch ->> 'flameDeliveryDelayHoursMin')::numeric, flame_delivery_delay_hours_min),
    flame_delivery_delay_hours_max = coalesce((p_patch ->> 'flameDeliveryDelayHoursMax')::numeric, flame_delivery_delay_hours_max),
    flame_batch_minutes = coalesce((p_patch ->> 'flameBatchMinutes')::int, flame_batch_minutes),
    min_draws_per_week = coalesce((p_patch ->> 'minDrawsPerWeek')::int, min_draws_per_week),
    widen_after_days = coalesce((p_patch ->> 'widenAfterDays')::int, widen_after_days),
    welcome_flame_enabled = coalesce((p_patch ->> 'welcomeFlameEnabled')::boolean, welcome_flame_enabled),
    push_flame_enabled = coalesce((p_patch ->> 'pushFlameEnabled')::boolean, push_flame_enabled),
    push_quiet_start_hour = coalesce((p_patch ->> 'pushQuietStartHour')::int, push_quiet_start_hour),
    push_quiet_end_hour = coalesce((p_patch ->> 'pushQuietEndHour')::int, push_quiet_end_hour),
    updated_at = p_now;
  -- un seuil abaissé peut ouvrir des promos tout de suite
  for r in select id from promos loop
    perform fl_refresh_open(r.id, false, p_now);
  end loop;
  return fl_settings_json();
end
$$;

-- Verrouillage : toute fonction `fl_*` n'est appelable que par `service_role`.
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'fl\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end
$$;
