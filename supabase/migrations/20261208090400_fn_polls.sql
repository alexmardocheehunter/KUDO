-- =====================================================================
-- Flamme — logique métier (3/7) : tirage, sessions de sondage, votes
-- =====================================================================

-- Candidats éligibles pour un votant : membres actifs de son périmètre, hors
-- lui-même, hors « ne plus apparaître », hors « je ne connais pas », hors
-- blocages (dans les deux sens), filtrés par l'audience de la question
-- (garçons / filles / tous).
create or replace function public.fl_eligible(p_voter uuid, p_audience text default 'all')
returns table (user_id uuid, gender text, referrer_id uuid)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select p.id, p.gender, m.referrer_id
  from memberships vm
  join memberships m
    on m.status = 'active' and m.promo_id in (select fl_pool_promo_ids(vm.promo_id))
  join profiles p on p.id = m.user_id
  where vm.user_id = p_voter
    and vm.status = 'active'
    and p.id <> p_voter
    and not p.hidden_from_polls
    and (p_audience = 'all'
         or (p_audience = 'boys' and p.gender = 'boy')
         or (p_audience = 'girls' and p.gender = 'girl'))
    and not exists (
      select 1 from relations r
      where r.user_id = p_voter and r.target_id = p.id and r.relation = 'unknown')
    and not exists (
      select 1 from blocks b
      where (b.blocker_id = p_voter and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = p_voter))
$$;

-- Tirage pondéré de `p_need` prénoms.
--  * poids ×4 pour « je connais », ×3 pour ceux venus par le lien du votant
--    (ou celui qui l'a invité) ;
--  * `p_soft` : prénoms déjà vus (poids ×0,05, jamais exclus pour autant) ;
--  * `p_forbid` : prénoms écartés d'office (ceux qu'on garde déjà) ;
--  * ÉQUITÉ : jusqu'à 2 places par tirage sont réservées aux membres les
--    moins exposés de la semaine (sous `min_draws_per_week`), pour que
--    personne ne reste à zéro flamme.
-- Incrémente le compteur d'exposition hebdomadaire des prénoms servis.
create or replace function public.fl_draw(
  p_voter uuid,
  p_audience text,
  p_need int,
  p_forbid uuid[] default '{}',
  p_soft uuid[] default '{}',
  p_now timestamptz default now()
)
returns uuid[]
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  s public.settings;
  v_week date := fl_week_start(p_now);
  v_ref uuid;
  v_res uuid[];
  v_reserve int;
begin
  select * into s from settings;
  select referrer_id into v_ref from memberships where user_id = p_voter;
  v_reserve := least(2, p_need);

  with el as (
    select
      e.user_id,
      ((case when r.relation = 'know' then 4 else 1 end)
        * (case when e.referrer_id = p_voter or e.user_id = v_ref then 3 else 1 end)
        * (case when e.user_id = any (p_soft) then 0.05 else 1 end))::float8 as w,
      greatest(s.min_draws_per_week - coalesce(dc.shown, 0), 0) as deficit
    from fl_eligible(p_voter, p_audience) e
    left join relations r on r.user_id = p_voter and r.target_id = e.user_id
    left join draw_counts dc on dc.user_id = e.user_id and dc.week_start = v_week
    where not (e.user_id = any (p_forbid))
  ),
  reserved as (
    select user_id from el
    where deficit > 0 and not (user_id = any (p_soft))
    order by deficit desc, random()
    limit v_reserve
  ),
  rest as (
    select user_id from el
    where user_id not in (select user_id from reserved)
    order by (-ln(1 - random()) / w)
    limit greatest(p_need - (select count(*) from reserved), 0)
  )
  select array_agg(x.user_id order by random()) into v_res
  from (select user_id from reserved union all select user_id from rest) x;

  v_res := coalesce(v_res, '{}');
  if cardinality(v_res) = p_need then
    insert into draw_counts (week_start, user_id, shown)
    select v_week, u, 1 from unnest(v_res) u
    on conflict (week_start, user_id) do update set shown = draw_counts.shown + 1;
  end if;
  return v_res;
end
$$;

-- Choisit les questions d'une session : actives, réalisables (assez de
-- candidats pour leur audience), pas servies récemment à ce joueur,
-- réparties en tournant sur les 5 thèmes.
create or replace function public.fl_pick_questions(p_voter uuid, p_n int, p_now timestamptz default now())
returns uuid[]
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_boys int;
  v_girls int;
  v_all int;
  v_res uuid[];
