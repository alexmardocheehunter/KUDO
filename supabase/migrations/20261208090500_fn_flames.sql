-- =====================================================================
-- Flamme — logique métier (4/7) : flammes, indice, cartes, classement
-- =====================================================================

-- Indice sur le votant. Jamais son nom.
--  * genre + niveau + filière du votant, SEULEMENT si sa promo compte au
--    moins `min_hint_group_size` inscrits de ce genre ;
--  * sinon une formule générique qui ne révèle rien.
create or replace function public.fl_hint_text(p_voter uuid, p_recipient uuid, p_min int)
returns text
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  vp public.profiles;
  vm public.memberships;
  rm public.memberships;
  vpr public.promos;
  rpr public.promos;
  v_group int;
begin
  if p_voter is null then
    return 'Quelqu''un de ta promo'; -- compte du votant supprimé
  end if;
  select * into vp from profiles where id = p_voter;
  select * into vm from memberships where user_id = p_voter;
  select * into rm from memberships where user_id = p_recipient;
  if vp.id is null or vm.user_id is null or rm.user_id is null then
    return 'Quelqu''un de ta promo';
  end if;
  select * into vpr from promos where id = vm.promo_id;
  select * into rpr from promos where id = rm.promo_id;

  select count(*) into v_group
  from memberships mm
  join profiles pp on pp.id = mm.user_id
  where mm.promo_id = vm.promo_id and mm.status = 'active' and pp.gender = vp.gender;

  if v_group < p_min then
    return case
      when vm.promo_id = rm.promo_id then 'Quelqu''un de ta promo'
      when lower(vpr.etablissement) = lower(rpr.etablissement) and lower(vpr.filiere) = lower(rpr.filiere)
        then 'Quelqu''un de ta filière'
      else 'Quelqu''un de ton établissement'
    end;
  end if;
  return (case vp.gender when 'girl' then 'Une fille' else 'Un garçon' end)
         || ' de ' || vpr.niveau || ' ' || vpr.filiere;
end
$$;

