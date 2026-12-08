-- =====================================================================
-- Flamme — logique métier (7/7) : notifications push, entretien
--
-- Règles (SPEC § « Notifications et relances honnêtes ») :
--  * 2 notifications par jour AU MAXIMUM par joueur (jour UTC = jour
--    d'Abidjan), espacées d'au moins 3 h ;
--  * seulement des messages réels et signés « Flamme » (le texte est
--    construit côté serveur à partir du `kind`, jamais fourni par un client) ;
--  * pas de notification la nuit (plage réglable, 22 h → 7 h UTC par défaut) ;
--  * désactivables : `notifications_enabled` + abonnement.
--
-- Deux temps pour que le dispatcher soit sûr même si deux exécutions se
-- chevauchent (pg_cron toutes les 15 min + cron Vercel quotidien) :
--   1. fl_push_plan()    : propose au plus UN message par joueur éligible ;
--   2. fl_push_reserve() : réserve atomiquement l'envoi (plafond + dédoublonnage).
-- =====================================================================

create or replace function public.fl_push_plan(p_now timestamptz default now(), p_limit int default 500)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  s public.settings;
  v_hour int := extract(hour from p_now at time zone 'utc')::int;
  v_dow int := extract(dow from p_now at time zone 'utc')::int;
  v_day_start timestamptz := date_trunc('day', p_now at time zone 'utc') at time zone 'utc';
  v_week date := fl_week_start(p_now);
  v_quiet boolean;
  v_res jsonb;
begin
  select * into s from settings;
  v_quiet := case
    when s.push_quiet_start_hour > s.push_quiet_end_hour
      then (v_hour >= s.push_quiet_start_hour or v_hour < s.push_quiet_end_hour)
    when s.push_quiet_start_hour < s.push_quiet_end_hour
      then (v_hour >= s.push_quiet_start_hour and v_hour < s.push_quiet_end_hour)
    else false
  end;
  if v_quiet then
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
    select e.user_id, 'flame_delivered'::text as kind,
           'flames:' || extract(epoch from max(f.deliver_at))::bigint as tag,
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
           ('members:' || to_char(p_now at time zone 'utc', 'YYYYMMDD'))::text as tag,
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
  c_board as (
    select e.user_id, 'weekly_leaderboard'::text as kind, ('lb:' || v_week)::text as tag, 1 as n, 5 as prio
    from eligible e
    where v_dow = 0 and v_hour >= 17
      and exists (select 1 from promos pr where pr.id = e.promo_id and pr.opened_at is not null)
      and exists (
        select 1 from votes v
        where v.ranked and v.promo_id in (select fl_pool_promo_ids(e.promo_id))
          and v.created_at >= fl_week_start_ts(p_now))
  ),
  allc as (
    select * from c_flames union all select * from c_welcome union all select * from c_session
    union all select * from c_members union all select * from c_board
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

-- Réserve l'envoi : respecte le plafond de 2 / jour et ne répète jamais (user, tag).
create or replace function public.fl_push_reserve(p_user uuid, p_kind text, p_tag text, p_now timestamptz default now())
returns boolean
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  c_max constant int := 2;
  v_day_start timestamptz := date_trunc('day', p_now at time zone 'utc') at time zone 'utc';
  v_rows int;
begin
  perform 1 from profiles where id = p_user for update; -- sérialise les envois d'un même joueur
  if not found then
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
  if p_kind = 'flame_delivered' then
    update flames set notified_at = p_now
    where recipient_id = p_user and kind = 'vote' and notified_at is null and deliver_at <= p_now;
  elsif p_kind = 'welcome' then
    update flames set notified_at = p_now
    where recipient_id = p_user and kind = 'welcome' and notified_at is null and deliver_at <= p_now;
  end if;
  return true;
end
$$;

-- Abonnements
create or replace function public.fl_push_upsert(
  p_user uuid, p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null
)
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
begin
  perform fl_active_membership(p_user, true);
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (p_user, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, failure_count = 0;
  -- 5 appareils maximum par joueur : on retire les plus anciens
  delete from push_subscriptions
  where id in (
    select id from push_subscriptions where user_id = p_user
    order by created_at desc offset 5);
  update profiles set notifications_enabled = true where id = p_user;
end
$$;

create or replace function public.fl_push_delete(p_user uuid, p_endpoint text default null)
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
begin
  delete from push_subscriptions
  where user_id = p_user and (p_endpoint is null or endpoint = p_endpoint);
  if not exists (select 1 from push_subscriptions where user_id = p_user) then
    update profiles set notifications_enabled = false where id = p_user;
  end if;
end
$$;

create or replace function public.fl_push_subscriptions(p_user uuid)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)
                            order by s.created_at), '[]'::jsonb)
  from push_subscriptions s where s.user_id = p_user
$$;

-- Résultat d'envoi : ok | gone (404/410 : abonnement mort) | error
create or replace function public.fl_push_mark(p_endpoint text, p_outcome text, p_now timestamptz default now())
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
begin
  if p_outcome = 'ok' then
    update push_subscriptions set last_success_at = p_now, failure_count = 0 where endpoint = p_endpoint;
  elsif p_outcome = 'gone' then
    delete from push_subscriptions where endpoint = p_endpoint;
  else
    update push_subscriptions set failure_count = failure_count + 1 where endpoint = p_endpoint;
    delete from push_subscriptions where endpoint = p_endpoint and failure_count >= 5;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- Entretien périodique (appelé par le dispatcher)
-- ---------------------------------------------------------------------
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
begin
  for r in select id from promos where opened_at is null loop
    if fl_refresh_open(r.id, false, p_now) then
      v_open := v_open + 1;
    end if;
  end loop;
  delete from rate_limits where window_start < p_now - interval '2 days';
  get diagnostics v_rl = row_count;
  delete from push_log where sent_at < p_now - interval '30 days';
  get diagnostics v_log = row_count;
  return jsonb_build_object('promosOpened', v_open, 'rateLimitsPurged', v_rl, 'pushLogPurged', v_log);
end
$$;