begin
  select count(*) filter (where gender = 'boy'),
         count(*) filter (where gender = 'girl'),
         count(*)
    into v_boys, v_girls, v_all
  from fl_eligible(p_voter, 'all');

  with recent as (
    select distinct si.question_id
    from session_items si
    join poll_sessions ps on ps.id = si.session_id
    where ps.user_id = p_voter and ps.started_at > p_now - interval '7 days'
  ),
  cand as (
    select q.id,
           row_number() over (
             partition by q.theme
             order by (q.id in (select question_id from recent)), random()
           ) as rn
    from questions q
    where q.active and not q.is_system and q.deleted_at is null
      and (   (q.audience = 'all' and v_all >= 4)
           or (q.audience = 'boys' and v_boys >= 4)
           or (q.audience = 'girls' and v_girls >= 4))
  ),
  pick as (
    select id, rn from cand order by rn, random() limit p_n
  )
  select array_agg(id order by rn, random()) into v_res from pick;

  return coalesce(v_res, '{}');
end
$$;

-- Date de livraison d'une flamme : par lots (grille de `flame_batch_minutes`),
-- entre `min` et `max` heures après le vote, créneau tiré au hasard dans
-- cette plage. Jamais en direct.
create or replace function public.fl_flame_deliver_at(p_now timestamptz default now())
returns timestamptz
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  s public.settings;
  v_grid numeric;
  v_min numeric;
  v_max numeric;
  v_first numeric;
  v_last numeric;
  v_n numeric;
begin
  select * into s from settings;
  v_grid := s.flame_batch_minutes * 60;
  v_min := extract(epoch from p_now)::numeric + s.flame_delivery_delay_hours_min * 3600;
  v_max := extract(epoch from p_now)::numeric + s.flame_delivery_delay_hours_max * 3600;
  v_first := ceil(v_min / v_grid) * v_grid;
  v_last := floor(v_max / v_grid) * v_grid;
  if v_last < v_first then
    v_last := v_first;
  end if;
  v_n := (v_last - v_first) / v_grid + 1;
  return to_timestamp(v_first + floor(random()::numeric * v_n) * v_grid);
end
$$;

