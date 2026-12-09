-- =====================================================================
-- KUDO — attribution, événements, KPI croissance et rétention
--
--  * `fl_record_event` étendue (`p_link_kind`, `p_referrer`) ; `signup_attributed`, `session_completed`,
--    `referral_qualified` ne sont écrits QUE par la base (refusés ici : un client ne peut pas les forger) ;
--  * `fl_promo_by_invite` renvoie `linkKind` (personal / community) et écrit `referral_visit` (dédoublonné par
--    visiteur + lien) en plus de l'ancien `invite_click` ;
--  * `fl_admin_kpis` ajoute `growth` (KPI principal = parrainages activés / utilisateurs actifs, ventilation liens
--    personnels / communauté) et `retention` (D7 strict, D7–D13, fuseau Africa/Abidjan).
-- =====================================================================

drop function if exists public.fl_record_event(uuid, text, text, timestamptz);
create or replace function public.fl_record_event(
  p_user uuid, p_visitor text, p_event text, p_now timestamptz default now(),
  p_link_kind text default null, p_referrer uuid default null
)
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_promo uuid;
  v_inv uuid;
begin
  if p_event in ('signup_attributed', 'session_completed', 'referral_qualified') then
    perform fl_err('validation', 'Cet événement est écrit par la base uniquement.');
  end if;
  if p_link_kind is not null and p_link_kind not in ('personal', 'community') then
    perform fl_err('validation', 'Type de lien inconnu.');
  end if;
  -- personne sans profil (pas encore inscrite) : on ne garde que le visiteur, s'il existe
  if p_user is not null and not exists (select 1 from profiles where id = p_user) then
    p_user := null;
  end if;
  if p_user is null and p_visitor is null then
    return;
  end if;
  if p_referrer is not null then
    if not exists (select 1 from profiles where id = p_referrer) then
      p_referrer := null;
    else
      select id into v_inv from invites where owner_user_id = p_referrer;
    end if;
  end if;
  if p_user is not null then
    select promo_id into v_promo from memberships where user_id = p_user;
  end if;
  if p_event = 'referral_visit' and exists (
       select 1 from events e
       where e.event = 'referral_visit'
         and coalesce(e.visitor_id, e.user_id::text) = coalesce(p_visitor, p_user::text)
         and e.link_kind is not distinct from p_link_kind
         and e.referrer_id is not distinct from p_referrer) then
    return;   -- une visite par visiteur et par lien
  end if;
  insert into events (event, user_id, visitor_id, promo_id, invite_id, link_kind, referrer_id, created_at)
  values (p_event, p_user, p_visitor, v_promo, v_inv, p_link_kind, p_referrer, p_now)
  on conflict do nothing;
end
$$;

