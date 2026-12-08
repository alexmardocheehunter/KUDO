-- =====================================================================
-- Flamme — logique métier (6/7) : administration, réglages, indicateurs
-- L'autorisation (admin via ADMIN_EMAILS + compte Google lié, ou
-- ambassadeur de la promo) est vérifiée par le serveur ; les fonctions
-- qui reçoivent `p_is_admin` re-contrôlent l'ambassadeur côté SQL.
-- =====================================================================

create or replace function public.fl_admin_touch_staff(p_user uuid, p_email text)
returns void
language sql volatile security definer
set search_path = public, pg_temp
as $$
  insert into staff (user_id, email) values (p_user, p_email)
  on conflict (user_id) do update set email = excluded.email
$$;

-- ---------------------------------------------------------------------
-- Questions
-- ---------------------------------------------------------------------
-- Le joueur est-il ambassadeur actif d'une promo ? (accès limité aux écrans de modération)
create or replace function public.fl_is_ambassador(p_user uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from memberships m where m.user_id = p_user and m.role = 'ambassador' and m.status = 'active'
  )
$$;

create or replace function public.fl_admin_questions_list()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object('id', q.id, 'text', q.text, 'theme', q.theme, 'audience', q.audience,
                       'active', q.active, 'createdAt', q.created_at)
    order by q.created_at, q.text), '[]'::jsonb)
  from questions q
  where not q.is_system and q.deleted_at is null
$$;

-- Crée une ou plusieurs questions (les doublons sont ignorés). Renvoie les créées.
create or replace function public.fl_admin_questions_create(p_items jsonb)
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
  return v_res;
end
$$;

create or replace function public.fl_admin_question_update(p_id uuid, p_patch jsonb)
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
  return jsonb_build_object('id', q.id, 'text', q.text, 'theme', q.theme, 'audience', q.audience,
                            'active', q.active, 'createdAt', q.created_at);
end
$$;

-- Suppression : définitive si la question n'a jamais servi, sinon logique (archivée)
create or replace function public.fl_admin_question_delete(p_id uuid, p_now timestamptz default now())
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from questions where id = p_id and not is_system and deleted_at is null) then
    perform fl_err('not_found', 'Question introuvable.');
  end if;
  if exists (select 1 from session_items where question_id = p_id)
     or exists (select 1 from votes where question_id = p_id)
     or exists (select 1 from flames where question_id = p_id) then
    update questions set active = false, deleted_at = p_now where id = p_id;
  else
    delete from questions where id = p_id;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- Promos, membres, ambassadeur, lien
-- ---------------------------------------------------------------------
create or replace function public.fl_admin_promo_row(p_promo uuid, p_now timestamptz default now())
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
  pr public.promos;
begin
  v := fl_promo_public(p_promo, p_now);
  select * into pr from promos where id = p_promo;
  return jsonb_build_object(
    'id', v -> 'id',
    'label', v -> 'label',
    'memberCount', v -> 'memberCount',
    'openThreshold', v -> 'openThreshold',
    'isOpen', v -> 'isOpen',
    'scope', v -> 'scope',
    'ambassadorName', v -> 'ambassadorName',
    'createdAt', pr.created_at
  );
end
$$;

create or replace function public.fl_admin_promos_list(p_actor uuid, p_is_admin boolean, p_now timestamptz default now())
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_res jsonb;
begin
  select coalesce(jsonb_agg(fl_admin_promo_row(p.id, p_now) order by p.created_at desc, p.id), '[]'::jsonb)
    into v_res
  from promos p
  where p_is_admin or fl_can_moderate(p_actor, false, p.id);
  return v_res;
end
$$;

create or replace function public.fl_admin_promo_create(p_data jsonb, p_now timestamptz default now())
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
  return fl_admin_promo_row(pr.id, p_now);
end
$$;

create or replace function public.fl_admin_promo_update(p_id uuid, p_patch jsonb, p_now timestamptz default now())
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

create or replace function public.fl_admin_members(p_actor uuid, p_is_admin boolean, p_promo uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_res jsonb;
begin
  if not exists (select 1 from promos where id = p_promo) then
    perform fl_err('not_found', 'Promo introuvable.');
  end if;
  if not fl_can_moderate(p_actor, p_is_admin, p_promo) then
    perform fl_err('forbidden', 'Tu ne peux pas voir les membres de cette promo.');
  end if;
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'userId', p.id,
             'displayName', p.display_name,
             'photoV', case when p.photo_status in ('unchecked', 'approved')
                            then (extract(epoch from p.photo_updated_at) * 1000)::bigint end,
             'role', m.role,
             'status', m.status,
             'joinedAt', m.joined_at)
           order by m.joined_at, p.id), '[]'::jsonb)
    into v_res
  from memberships m
  join profiles p on p.id = m.user_id
  where m.promo_id = p_promo;
  return v_res;
end
$$;

create or replace function public.fl_admin_set_ambassador(p_promo uuid, p_user uuid)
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
end
$$;

create or replace function public.fl_admin_remove_ambassador(p_promo uuid, p_user uuid default null)
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
begin
  update memberships set role = 'player'
  where promo_id = p_promo and role = 'ambassador' and (p_user is null or user_id = p_user);
end
$$;

