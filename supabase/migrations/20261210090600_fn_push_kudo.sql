-- =====================================================================
-- KUDO — notifications push « Nouveau Kudo »
--
--  * catégorie `new_kudo` (opt-in : notifications activées + au moins un abonnement), remplace `flame_delivered` ;
--    un seul envoi par lot de Kudos (tag `kudo:<epoch du dernier Kudo livré>`), aucun indice ni contenu dans le plan ;
--  * 2 notifications par jour TOUTES catégories confondues, jour civil et heures calmes en `Africa/Abidjan`
--    (heures calmes 22 h -> 7 h réglables), appliqués au plan ET à la réservation ;
--  * pas de push pour un membre en quarantaine ou retiré ;
--  * le classement hebdomadaire n'existe plus (plus de candidat `weekly_leaderboard`) ;
--  * `fl_housekeeping` lève aussi les quarantaines échues (compatible : clés existantes conservées).
-- =====================================================================

create or replace function public.fl_push_is_quiet(p_now timestamptz default now())
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select case
    when s.push_quiet_start_hour > s.push_quiet_end_hour
      then (h.v >= s.push_quiet_start_hour or h.v < s.push_quiet_end_hour)
    when s.push_quiet_start_hour < s.push_quiet_end_hour
      then (h.v >= s.push_quiet_start_hour and h.v < s.push_quiet_end_hour)
    else false
  end
  from settings s,
       lateral (select extract(hour from p_now at time zone 'Africa/Abidjan')::int as v) h
$$;

create or replace function public.fl_push_plan(p_now timestamptz default now(), p_limit int default 500)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  s public.settings;
  v_day_start timestamptz := date_trunc('day', p_now at time zone 'Africa/Abidjan') at time zone 'Africa/Abidjan';
  v_res jsonb;
begin
  select * into s from settings;
  -- heures calmes (Africa/Abidjan) : aucun message
  if fl_push_is_quiet(p_now) then
    return '[]'::jsonb;
  end if;

  with eligible as (
    select p.id as user_id, m.promo_id, p.created_at as joined_at, p.last_seen_at
    from profiles p
    join memberships m on m.user_id = p.id and m.status = 'active'
    where p.notifications_enabled
      and exists (select 1 from push_subscriptions ps where ps.user_id = p.id)
      and (select count(*) from push_log pl where pl.user_id = p.id and pl.sent_at >= v_day_start) < 2
      and not exists (select 1 from push_log pl where pl.user_id = p.id and pl.sent_at > p_now - interval '3 hours')
  ),
  c_flames as (
    select e.user_id, 'new_kudo'::text as kind,
           'kudo:' || extract(epoch from max(f.deliver_at))::bigint as tag,
           count(*)::int as n, 1 as prio
    from eligible e
    join flames f
      on f.recipient_id = e.user_id and f.kind = 'vote' and f.notified_at is null
     and f.deliver_at <= p_now and f.deliver_at > p_now - interval '24 hours'
    where s.push_flame_enabled
    group by e.user_id
  ),
  c_welcome as (
    select e.user_id, 'welcome'::text as kind, 'welcome'::text as tag, 1 as n, 2 as prio
    from eligible e
    where exists (
      select 1 from flames f
      where f.recipient_id = e.user_id and f.kind = 'welcome' and f.notified_at is null
        and f.deliver_at <= p_now and f.deliver_at > p_now - interval '24 hours')
  ),
  c_session as (
    select e.user_id, 'session_ready'::text as kind, ('session:' || ls.id)::text as tag, 1 as n, 3 as prio
    from eligible e
    join lateral (
      select x.id, x.finished_at from poll_sessions x
      where x.user_id = e.user_id and x.finished_at is not null
      order by x.finished_at desc limit 1
    ) ls on true
    where ls.finished_at + make_interval(mins => s.pause_minutes) <= p_now
      and ls.finished_at + make_interval(mins => s.pause_minutes) > p_now - interval '12 hours'
      and (e.last_seen_at is null or e.last_seen_at < ls.finished_at + make_interval(mins => s.pause_minutes))
      and not exists (select 1 from poll_sessions o where o.user_id = e.user_id and o.finished_at is null)
      and exists (select 1 from promos pr where pr.id = e.promo_id and pr.opened_at is not null)
  ),
  c_members as (
    select x.user_id, 'promo_new_members'::text as kind,
           ('members:' || to_char(p_now at time zone 'Africa/Abidjan', 'YYYYMMDD'))::text as tag,
           x.n, 4 as prio
    from (
      select e.user_id, count(*)::int as n
      from eligible e
      join memberships nm
        on nm.status = 'active' and nm.user_id <> e.user_id
       and nm.promo_id in (select fl_pool_promo_ids(e.promo_id))
       and nm.joined_at > greatest(
             e.joined_at,
             p_now - interval '3 days',
             coalesce((select max(pl.sent_at) from push_log pl
                       where pl.user_id = e.user_id and pl.kind = 'promo_new_members'),
                      '-infinity'::timestamptz))
      group by e.user_id
      having count(*) >= 3
    ) x
  ),
  allc as (
    select * from c_flames union all select * from c_welcome union all select * from c_session
    union all select * from c_members
  ),
  best as (
    select distinct on (a.user_id) a.*
    from allc a
    where not exists (select 1 from push_log pl where pl.user_id = a.user_id and pl.tag = a.tag)
    order by a.user_id, a.prio
  )
  select coalesce(jsonb_agg(
           jsonb_build_object('userId', b.user_id, 'kind', b.kind, 'tag', b.tag, 'count', b.n)
           order by b.prio, b.user_id), '[]'::jsonb)
    into v_res
  from (select * from best order by prio, user_id limit p_limit) b;

  return v_res;