-- Élément courant d'une session (le tire si besoin) ; renvoie l'état
-- « active », ou NULL si la session est terminée.
create or replace function public.fl_session_current(p_user uuid, p_session uuid, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  ps public.poll_sessions;
  it public.session_items;
  q public.questions;
  v_valid uuid[];
  v_new uuid[];
  v_prev uuid[];
  v_need int;
  v_cands jsonb;
begin
  select * into ps from poll_sessions where id = p_session;
  loop
    select * into it
    from session_items
    where session_id = p_session and outcome is null
    order by position
    limit 1
    for update;
    if not found then
      update poll_sessions set finished_at = coalesce(finished_at, p_now) where id = p_session;
      return null;
    end if;
    select * into q from questions where id = it.question_id;

    -- on garde les candidats encore éligibles (relation « je ne connais pas »,
    -- blocage, retrait... survenus depuis le tirage) et on remplace les autres
    select coalesce(array_agg(t.c order by t.ord), '{}') into v_valid
    from unnest(coalesce(it.candidate_ids, '{}')) with ordinality as t(c, ord)
    where t.c in (select e.user_id from fl_eligible(p_user, q.audience) e);

    v_need := 4 - cardinality(v_valid);
    if v_need > 0 then
      select coalesce(array_agg(distinct c), '{}') into v_prev
      from session_items si, unnest(coalesce(si.candidate_ids, '{}')) c
      where si.session_id = p_session and si.position < it.position;
      v_new := fl_draw(p_user, q.audience, v_need, v_valid, v_prev, p_now);
      if cardinality(v_new) < v_need then
        -- plus assez de monde pour cette question : on la saute
        update session_items set outcome = 'skip', answered_at = p_now where id = it.id;
        continue;
      end if;
      update session_items set candidate_ids = v_valid || v_new where id = it.id returning * into it;
    end if;
    exit;
  end loop;

  select jsonb_agg(
           jsonb_build_object(
             'userId', p.id,
             'displayName', p.display_name,
             'photoV', case when p.photo_status in ('unchecked', 'approved')
                            then (extract(epoch from p.photo_updated_at) * 1000)::bigint end,
             'classNickname', p.class_nickname)
           order by t.ord)
    into v_cands
  from unnest(it.candidate_ids) with ordinality as t(c, ord)
  join profiles p on p.id = t.c;

  return jsonb_build_object(
    'status', 'active',
    'sessionId', ps.id,
    'index', it.position,
    'total', ps.total,
    'question', jsonb_build_object('id', q.id, 'text', q.text, 'theme', q.theme),
    'candidates', coalesce(v_cands, '[]'::jsonb),
    'shuffleAvailable', not it.shuffled
  );
end
$$;

create or replace function public.fl_pause_state(p_user uuid, p_finished timestamptz, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  s public.settings;
begin
  select * into s from settings;
  return jsonb_build_object(
    'status', 'pause',
    'resumeAt', p_finished + make_interval(mins => s.pause_minutes),
    'invite', fl_get_invite(p_user, p_now)
  );
end
$$;

-- État de session du joueur (reprend la session en cours, ou en démarre une
-- si la pause est écoulée ou si une invitation l'a débloquée).
create or replace function public.fl_session_state(p_user uuid, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  m public.memberships;
  s public.settings;
  ps public.poll_sessions;
  lst public.poll_sessions;
  v_credit uuid;
  v_need_credit boolean := false;
  v_qs uuid[];
  v_id uuid;
  v_created boolean := false;
  v_state jsonb;
begin
  m := fl_active_membership(p_user);
  perform fl_touch(p_user, p_now);
  select * into s from settings;

  if not fl_refresh_open(m.promo_id, false, p_now) then
    return jsonb_build_object('status', 'locked', 'promo', fl_promo_public(m.promo_id, p_now));
  end if;

  select * into ps from poll_sessions where user_id = p_user and finished_at is null for update;
  if found then
    v_state := fl_session_current(p_user, ps.id, p_now);
    if v_state is not null then
      return v_state;
    end if;
  end if;

  select * into lst
  from poll_sessions
  where user_id = p_user and finished_at is not null
  order by finished_at desc
  limit 1;
  if found and lst.finished_at + make_interval(mins => s.pause_minutes) > p_now then
    select id into v_credit
    from invite_unlocks
    where referrer_id = p_user and consumed_at is null
    order by created_at
    limit 1
    for update skip locked;
    if v_credit is null then
      return fl_pause_state(p_user, lst.finished_at, p_now);
    end if;
    v_need_credit := true;
  end if;

  v_qs := fl_pick_questions(p_user, s.questions_per_session, p_now);
  if cardinality(v_qs) = 0 then
    return jsonb_build_object('status', 'no_candidates', 'promo', fl_promo_public(m.promo_id, p_now));
  end if;

  begin
    insert into poll_sessions (user_id, promo_id, total, unlocked_by_invite, started_at)
    values (p_user, m.promo_id, cardinality(v_qs), v_need_credit, p_now)
    returning id into v_id;
    v_created := true;
  exception when unique_violation then
    -- une requête concurrente vient de démarrer la session
    select id into v_id from poll_sessions where user_id = p_user and finished_at is null;
  end;

  if v_created then
    insert into session_items (session_id, position, question_id)
    select v_id, t.ord, t.q from unnest(v_qs) with ordinality as t(q, ord);
    if v_need_credit then
      update invite_unlocks set consumed_at = p_now where id = v_credit;
    end if;
  end if;

  v_state := fl_session_current(p_user, v_id, p_now);
  if v_state is null then
    -- aucune question jouable (plus assez de candidats) : on annule la session
    if v_created then
      delete from poll_sessions where id = v_id;
      if v_need_credit then
        update invite_unlocks set consumed_at = null where id = v_credit;
      end if;
    end if;
    return jsonb_build_object('status', 'no_candidates', 'promo', fl_promo_public(m.promo_id, p_now));
  end if;
  return v_state;
end
$$;

-- Réponse à la question en cours : vote, passer, mélanger. Renvoie l'état suivant.
-- Idempotent : rejouer une réponse déjà prise renvoie l'état courant sans doublon.
create or replace function public.fl_session_answer(
  p_user uuid,
  p_session uuid,
  p_question uuid,
  p_action text,
  p_candidate uuid default null,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  m public.memberships;
  s public.settings;
  ps public.poll_sessions;
  it public.session_items;
  cur public.session_items;
  q public.questions;
  v_ranked boolean;
  v_vote uuid;
  v_new uuid[];
  v_soft uuid[];
  v_state jsonb;
begin
  m := fl_active_membership(p_user);
  if p_action not in ('vote', 'skip', 'shuffle') then
    perform fl_err('validation', 'Action inconnue.');
  end if;
  select * into s from settings;
  if not fl_refresh_open(m.promo_id, false, p_now) then
    perform fl_err('promo_not_open', 'Ta promo n''est pas encore ouverte.');
  end if;

  select * into ps from poll_sessions where id = p_session and user_id = p_user for update;
  if not found then
    if exists (
         select 1 from poll_sessions x
         where x.user_id = p_user and x.finished_at is not null
           and x.finished_at + make_interval(mins => s.pause_minutes) > p_now)
       and not exists (select 1 from poll_sessions x where x.user_id = p_user and x.finished_at is null) then
      perform fl_err('pause_active', 'La prochaine session n''est pas encore débloquée.');
    end if;
    perform fl_err('not_found', 'Session introuvable.');
  end if;

  select * into it from session_items where session_id = ps.id and question_id = p_question;
  if not found then
    perform fl_err('validation', 'Cette question ne fait pas partie de la session.');
  end if;
  if it.outcome is not null then
    return fl_session_state(p_user, p_now); -- rejeu : pas de second vote
  end if;

  select * into cur
  from session_items
  where session_id = ps.id and outcome is null
  order by position
  limit 1
  for update;
  if cur.id <> it.id then
    perform fl_err('conflict', 'Ce n''est pas la question en cours.');
  end if;
  select * into q from questions where id = p_question;

  if p_action = 'skip' then
    update session_items set outcome = 'skip', answered_at = p_now where id = it.id;

  elsif p_action = 'shuffle' then
    if it.shuffled then
      perform fl_err('shuffle_used', 'Tu as déjà mélangé cette question.');
    end if;
    select coalesce(array_agg(distinct c), '{}') into v_soft
    from session_items si, unnest(coalesce(si.candidate_ids, '{}')) c
    where si.session_id = ps.id and si.position <= it.position;
    v_new := fl_draw(p_user, q.audience, 4, '{}', v_soft, p_now);
    if cardinality(v_new) < 4 then
      perform fl_err('conflict', 'Pas assez de prénoms disponibles pour mélanger.');
    end if;
    update session_items set candidate_ids = v_new, shuffled = true where id = it.id;
    return fl_session_current(p_user, ps.id, p_now);

  else -- vote
    if p_candidate is null or it.candidate_ids is null or not (p_candidate = any (it.candidate_ids)) then
      perform fl_err('validation', 'Ce prénom ne fait pas partie des choix proposés.');
    end if;
    if p_candidate not in (select e.user_id from fl_eligible(p_user, q.audience) e) then
      perform fl_err('conflict', 'Ce prénom n''est plus disponible.');
    end if;
    -- les votes d'un compte de moins de 48 h (réglable) ne comptent pas au classement
    v_ranked := p_now - (select created_at from profiles where id = p_user)
                >= make_interval(hours => s.new_account_vote_delay_hours);
    insert into votes (voter_id, candidate_id, question_id, promo_id, session_id, ranked, created_at)
    values (p_user, p_candidate, p_question, m.promo_id, ps.id, v_ranked, p_now)
    returning id into v_vote;
    insert into flames (recipient_id, question_id, vote_id, kind, deliver_at, created_at)
    values (p_candidate, p_question, v_vote, 'vote', fl_flame_deliver_at(p_now), p_now);
    update session_items set outcome = 'vote', answered_at = p_now where id = it.id;
    insert into events (event, user_id, promo_id, created_at)
    values ('first_vote', p_user, m.promo_id, p_now)
    on conflict do nothing;
  end if;

  v_state := fl_session_current(p_user, ps.id, p_now);
  if v_state is null then
    return fl_pause_state(p_user, p_now, p_now);
  end if;
  return v_state;
end
$$;

-- « Je connais » / « Je ne connais pas »
create or replace function public.fl_set_relation(p_user uuid, p_target uuid, p_relation text, p_now timestamptz default now())
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  m public.memberships;
begin
  m := fl_active_membership(p_user);
  if p_relation not in ('know', 'unknown') then
    perform fl_err('validation', 'Relation inconnue.');
  end if;
  if p_target = p_user then
    perform fl_err('validation', 'Impossible sur toi-même.');
  end if;
  if not exists (
    select 1 from memberships tm
    where tm.user_id = p_target and tm.status = 'active'
      and tm.promo_id in (select fl_pool_promo_ids(m.promo_id))
  ) then
    perform fl_err('not_found', 'Personne introuvable dans ta promo.');
  end if;
  insert into relations (user_id, target_id, relation, updated_at)
  values (p_user, p_target, p_relation, p_now)
  on conflict (user_id, target_id) do update set relation = excluded.relation, updated_at = excluded.updated_at;
end
$$;