-- Flammes livrées (deliver_at <= now, calculé à la lecture : ne dépend d'aucun cron).
-- `receivedAt` = date de livraison, JAMAIS l'heure du vote.
create or replace function public.fl_get_flames(p_user uuid, p_now timestamptz default now())
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  s public.settings;
  p public.profiles;
  v_items jsonb;
  v_locked boolean;
begin
  select * into p from profiles where id = p_user;
  if not found then
    perform fl_err('not_found', 'Profil introuvable.');
  end if;
  select * into s from settings;
  v_locked := s.hint_requires_notifications and not p.notifications_enabled;

  select coalesce(jsonb_agg(x.item order by x.deliver_at desc, x.id), '[]'::jsonb) into v_items
  from (
    select f.id, f.deliver_at,
      jsonb_build_object(
        'id', f.id,
        'question', jsonb_build_object('id', q.id, 'text', q.text, 'theme', q.theme),
        'hint', case
                  when f.kind = 'welcome' then 'Un compliment de l''équipe Flamme'
                  when v_locked then null
                  else fl_hint_text(v.voter_id, f.recipient_id, s.min_hint_group_size)
                end,
        'hintLocked', (f.kind = 'vote' and v_locked),
        'receivedAt', f.deliver_at,
        'shared', f.shared_at is not null,
        'seen', f.seen_at is not null
      ) as item
    from flames f
    join questions q on q.id = f.question_id
    left join votes v on v.id = f.vote_id
    where f.recipient_id = p_user and f.deliver_at <= p_now
    order by f.deliver_at desc, f.id
    limit 100
  ) x;

  return jsonb_build_object(
    'items', v_items,
    'unreadCount', (select count(*) from flames f
                     where f.recipient_id = p_user and f.deliver_at <= p_now and f.seen_at is null)
  );
end
$$;

create or replace function public.fl_flame_seen(p_user uuid, p_flame uuid, p_now timestamptz default now())
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
begin
  update flames set seen_at = coalesce(seen_at, p_now)
  where id = p_flame and recipient_id = p_user and deliver_at <= p_now;
  if not found then
    perform fl_err('not_found', 'Flamme introuvable.');
  end if;
end
$$;

create or replace function public.fl_flame_shared(p_user uuid, p_flame uuid, p_now timestamptz default now())
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_promo uuid;
begin
  update flames set shared_at = coalesce(shared_at, p_now), seen_at = coalesce(seen_at, p_now)
  where id = p_flame and recipient_id = p_user and deliver_at <= p_now;
  if not found then
    perform fl_err('not_found', 'Flamme introuvable.');
  end if;
  select promo_id into v_promo from memberships where user_id = p_user;
  insert into events (event, user_id, promo_id, created_at)
  values ('share_completed', p_user, v_promo, p_now);
end
$$;

-- Données de la carte de partage d'une flamme (propriétaire uniquement)
create or replace function public.fl_flame_card_data(p_user uuid, p_flame uuid, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  f public.flames;
  q public.questions;
  m public.memberships;
  pr public.promos;
  inv public.invites;
begin
  select * into f from flames where id = p_flame and recipient_id = p_user and deliver_at <= p_now;
  if not found then
    perform fl_err('not_found', 'Flamme introuvable.');
  end if;
  select * into q from questions where id = f.question_id;
  m := fl_active_membership(p_user, true);
  select * into pr from promos where id = m.promo_id;
  select * into inv from invites where owner_user_id = p_user;
  if not found then
    inv := fl_create_invite(m.promo_id, p_user);
  end if;
  return jsonb_build_object(
    'question', q.text,
    'promoLabel', fl_label(pr),
    'flameCount', (select count(*) from flames x where x.recipient_id = p_user and x.deliver_at <= p_now),
    'inviteCode', inv.code
  );
end
$$;

-- Données de la carte « compteur de promo »
create or replace function public.fl_promo_card_data(p_user uuid, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  m public.memberships;
  v_promo jsonb;
  inv public.invites;
begin
  m := fl_active_membership(p_user, true);
  v_promo := fl_promo_public(m.promo_id, p_now);
  select * into inv from invites where owner_user_id = p_user;
  if not found then
    inv := fl_create_invite(m.promo_id, p_user);
  end if;
  return jsonb_build_object(
    'promoLabel', v_promo ->> 'label',
    'memberCount', (v_promo ->> 'memberCount')::int,
    'openThreshold', (v_promo ->> 'openThreshold')::int,
    'inviteCode', inv.code
  );
end
$$;

-- Classement : top 3 par question pour la semaine en cours (remise à zéro le
-- lundi 00:00 UTC), dans le périmètre du joueur.
--  * seuls les votes « ranked » comptent (comptes de plus de 48 h au moment du vote) ;
--  * jamais le bas du classement : on ne renvoie que les 3 premiers ;
--  * les joueurs retirés ou qui ne veulent plus apparaître sont exclus.
create or replace function public.fl_leaderboard(p_user uuid, p_now timestamptz default now())
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  m public.memberships;
  v_start timestamptz := fl_week_start_ts(p_now);
  v_questions jsonb;
begin
  m := fl_active_membership(p_user, true);

  with counts as (
    select v.question_id, v.candidate_id, count(*)::int as n, min(v.created_at) as first_at
    from votes v
    join memberships cm on cm.user_id = v.candidate_id and cm.status = 'active'
    join profiles cp on cp.id = v.candidate_id and not cp.hidden_from_polls
    where v.ranked
      and v.promo_id in (select fl_pool_promo_ids(m.promo_id))
      and v.created_at >= v_start
      and v.created_at < v_start + interval '7 days'
    group by v.question_id, v.candidate_id
  ),
  ranked as (
    select c.*,
           row_number() over (partition by c.question_id order by c.n desc, c.first_at, c.candidate_id) as rk,
           sum(c.n) over (partition by c.question_id) as total
    from counts c
  ),
  top as (
    select * from ranked where rk <= 3
  ),
  per_question as (
    select q.id, q.text as qtext, max(t.total) as total,
           jsonb_build_object(
             'question', jsonb_build_object('id', q.id, 'text', q.text, 'theme', q.theme),
             'top3', jsonb_agg(
               jsonb_build_object(
                 'rank', t.rk,
                 'userId', t.candidate_id,
                 'displayName', p.display_name,
                 'photoV', case when p.photo_status in ('unchecked', 'approved')
                                then (extract(epoch from p.photo_updated_at) * 1000)::bigint end,
                 'flames', t.n)
               order by t.rk)
           ) as obj
    from top t
    join questions q on q.id = t.question_id
    join profiles p on p.id = t.candidate_id
    group by q.id, q.text, q.theme
    order by max(t.total) desc, q.text
    limit 30
  )
  select coalesce(jsonb_agg(pq.obj order by pq.total desc, pq.qtext), '[]'::jsonb)
    into v_questions
  from per_question pq;

  return jsonb_build_object(
    'weekStart', v_start,
    'resetsAt', v_start + interval '7 days',
    'questions', v_questions
  );
end
$$;