create or replace function public.fl_promo_by_invite(
  p_code text, p_visitor text default null, p_is_bot boolean default false, p_now timestamptz default now()
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  inv public.invites;
  v_kind text;
  v_ref uuid;
begin
  select * into inv from invites where code = lower(p_code) and revoked_at is null;
  if not found then
    perform fl_err('not_found', 'Lien d''invitation inconnu.');
  end if;
  v_kind := case when inv.owner_user_id is not null then 'personal' else 'community' end;
  v_ref := inv.owner_user_id;
  if p_visitor is not null and not p_is_bot then
    insert into events (event, visitor_id, promo_id, invite_id, link_kind, referrer_id, created_at)
    values ('invite_click', p_visitor, inv.promo_id, inv.id, v_kind, v_ref, p_now)
    on conflict do nothing;
    insert into events (event, visitor_id, promo_id, invite_id, link_kind, referrer_id, created_at)
    values ('referral_visit', p_visitor, inv.promo_id, inv.id, v_kind, v_ref, p_now)
    on conflict do nothing;
  end if;
  return fl_promo_public(inv.promo_id, p_now) || jsonb_build_object('linkKind', v_kind);
end
$$;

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
  v_base jsonb;
  c_tz constant text := 'Africa/Abidjan';
  v_today date := (p_now at time zone 'Africa/Abidjan')::date;
  v_active int;
  v_qualified int;
  v_intents int;
  v_g jsonb;
  v_r jsonb;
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
               ('account_secured'), ('return_d7'),
               ('share_intent'), ('referral_visit'), ('signup_attributed'), ('session_completed'), ('referral_qualified')) as f(event)
  left join (
    select e.event, count(distinct coalesce(e.user_id::text, e.visitor_id)) as n
    from events e
    where e.created_at >= v_since and e.created_at <= p_now
    group by e.event
  ) c on c.event = f.event;

  v_base := jsonb_build_object(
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

  -- ---- croissance : KPI principal = parrainages activés / utilisateurs actifs ----
  -- action significative = vote, session terminée (poll_sessions.finished_at), Kudo consulté (flames.seen_at)
  select count(distinct a.uid) into v_active
  from (
    select v.voter_id as uid from votes v
      where v.voter_id is not null and v.created_at >= v_since and v.created_at <= p_now
    union
    select s.user_id from poll_sessions s
      where s.finished_at is not null and s.finished_at >= v_since and s.finished_at <= p_now
    union
    select f.recipient_id from flames f
      where f.seen_at >= v_since and f.seen_at <= p_now
  ) a;
  select count(*) filter (where e.event = 'referral_qualified'),
         count(*) filter (where e.event = 'share_intent')
    into v_qualified, v_intents
  from events e where e.created_at >= v_since and e.created_at <= p_now;
  select jsonb_build_object(
           'activeUsers', v_active,
           'activatedReferrals', v_qualified,
           'activationRate', case when v_active > 0 then round(v_qualified::numeric / v_active, 4) else 0 end,
           'shareIntents', v_intents,
           'personal', jsonb_build_object(
             'visits', count(*) filter (where e.event = 'referral_visit' and e.link_kind = 'personal'),
             'signupsAttributed', count(*) filter (where e.event = 'signup_attributed' and e.link_kind = 'personal'),
             'activated', count(*) filter (where e.event = 'referral_qualified' and e.link_kind = 'personal')),
           'community', jsonb_build_object(
             'visits', count(*) filter (where e.event = 'referral_visit' and e.link_kind = 'community'),
             'signupsAttributed', count(*) filter (where e.event = 'signup_attributed' and e.link_kind = 'community'),
             'activated', count(*) filter (where e.event = 'referral_qualified' and e.link_kind = 'community')))
    into v_g
  from events e where e.created_at >= v_since and e.created_at <= p_now;

  -- ---- rétention (jours civils Africa/Abidjan) ----
  with acts as (
    select v.voter_id as uid, (v.created_at at time zone c_tz)::date as d from votes v where v.voter_id is not null
    union
    select s.user_id, (s.finished_at at time zone c_tz)::date from poll_sessions s where s.finished_at is not null
    union
    select f.recipient_id, (f.seen_at at time zone c_tz)::date from flames f where f.seen_at is not null
  ),
  coh as (
    select p.id, (p.created_at at time zone c_tz)::date as sd
    from profiles p where p.created_at >= v_since and p.created_at <= p_now
  ),
  m as (
    select
      count(*) filter (where c.sd + 7 < v_today) as strict_n,
      count(*) filter (where c.sd + 7 < v_today
                         and exists (select 1 from acts a where a.uid = c.id and a.d = c.sd + 7)) as strict_k,
      count(*) filter (where c.sd + 13 < v_today) as range_n,
      count(*) filter (where c.sd + 13 < v_today
                         and exists (select 1 from acts a where a.uid = c.id and a.d between c.sd + 7 and c.sd + 13)) as range_k
    from coh c
  )
  select jsonb_build_object(
           'timezone', c_tz,
           'd7Strict', jsonb_build_object('cohort', m.strict_n, 'retained', m.strict_k,
                         'rate', case when m.strict_n > 0 then round(m.strict_k::numeric / m.strict_n, 4) else 0 end),
           'd7to13', jsonb_build_object('cohort', m.range_n, 'retained', m.range_k,
                         'rate', case when m.range_n > 0 then round(m.range_k::numeric / m.range_n, 4) else 0 end))
    into v_r
  from m;

  return v_base || jsonb_build_object('growth', v_g, 'retention', v_r);
end
$$;

select app_private.fl_harden_functions();
