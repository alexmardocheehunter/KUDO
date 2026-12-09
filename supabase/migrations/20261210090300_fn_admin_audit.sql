-- =====================================================================
-- KUDO — journal d'administration branché sur TOUTES les fonctions `fl_admin_*` qui modifient des données
--
-- Chaque fonction reçoit `p_actor uuid default null` (dernier paramètre ; l'identité vient de la session
-- admin vérifiée côté serveur) et écrit une ligne dans `admin_audit_log` via `fl_audit`.
-- Les anciennes signatures sont remplacées (DROP FUNCTION des seules fonctions, aucune donnée touchée) : un
-- appel existant, avec ou sans `p_actor`, reste valide grâce au `default null`.
-- Exception documentée : `fl_admin_touch_staff` (enregistre la dernière connexion admin, pas une mutation métier).
-- Rappel : un ambassadeur n'a plus accès aux signalements (voir 20261210090200_fn_quarantine_audit.sql).
-- =====================================================================

drop function if exists public.fl_admin_questions_create(jsonb);
drop function if exists public.fl_admin_question_update(uuid, jsonb);
drop function if exists public.fl_admin_question_delete(uuid, timestamptz);
drop function if exists public.fl_admin_promo_create(jsonb, timestamptz);
drop function if exists public.fl_admin_promo_update(uuid, jsonb, timestamptz);
drop function if exists public.fl_admin_set_ambassador(uuid, uuid);
drop function if exists public.fl_admin_remove_ambassador(uuid, uuid);
drop function if exists public.fl_admin_settings_update(jsonb, timestamptz);

-- ---------------------------------------------------------------------
-- Questions
-- ---------------------------------------------------------------------
create or replace function public.fl_admin_questions_create(p_items jsonb, p_actor uuid default null)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_res jsonb;
begin
  with ins as (
    insert into questions (text, theme, audience, active)
    select x.text, x.theme, coalesce(x.audience, 'all'), coalesce(x.active, false)
    from jsonb_to_recordset(p_items) as x(text text, theme text, audience text, active boolean)
    on conflict do nothing
    returning *
  )
  select coalesce(jsonb_agg(
    jsonb_build_object('id', i.id, 'text', i.text, 'theme', i.theme, 'audience', i.audience,
                       'active', i.active, 'createdAt', i.created_at) order by i.created_at, i.text), '[]'::jsonb)
    into v_res
  from ins i;
  perform fl_audit(p_actor, 'question_create', null, null, null,
                   jsonb_build_object('count', jsonb_array_length(v_res),
                                      'ids', (select coalesce(jsonb_agg(e -> 'id'), '[]'::jsonb) from jsonb_array_elements(v_res) e)));
  return v_res;
end
$$;

create or replace function public.fl_admin_question_update(p_id uuid, p_patch jsonb, p_actor uuid default null)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  q public.questions;
begin
  update questions set
    text = coalesce(p_patch ->> 'text', text),
    theme = coalesce(p_patch ->> 'theme', theme),
    audience = coalesce(p_patch ->> 'audience', audience),
    active = coalesce((p_patch ->> 'active')::boolean, active)
  where id = p_id and not is_system and deleted_at is null
  returning * into q;
  if not found then
    perform fl_err('not_found', 'Question introuvable.');
  end if;
  perform fl_audit(p_actor, 'question_update', null, null, null,
                   jsonb_build_object('id', p_id, 'fields', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(p_patch) k)));
  return jsonb_build_object('id', q.id, 'text', q.text, 'theme', q.theme, 'audience', q.audience,
                            'active', q.active, 'createdAt', q.created_at);
end
$$;

create or replace function public.fl_admin_question_delete(p_id uuid, p_now timestamptz default now(), p_actor uuid default null)
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_soft boolean;
begin
  if not exists (select 1 from questions where id = p_id and not is_system and deleted_at is null) then
    perform fl_err('not_found', 'Question introuvable.');
  end if;
  v_soft := exists (select 1 from session_items where question_id = p_id)
         or exists (select 1 from votes where question_id = p_id)
         or exists (select 1 from flames where question_id = p_id);
  if v_soft then
    update questions set active = false, deleted_at = p_now where id = p_id;
  else
    delete from questions where id = p_id;
  end if;
  perform fl_audit(p_actor, 'question_delete', null, null, null, jsonb_build_object('id', p_id, 'archived', v_soft));