-- Lien de la promo (à donner à l'ambassadeur). `p_rotate` (admin seulement) révoque l'ancien.
create or replace function public.fl_admin_invite_link(
  p_actor uuid, p_is_admin boolean, p_promo uuid, p_rotate boolean default false
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  inv public.invites;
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
  inv := fl_create_invite(p_promo, null);
  return jsonb_build_object('code', inv.code);
end
$$;

-- ---------------------------------------------------------------------
-- Réglages
-- ---------------------------------------------------------------------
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
    'pushFlameEnabled', s.push_flame_enabled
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
    updated_at = p_now;
  -- un seuil abaissé peut ouvrir des promos tout de suite
  for r in select id from promos loop
    perform fl_refresh_open(r.id, false, p_now);
  end loop;
  return fl_settings_json();
end
$$;

-- ---------------------------------------------------------------------
-- Mots interdits (forme normalisée : voir src/lib/server/names.ts)
-- ---------------------------------------------------------------------
create or replace function public.fl_forbidden_words()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(word order by word), '[]'::jsonb) from forbidden_names
$$;

create or replace function public.fl_admin_forbidden_list()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'word', word) order by word), '[]'::jsonb)
  from forbidden_names
$$;

-- Ajoute des mots (déjà normalisés par le serveur) ; renvoie les lignes correspondantes.
create or replace function public.fl_admin_forbidden_add(p_words jsonb, p_actor uuid default null)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
begin
  insert into forbidden_names (word, created_by)
  select distinct w, p_actor from jsonb_array_elements_text(p_words) as t(w)
  on conflict do nothing;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'word', f.word) order by f.word), '[]'::jsonb)
    from forbidden_names f
    where f.word in (select jsonb_array_elements_text(p_words))
  );
end
$$;

-- ---------------------------------------------------------------------
-- Indicateurs du pilote (6 KPI + entonnoir)
--  * promosOpen : promos ouvertes à l'instant T ;
--  * sharersRate : parmi les joueurs inscrits dans la fenêtre, part ayant partagé ≥ 1 carte ;
--  * newViaSharedLinkRate : parmi les inscriptions de la fenêtre, part venue par le lien
--    personnel d'un joueur (et non par le lien de promo de l'ambassadeur) ;
--  * d7Retention : parmi les joueurs inscrits dans la fenêtre il y a ≥ 7 jours, part revenue
--    à partir du 7e jour (événement `return_d7`, calculé côté serveur) ;
--  * viralCoefficient : inscriptions de la fenêtre venues par lien de joueur ÷ nombre total de joueurs ;
--  * médiane clic → premier vote : sur les joueurs de la fenêtre dont le clic d'invitation est connu.
-- ---------------------------------------------------------------------
create or replace function public.fl_admin_kpis(p_days int default 28, p_now timestamptz default now())
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_since timestamptz := p_now - make_interval(days => p_days);
  v_players_window int;
  v_players_total int;
  v_sharers int;
  v_joins int;
  v_joins_via int;
  v_cohort int;
  v_returned int;
  v_median numeric;
  v_median_n int;
  v_open int;
  v_funnel jsonb;
begin
  select count(*) into v_open from promos where opened_at is not null;
  select count(*) into v_players_total from profiles where created_at <= p_now;
  select count(*) into v_players_window from profiles where created_at >= v_since and created_at <= p_now;

  select count(distinct e.user_id) into v_sharers
  from events e join profiles p on p.id = e.user_id
  where e.event = 'share_completed' and p.created_at >= v_since and p.created_at <= p_now;

  select count(*), count(*) filter (where via_player_link)
    into v_joins, v_joins_via
  from memberships where joined_at >= v_since and joined_at <= p_now;

  select count(*) into v_cohort
  from profiles where created_at >= v_since and created_at <= p_now - interval '7 days';
  select count(*) into v_returned
  from profiles p
  where p.created_at >= v_since and p.created_at <= p_now - interval '7 days'
    and exists (select 1 from events e where e.user_id = p.id and e.event = 'return_d7');

  select percentile_cont(0.5) within group (order by extract(epoch from (fv.created_at - ck.first_click))),
         count(*)
    into v_median, v_median_n
  from events fv
  join profiles p on p.id = fv.user_id
  join lateral (
    select min(e.created_at) as first_click
    from events e where e.event = 'invite_click' and e.visitor_id = p.visitor_id
  ) ck on ck.first_click is not null
  where fv.event = 'first_vote' and p.created_at >= v_since and p.created_at <= p_now
    and fv.created_at >= ck.first_click;

  select jsonb_object_agg(f.event, coalesce(c.n, 0)) into v_funnel
  from (values ('invite_click'), ('join'), ('first_vote'), ('install_prompt_shown'), ('install_accepted'),
               ('notif_prompt_shown'), ('notif_accepted'), ('share_clicked'), ('share_completed'),
               ('account_secured'), ('return_d7')) as f(event)
  left join (
    select e.event, count(distinct coalesce(e.user_id::text, e.visitor_id)) as n
    from events e
    where e.created_at >= v_since and e.created_at <= p_now
    group by e.event
  ) c on c.event = f.event;

  return jsonb_build_object(
    'windowDays', p_days,
    'promosOpen', v_open,
    'sharersRate', case when v_players_window > 0 then v_sharers::numeric / v_players_window else 0 end,
    'newViaSharedLinkRate', case when v_joins > 0 then v_joins_via::numeric / v_joins else 0 end,
    'd7Retention', case when v_cohort > 0 then v_returned::numeric / v_cohort else 0 end,
    'viralCoefficient', case when v_players_total > 0 then v_joins_via::numeric / v_players_total else 0 end,
    'medianSecondsClickToFirstVote', coalesce(round(v_median), 0),
    'funnel', v_funnel,
    'sampleSizes', jsonb_build_object(
      'playersInWindow', v_players_window,
      'playersTotal', v_players_total,
      'joinsInWindow', v_joins,
      'd7Cohort', v_cohort,
      'clickToFirstVote', v_median_n)
  );
end
$$;