end
$$;

-- Réserve l'envoi : 2 / jour (Africa/Abidjan), heures calmes, membres actifs, jamais deux fois le même (user, tag).
create or replace function public.fl_push_reserve(p_user uuid, p_kind text, p_tag text, p_now timestamptz default now())
returns boolean
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  c_max constant int := 2;
  v_day_start timestamptz := date_trunc('day', p_now at time zone 'Africa/Abidjan') at time zone 'Africa/Abidjan';
  v_rows int;
begin
  perform 1 from profiles where id = p_user for update; -- sérialise les envois d'un même joueur
  if not found then
    return false;
  end if;
  -- heures calmes (Africa/Abidjan) : jamais d'envoi, même si un plan plus ancien le demande
  if fl_push_is_quiet(p_now) then
    return false;
  end if;
  -- uniquement les membres actifs (ni quarantaine, ni retrait) qui ont activé les notifications
  if not exists (
       select 1 from profiles pr join memberships mm on mm.user_id = pr.id
       where pr.id = p_user and pr.notifications_enabled and mm.status = 'active') then
    return false;
  end if;
  if (select count(*) from push_log where user_id = p_user and sent_at >= v_day_start) >= c_max then
    return false;
  end if;
  insert into push_log (user_id, kind, tag, sent_at) values (p_user, p_kind, p_tag, p_now)
  on conflict (user_id, tag) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return false;
  end if;
  if p_kind in ('new_kudo', 'flame_delivered') then
    update flames set notified_at = p_now
    where recipient_id = p_user and kind = 'vote' and notified_at is null and deliver_at <= p_now;
  elsif p_kind = 'welcome' then
    update flames set notified_at = p_now
    where recipient_id = p_user and kind = 'welcome' and notified_at is null and deliver_at <= p_now;
  end if;
  return true;
end
$$;

create or replace function public.fl_housekeeping(p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  r record;
  v_rl int;
  v_log int;
  v_open int := 0;
  v_quar int;
begin
  -- fin des quarantaines de 24 h (idempotent, journalisé par fl_quarantine_expire)
  v_quar := fl_quarantine_expire(null, p_now);
  for r in select id from promos where opened_at is null loop
    if fl_refresh_open(r.id, false, p_now) then
      v_open := v_open + 1;
    end if;
  end loop;
  delete from rate_limits where window_start < p_now - interval '2 days';
  get diagnostics v_rl = row_count;
  delete from push_log where sent_at < p_now - interval '30 days';
  get diagnostics v_log = row_count;
  return jsonb_build_object('promosOpened', v_open, 'rateLimitsPurged', v_rl, 'pushLogPurged', v_log, 'quarantinesLifted', v_quar);
end
$$;

select app_private.fl_harden_functions();