end
$$;

-- ---------------------------------------------------------------------
-- Promos (communautés)
-- ---------------------------------------------------------------------
create or replace function public.fl_admin_promo_create(p_data jsonb, p_now timestamptz default now(), p_actor uuid default null)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  pr public.promos;
begin
  begin
    insert into promos (etablissement, filiere, niveau, annee, open_threshold, scope, created_at)
    values (
      p_data ->> 'etablissement', p_data ->> 'filiere', p_data ->> 'niveau', p_data ->> 'annee',
      (p_data ->> 'openThreshold')::int, coalesce(p_data ->> 'scope', 'promo'), p_now)
    returning * into pr;
  exception when unique_violation then
    perform fl_err('conflict', 'Cette promo existe déjà.');
  end;
  perform fl_create_invite(pr.id, null);
  perform fl_audit(p_actor, 'promo_create', null, pr.id, null, jsonb_build_object('label', fl_label(pr)));
  return fl_admin_promo_row(pr.id, p_now);
end
$$;

-- noyau (sans journal) partagé par fl_admin_promo_update et fl_promo_set_scope
create or replace function public.fl_promo_update_core(p_id uuid, p_patch jsonb, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  pr public.promos;
  v_scope text;
begin
  select * into pr from promos where id = p_id for update;
  if not found then
    perform fl_err('not_found', 'Promo introuvable.');
  end if;
  v_scope := coalesce(p_patch ->> 'scope', pr.scope);
  update promos set
    open_threshold = case when p_patch ? 'openThreshold' then (p_patch ->> 'openThreshold')::int else open_threshold end,
    scope = v_scope,
    scope_changed_at = case when v_scope <> pr.scope then p_now else scope_changed_at end
  where id = p_id;
  perform fl_refresh_open(p_id, true, p_now);
  perform fl_refresh_pool_open(p_id, false, p_now);
  return fl_admin_promo_row(p_id, p_now);
end
$$;

create or replace function public.fl_admin_promo_update(p_id uuid, p_patch jsonb, p_now timestamptz default now(), p_actor uuid default null)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  v := fl_promo_update_core(p_id, p_patch, p_now);
  perform fl_audit(p_actor, 'promo_update', null, p_id, null,
                   jsonb_build_object('patch', p_patch));
  return v;
end
$$;

-- L'ambassadeur élargit / resserre le périmètre de SA promo (journalisé avec son identité)
create or replace function public.fl_promo_set_scope(
  p_actor uuid, p_is_admin boolean, p_promo uuid, p_scope text, p_now timestamptz default now()
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  pr public.promos;
  c_scopes constant text[] := array['promo', 'filiere', 'etablissement'];
  v jsonb;
begin
  if p_scope is null or not (p_scope = any (c_scopes)) then
    perform fl_err('validation', 'Périmètre inconnu.');
  end if;
  select * into pr from promos where id = p_promo;
  if not found then
    perform fl_err('not_found', 'Promo introuvable.');
  end if;
  if not fl_can_moderate(p_actor, p_is_admin, p_promo) then
    perform fl_err('forbidden', 'Tu ne peux pas modifier cette promo.');
  end if;
  if not p_is_admin
     and array_position(c_scopes, p_scope) > array_position(c_scopes, pr.scope)
     and not coalesce((fl_promo_public(p_promo, p_now) ->> 'suggestWiden')::boolean, false) then
    perform fl_err('forbidden', 'L''élargissement n''est possible que si la promo reste sous le seuil depuis plusieurs jours.');
  end if;
  v := fl_promo_update_core(p_promo, jsonb_build_object('scope', p_scope), p_now);
  perform fl_audit(p_actor, 'promo_set_scope', null, p_promo, null,
                   jsonb_build_object('from', pr.scope, 'to', p_scope, 'asAdmin', coalesce(p_is_admin, false)));
  return v;
end
$$;

-- ---------------------------------------------------------------------
-- Ambassadeurs, lien de communauté
-- ---------------------------------------------------------------------
create or replace function public.fl_admin_set_ambassador(p_promo uuid, p_user uuid, p_actor uuid default null)
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from memberships where user_id = p_user and promo_id = p_promo and status = 'active'
  ) then
    perform fl_err('not_found', 'Ce joueur n''est pas un membre actif de cette promo.');
  end if;
  update memberships set role = 'player'
  where promo_id = p_promo and role = 'ambassador' and user_id <> p_user;
  update memberships set role = 'ambassador' where user_id = p_user;
  perform fl_audit(p_actor, 'ambassador_set', p_user, p_promo, null, '{}'::jsonb);
end
$$;

create or replace function public.fl_admin_remove_ambassador(p_promo uuid, p_user uuid default null, p_actor uuid default null)
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
begin
  select coalesce(array_agg(user_id), '{}') into v_ids
  from memberships
  where promo_id = p_promo and role = 'ambassador' and (p_user is null or user_id = p_user);
  update memberships set role = 'player'
  where promo_id = p_promo and role = 'ambassador' and (p_user is null or user_id = p_user);
  perform fl_audit(p_actor, 'ambassador_remove', p_user, p_promo, null,
                   jsonb_build_object('removed', to_jsonb(v_ids)));
end
$$;

-- Lien de la promo : lecture libre pour admin / ambassadeur ; création et rotation journalisées
create or replace function public.fl_admin_invite_link(
  p_actor uuid, p_is_admin boolean, p_promo uuid, p_rotate boolean default false
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  inv public.invites;
  v_existed boolean;
begin
  if not exists (select 1 from promos where id = p_promo) then
    perform fl_err('not_found', 'Promo introuvable.');
  end if;
  if not fl_can_moderate(p_actor, p_is_admin, p_promo) then
    perform fl_err('forbidden', 'Accès refusé.');
  end if;
  if p_rotate then
    if not p_is_admin then
      perform fl_err('forbidden', 'Seul un admin peut renouveler le lien.');
    end if;
    update invites set revoked_at = now() where promo_id = p_promo and owner_user_id is null and revoked_at is null;
  end if;
  v_existed := exists (select 1 from invites where promo_id = p_promo and owner_user_id is null and revoked_at is null);
  inv := fl_create_invite(p_promo, null);
  if p_rotate then
    perform fl_audit(p_actor, 'invite_link_rotate', null, p_promo, null, '{}'::jsonb);
  elsif not v_existed then
    perform fl_audit(p_actor, 'invite_link_create', null, p_promo, null, '{}'::jsonb);
  end if;
  return jsonb_build_object('code', inv.code);
end
$$;

-- ---------------------------------------------------------------------
-- Réglages, mots interdits, photos
-- ---------------------------------------------------------------------
create or replace function public.fl_admin_settings_update(p_patch jsonb, p_now timestamptz default now(), p_actor uuid default null)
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
  perform fl_audit(p_actor, 'settings_update', null, null, null, jsonb_build_object('patch', p_patch));
  return fl_settings_json();
end
$$;

create or replace function public.fl_admin_forbidden_add(p_words jsonb, p_actor uuid default null)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_res jsonb;
begin
  insert into forbidden_names (word, created_by)
  select distinct w, p_actor from jsonb_array_elements_text(p_words) as t(w)
  on conflict do nothing;
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'word', f.word) order by f.word), '[]'::jsonb)
    into v_res
  from forbidden_names f
  where f.word in (select jsonb_array_elements_text(p_words));
  perform fl_audit(p_actor, 'forbidden_add', null, null, null, jsonb_build_object('words', p_words));
  return v_res;
end
$$;

-- Vérification manuelle d'une photo (la fonctionnalité photo est désactivée côté API : conservée par prudence)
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
    perform fl_audit(p_actor, 'photo_approve', p_user, v_promo, null, jsonb_build_object('at', p_now));
    return jsonb_build_object('oldPath', null);
  end if;

  v_old := p.photo_path;
  update profiles
  set photo_path = null, photo_status = 'rejected', photo_updated_at = p_now
  where id = p_user;
  update reports set status = 'actioned', resolved_at = p_now, resolved_by = p_actor
  where target_user_id = p_user and kind = 'inappropriate_photo' and status = 'open';
  perform fl_audit(p_actor, 'photo_reject', p_user, v_promo, null, jsonb_build_object('at', p_now));
  return jsonb_build_object('oldPath', v_old);
end
$$;

select app_private.fl_harden_functions();
