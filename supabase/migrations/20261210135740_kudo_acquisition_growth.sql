-- KUDO — acquisition publique et recherche de communauté.
-- Cette migration est additive : elle ne change pas les règles de vote, de rattachement ni d'ouverture.

alter table public.events drop constraint if exists events_event_check;
alter table public.events add constraint events_event_check check (event in (
  'invite_click', 'join', 'first_vote', 'install_prompt_shown', 'install_accepted',
  'notif_prompt_shown', 'notif_accepted', 'share_clicked', 'share_completed',
  'account_secured', 'return_d7', 'share_intent', 'referral_visit', 'signup_attributed',
  'session_completed', 'referral_qualified', 'landing_view', 'promo_join_intent',
  'promo_create_intent', 'promo_search', 'public_qr_open', 'personal_qr_open',
  'promo_request_started', 'promo_request_submitted', 'promo_request_accepted',
  'promo_request_rejected', 'promo_opened'
));

-- Une ouverture est enregistrée une seule fois, au moment où le seuil est réellement atteint.
create or replace function public.fl_refresh_open(p_promo uuid, p_force boolean default false, p_now timestamptz default now())
returns boolean
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  pr public.promos;
  s public.settings;
  v_count int;
  v_thr int;
  v_opened boolean := false;
  v_member uuid;
begin
  select * into pr from public.promos where id = p_promo for update;
  if not found then return false; end if;
  select * into s from public.settings;
  v_count := public.fl_pool_count(p_promo);
  v_thr := coalesce(pr.open_threshold, s.open_threshold);
  if p_force then
    if v_count >= v_thr then
      v_opened := pr.opened_at is null;
      update public.promos set opened_at = coalesce(opened_at, p_now) where id = p_promo returning * into pr;
    else
      update public.promos set opened_at = null where id = p_promo returning * into pr;
    end if;
  elsif pr.opened_at is null and v_count >= v_thr then
    v_opened := true;
    update public.promos set opened_at = p_now where id = p_promo returning * into pr;
  end if;
  if v_opened then
    select user_id into v_member from public.memberships where promo_id = p_promo and status = 'active' order by joined_at limit 1;
    if v_member is not null then
      insert into public.events(event, user_id, promo_id, created_at)
      values ('promo_opened', v_member, p_promo, p_now) on conflict do nothing;
    end if;
  end if;
  return pr.opened_at is not null;
end
$$;

alter table public.push_log drop constraint if exists push_log_kind_check;
alter table public.push_log add constraint push_log_kind_check
  check (kind in ('new_kudo', 'flame_delivered', 'welcome', 'session_ready', 'promo_new_members', 'promo_opened', 'weekly_leaderboard'));

-- Parrainage personnel sans promotion : aucun lien vers une communauté fictive.
create table if not exists public.discovery_referrals (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null unique references auth.users(id) on delete cascade,
  owner_visitor_id text,
  code text not null unique check (code ~ '^[a-f0-9]{14}$'),
  created_at timestamptz not null default now()
);
alter table public.discovery_referrals enable row level security;
revoke all on public.discovery_referrals from public, anon, authenticated;
alter table public.memberships add column if not exists discovery_referrer_id uuid references auth.users(id) on delete set null;
alter table public.events add column if not exists source_owner_id uuid references auth.users(id) on delete set null;
alter table public.events add column if not exists discovery_referral_id uuid references public.discovery_referrals(id) on delete set null;
create index if not exists memberships_discovery_referrer_idx on public.memberships(discovery_referrer_id) where discovery_referrer_id is not null;
create unique index if not exists events_discovery_referral_visit_uq on public.events(visitor_id, discovery_referral_id)
  where event = 'referral_visit' and discovery_referral_id is not null;
create unique index if not exists events_discovery_qr_open_uq on public.events(visitor_id, discovery_referral_id)
  where event = 'personal_qr_open' and discovery_referral_id is not null;

create or replace function public.fl_get_personal_invite(p_user uuid, p_visitor text default null)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare v_row public.discovery_referrals; v_code text; v_base jsonb;
begin
  if exists (select 1 from public.memberships where user_id = p_user) then
    v_base := public.fl_get_invite(p_user);
  else
    if not exists (select 1 from auth.users where id = p_user) then perform fl_err('not_found', 'Compte introuvable.'); end if;
    select * into v_row from public.discovery_referrals where owner_user_id = p_user;
    if not found then
      loop
        v_code := left(replace(gen_random_uuid()::text, '-', ''), 14);
        begin
          insert into public.discovery_referrals(owner_user_id, owner_visitor_id, code)
          values (p_user, p_visitor, v_code) returning * into v_row;
          exit;
        exception when unique_violation then
          select * into v_row from public.discovery_referrals where owner_user_id = p_user;
          if found then exit; end if;
        end;
      end loop;
    end if;
    v_base := jsonb_build_object('code', v_row.code, 'joinedCount',
      (select count(*) from public.memberships where discovery_referrer_id = p_user), 'promo', null, 'source', 'discovery');
  end if;
  return v_base || jsonb_build_object(
    'visitCount', (select count(*) from public.events where event = 'referral_visit' and (referrer_id = p_user or source_owner_id = p_user)),
    'signupCount', (select count(*) from public.events where event = 'signup_attributed' and (referrer_id = p_user or source_owner_id = p_user)),
    'eligibleCount', (select count(*) from public.memberships m join public.profiles p on p.id = m.user_id
      where m.status = 'active' and (m.referrer_id = p_user or m.discovery_referrer_id = p_user) and p.created_at <= now() - interval '48 hours'),
    'activatedCount', (select count(*) from public.events where event = 'referral_qualified' and (referrer_id = p_user or source_owner_id = p_user))
  );
end
$$;

create or replace function public.fl_user_exists(p_user uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$ select exists (select 1 from auth.users where id = p_user) $$;

create or replace function public.fl_discovery_referral_visit(p_code text, p_visitor text, p_is_bot boolean default false, p_now timestamptz default now())
returns boolean
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare r public.discovery_referrals;
begin
  select * into r from public.discovery_referrals where code = lower(p_code);
  if not found then return false; end if;
  if p_visitor is not null and not p_is_bot then
    insert into public.events(event, visitor_id, source_owner_id, discovery_referral_id, link_kind, created_at)
    values ('referral_visit', lower(p_visitor), r.owner_user_id, r.id, 'personal', p_now) on conflict do nothing;
  end if;
  return true;
end
$$;

create or replace function public.fl_record_discovery_qr_open(p_user uuid, p_visitor text, p_now timestamptz default now())
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare r public.discovery_referrals;
begin
  select * into r from public.discovery_referrals where owner_user_id = p_user;
  if r.id is not null and p_visitor is not null then
    insert into public.events(event, visitor_id, source_owner_id, discovery_referral_id, link_kind, created_at)
    values ('personal_qr_open', lower(p_visitor), p_user, r.id, 'personal', p_now) on conflict do nothing;
  end if;
end
$$;

drop function if exists public.fl_join(uuid, text, text, text, text, text, timestamptz);
create or replace function public.fl_join(
  p_user uuid, p_invite_code text, p_display_name text, p_gender text default null,
  p_class_nickname text default null, p_visitor_id text default null, p_now timestamptz default now(),
  p_discovery_referral_code text default null
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  inv public.invites; pr public.promos; s public.settings;
  v_ref uuid; v_source_owner uuid; v_discovery_id uuid; v_owner_visitor text;
  v_via boolean := false; v_kind text;
begin
  if exists (select 1 from public.profiles where id = p_user) then perform fl_err('already_member', 'Tu es déjà inscrit(e).'); end if;
  select * into inv from public.invites where code = lower(p_invite_code) and revoked_at is null;
  if not found then perform fl_err('not_found', 'Lien d''invitation inconnu.'); end if;
  if p_visitor_id is not null and exists (select 1 from public.profiles where visitor_id = p_visitor_id) then
    perform fl_err('conflict', 'Un compte existe déjà sur ce navigateur.');
  end if;
  select * into s from public.settings;
  select * into pr from public.promos where id = inv.promo_id;
  if inv.owner_user_id is not null then
    select user_id into v_ref from public.memberships where user_id = inv.owner_user_id and status in ('active','quarantined');
    v_via := v_ref is not null;
  end if;
  if p_discovery_referral_code is not null then
    select id, owner_user_id into v_discovery_id, v_source_owner from public.discovery_referrals
    where code = lower(p_discovery_referral_code) and owner_user_id <> p_user;
    if v_source_owner is not null then
      select owner_visitor_id into v_owner_visitor from public.discovery_referrals where id = v_discovery_id;
      if v_owner_visitor is not null and v_owner_visitor = p_visitor_id then
        v_source_owner := null; v_discovery_id := null;
      end if;
    end if;
  end if;
  if v_source_owner is null then v_source_owner := v_ref; end if;
  v_kind := case when v_source_owner is not null then 'personal' else 'community' end;

  begin
    insert into public.profiles (id, display_name, class_nickname, gender, adult_confirmed_at, visitor_id, last_seen_at, created_at)
    values (p_user, p_display_name, nullif(p_class_nickname, ''), nullif(p_gender, ''), p_now, p_visitor_id, p_now, p_now);
  exception when unique_violation then perform fl_err('conflict', 'Un compte existe déjà sur ce navigateur.');
  end;
  insert into public.memberships(user_id, promo_id, role, status, invite_id, referrer_id, via_player_link, discovery_referrer_id, joined_at)
  values (p_user, pr.id, 'player', 'active', inv.id, v_ref, v_via, v_source_owner, p_now);

  insert into public.events(event, user_id, visitor_id, promo_id, invite_id, link_kind, referrer_id, source_owner_id, discovery_referral_id, created_at)
  values ('join', p_user, p_visitor_id, pr.id, inv.id, v_kind, v_ref, v_source_owner, v_discovery_id, p_now);
  insert into public.events(event, user_id, visitor_id, promo_id, invite_id, link_kind, referrer_id, source_owner_id, discovery_referral_id, created_at)
  values ('signup_attributed', p_user, p_visitor_id, pr.id, inv.id, v_kind, v_ref, v_source_owner, v_discovery_id, p_now);

  perform public.fl_create_invite(pr.id, p_user);
  perform public.fl_refresh_pool_open(pr.id, false, p_now);
  if s.welcome_flame_enabled then
    insert into public.flames(recipient_id, question_id, kind, deliver_at, created_at)
    values (p_user, '00000000-0000-4000-8000-000000000001', 'welcome', p_now + make_interval(mins => s.welcome_flame_delay_minutes), p_now);
  end if;
  return jsonb_build_object('userId', p_user, 'promoId', pr.id);
end
$$;

create or replace function public.fl_try_qualify_referral(p_user uuid, p_now timestamptz default now())
returns boolean
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare m public.memberships; p public.profiles; ev public.events; rp public.profiles; rm public.memberships; v_rows int; v_owner_visitor text;
begin
  select * into m from public.memberships where user_id = p_user;
  select * into p from public.profiles where id = p_user;
  if m.user_id is null or m.status <> 'active' or p.visitor_id is null then return false; end if;
  select * into ev from public.events where user_id = p_user and event = 'signup_attributed';
  if not found then return false; end if;
  if ev.link_kind = 'personal' then
    if ev.source_owner_id is null or ev.source_owner_id = p_user then return false; end if;
    if ev.referrer_id is not null then
      select * into rp from public.profiles where id = ev.referrer_id;
      select * into rm from public.memberships where user_id = ev.referrer_id;
      if rp.id is null or rm.user_id is null or rm.status <> 'active' then return false; end if;
      if rp.visitor_id is not null and rp.visitor_id = p.visitor_id then return false; end if;
    else
      select owner_visitor_id into v_owner_visitor from public.discovery_referrals
      where id = ev.discovery_referral_id and owner_user_id = ev.source_owner_id;
      if not found or (v_owner_visitor is not null and v_owner_visitor = p.visitor_id) then return false; end if;
    end if;
  end if;
  insert into public.events(event, user_id, visitor_id, promo_id, invite_id, link_kind, referrer_id, source_owner_id, discovery_referral_id, created_at)
  values ('referral_qualified', p_user, p.visitor_id, m.promo_id, ev.invite_id, ev.link_kind, ev.referrer_id, ev.source_owner_id, ev.discovery_referral_id, p_now)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end
$$;

-- File d'ouverture prioritaire, éligible uniquement aux membres actifs avec notifications activées.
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
  select * into s from public.settings;
  if public.fl_push_is_quiet(p_now) then return '[]'::jsonb; end if;
  with eligible as (
    select p.id as user_id, m.promo_id, p.created_at as joined_at, p.last_seen_at
    from public.profiles p join public.memberships m on m.user_id = p.id and m.status = 'active'
    where p.notifications_enabled and exists (select 1 from public.push_subscriptions ps where ps.user_id = p.id)
      and (select count(*) from public.push_log pl where pl.user_id = p.id and pl.sent_at >= v_day_start) < 2
      and not exists (select 1 from public.push_log pl where pl.user_id = p.id and pl.sent_at > p_now - interval '3 hours')
  ),
  c_open as (
    select e.user_id, 'promo_opened'::text as kind, ('opened:' || ev.id)::text as tag, 1 as n, 0 as prio
    from eligible e join public.events ev on ev.event = 'promo_opened' and ev.promo_id = e.promo_id
    where ev.created_at > p_now - interval '24 hours'
  ),
  c_flames as (
    select e.user_id, 'new_kudo'::text as kind, 'kudo:' || extract(epoch from max(f.deliver_at))::bigint as tag,
           count(*)::int as n, 1 as prio
    from eligible e join public.flames f on f.recipient_id = e.user_id and f.kind = 'vote' and f.notified_at is null
      and f.deliver_at <= p_now and f.deliver_at > p_now - interval '24 hours'
    where s.push_flame_enabled group by e.user_id
  ),
  c_welcome as (
    select e.user_id, 'welcome'::text as kind, 'welcome'::text as tag, 1 as n, 2 as prio
    from eligible e where exists (select 1 from public.flames f where f.recipient_id = e.user_id and f.kind = 'welcome'
      and f.notified_at is null and f.deliver_at <= p_now and f.deliver_at > p_now - interval '24 hours')
  ),
  c_session as (
    select e.user_id, 'session_ready'::text as kind, ('session:' || ls.id)::text as tag, 1 as n, 3 as prio
    from eligible e join lateral (select x.id, x.finished_at from public.poll_sessions x where x.user_id = e.user_id
      and x.finished_at is not null order by x.finished_at desc limit 1) ls on true
    where ls.finished_at + make_interval(mins => s.pause_minutes) <= p_now
      and ls.finished_at + make_interval(mins => s.pause_minutes) > p_now - interval '12 hours'
      and (e.last_seen_at is null or e.last_seen_at < ls.finished_at + make_interval(mins => s.pause_minutes))
      and not exists (select 1 from public.poll_sessions o where o.user_id = e.user_id and o.finished_at is null)
      and exists (select 1 from public.promos pr where pr.id = e.promo_id and pr.opened_at is not null)
  ),
  c_members as (
    select x.user_id, 'promo_new_members'::text as kind,
      ('members:' || to_char(p_now at time zone 'Africa/Abidjan', 'YYYYMMDD'))::text as tag, x.n, 4 as prio
    from (select e.user_id, count(*)::int as n from eligible e
      join public.memberships nm on nm.status = 'active' and nm.user_id <> e.user_id
        and nm.promo_id in (select public.fl_pool_promo_ids(e.promo_id))
        and nm.joined_at > greatest(e.joined_at, p_now - interval '3 days',
          coalesce((select max(pl.sent_at) from public.push_log pl where pl.user_id = e.user_id and pl.kind = 'promo_new_members'), '-infinity'::timestamptz))
      group by e.user_id having count(*) >= 3) x
  ),
  allc as (select * from c_open union all select * from c_flames union all select * from c_welcome union all select * from c_session union all select * from c_members),
  best as (select distinct on (a.user_id) a.* from allc a
    where not exists (select 1 from public.push_log pl where pl.user_id = a.user_id and pl.tag = a.tag)
    order by a.user_id, a.prio)
  select coalesce(jsonb_agg(jsonb_build_object('userId', b.user_id, 'kind', b.kind, 'tag', b.tag, 'count', b.n) order by b.prio, b.user_id), '[]'::jsonb)
  into v_res from (select * from best order by prio, user_id limit p_limit) b;
  return v_res;
end
$$;

-- La recherche publique ne divulgue que l'identité de la promo, son compteur et le code générique déjà partageable.
create or replace function public.fl_public_promos_search(
  p_etablissement text default null,
  p_filiere text default null,
  p_niveau text default null,
  p_annee text default null,
  p_now timestamptz default now()
)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(x.row order by lower(x.etablissement), lower(x.filiere), lower(x.niveau), lower(x.annee)), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', pr.id, 'label', public.fl_label(pr), 'etablissement', pr.etablissement, 'filiere', pr.filiere,
      'niveau', pr.niveau, 'annee', pr.annee,
      'memberCount', x.public_promo->'memberCount',
      'openThreshold', x.public_promo->'openThreshold',
      'isOpen', x.public_promo->'isOpen',
      'missing', x.public_promo->'missing',
      'inviteCode', i.code
    ) as row,
      pr.etablissement, pr.filiere, pr.niveau, pr.annee
    from public.promos pr
    join public.invites i on i.promo_id = pr.id and i.owner_user_id is null and i.revoked_at is null
    cross join lateral (select public.fl_promo_public(pr.id, p_now) as public_promo) x
    where (p_etablissement is null or lower(pr.etablissement) = lower(btrim(p_etablissement)))
      and (p_filiere is null or lower(pr.filiere) = lower(btrim(p_filiere)))
      and (p_niveau is null or lower(pr.niveau) = lower(btrim(p_niveau)))
      and (p_annee is null or lower(pr.annee) = lower(btrim(p_annee)))
    order by lower(pr.etablissement), lower(pr.filiere), lower(pr.niveau), lower(pr.annee)
    limit 500
  ) x
$$;

-- Les événements publics ne portent jamais de compte utilisateur, seulement le cookie visiteur opaque.
create or replace function public.fl_record_public_event(p_visitor text, p_event text, p_now timestamptz default now())
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
begin
  if p_event not in ('landing_view', 'promo_join_intent', 'promo_create_intent', 'promo_search', 'public_qr_open', 'promo_request_started') then
    perform fl_err('validation', 'Événement public invalide.');
  end if;
  if p_visitor is null or p_visitor !~ '^[0-9a-fA-F-]{36}$' then
    perform fl_err('validation', 'Visiteur invalide.');
  end if;
  insert into public.events (event, visitor_id, created_at)
  values (p_event, lower(p_visitor), p_now);
end
$$;

-- Demandes de création : l'adresse vient de l'identité Supabase vérifiée, jamais d'un champ libre du navigateur.
create table if not exists public.promo_creation_requests (
  id uuid primary key default gen_random_uuid(),
  requester_user_id uuid not null references auth.users(id) on delete cascade,
  visitor_id text,
  requester_first_name text not null check (char_length(requester_first_name) between 2 and 30),
  etablissement text not null check (char_length(etablissement) between 2 and 120),
  filiere text not null check (char_length(filiere) between 1 and 120),
  niveau text not null check (char_length(niveau) between 1 and 40),
  annee text not null check (char_length(annee) between 1 and 20),
  adult_confirmed_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'more_info')),
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  requester_response text check (requester_response is null or char_length(requester_response) <= 500),
  promo_id uuid references public.promos(id) on delete set null,
  submitted_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null
);
create index if not exists promo_creation_requests_status_idx on public.promo_creation_requests(status, submitted_at);
create unique index if not exists promo_creation_requests_open_identity_uq
  on public.promo_creation_requests (lower(btrim(etablissement)), lower(btrim(filiere)), lower(btrim(niveau)), lower(btrim(annee)))
  where status in ('pending', 'more_info');
create unique index if not exists promo_creation_requests_open_requester_uq
  on public.promo_creation_requests (requester_user_id) where status in ('pending', 'more_info');
alter table public.promo_creation_requests enable row level security;
revoke all on public.promo_creation_requests from public, anon, authenticated;

create or replace function public.fl_promo_request_create(
  p_requester uuid, p_first_name text, p_etablissement text, p_filiere text, p_niveau text, p_annee text,
  p_is_adult boolean, p_visitor text default null, p_now timestamptz default now()
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_email text;
  v_promo public.promos;
  v_inv public.invites;
  v_request public.promo_creation_requests;
begin
  if not p_is_adult then
    perform fl_err('adult_required', 'Tu dois avoir 18 ans ou plus pour demander une promotion.');
  end if;
  select email into v_email from auth.users
  where id = p_requester and not is_anonymous and email_confirmed_at is not null;
  if v_email is null then
    perform fl_err('forbidden', 'Vérifie ton adresse e-mail avant d’envoyer la demande.');
  end if;
  if exists (select 1 from public.memberships where user_id = p_requester) then
    perform fl_err('already_member', 'Tu as déjà rejoint une promotion.');
  end if;

  select * into v_promo from public.promos
  where lower(etablissement) = lower(btrim(p_etablissement))
    and lower(filiere) = lower(btrim(p_filiere))
    and lower(niveau) = lower(btrim(p_niveau))
    and lower(annee) = lower(btrim(p_annee));
  if found then
    select * into v_inv from public.invites
    where promo_id = v_promo.id and owner_user_id is null and revoked_at is null;
    return jsonb_build_object('status', 'existing', 'promoId', v_promo.id, 'inviteCode', v_inv.code,
      'label', fl_label(v_promo));
  end if;

  select * into v_request from public.promo_creation_requests
  where lower(etablissement) = lower(btrim(p_etablissement))
    and lower(filiere) = lower(btrim(p_filiere))
    and lower(niveau) = lower(btrim(p_niveau))
    and lower(annee) = lower(btrim(p_annee))
    and status in ('pending', 'more_info')
  limit 1;
  if found then
    return jsonb_build_object('status', 'pending', 'requestId', v_request.id);
  end if;

  insert into public.promo_creation_requests (
    requester_user_id, visitor_id, requester_first_name, etablissement, filiere, niveau, annee,
    adult_confirmed_at, status, submitted_at
  ) values (
    p_requester, p_visitor, btrim(p_first_name), btrim(p_etablissement), btrim(p_filiere), btrim(p_niveau),
    btrim(p_annee), p_now, 'pending', p_now
  ) returning * into v_request;

  if p_visitor is not null then
    insert into public.events (event, visitor_id, created_at) values ('promo_request_submitted', p_visitor, p_now);
  end if;
  return jsonb_build_object('status', 'submitted', 'requestId', v_request.id);
exception when unique_violation then
  select * into v_request from public.promo_creation_requests
  where lower(etablissement) = lower(btrim(p_etablissement))
    and lower(filiere) = lower(btrim(p_filiere))
    and lower(niveau) = lower(btrim(p_niveau))
    and lower(annee) = lower(btrim(p_annee))
    and status in ('pending', 'more_info')
  limit 1;
  if found then return jsonb_build_object('status', 'pending', 'requestId', v_request.id); end if;
  perform fl_err('conflict', 'Une demande est déjà en cours avec ton compte.');
end
$$;

create or replace function public.fl_admin_promo_requests_list(p_actor uuid, p_status text default null)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'etablissement', r.etablissement, 'filiere', r.filiere, 'niveau', r.niveau, 'annee', r.annee,
      'requesterFirstName', r.requester_first_name,
      'requesterEmail', (select u.email from auth.users u where u.id = r.requester_user_id),
      'submittedAt', r.submitted_at, 'status', r.status, 'decisionNote', r.decision_note,
      'promoId', r.promo_id,
      'duplicatePromoId', (select p.id from public.promos p where lower(p.etablissement)=lower(r.etablissement)
        and lower(p.filiere)=lower(r.filiere) and lower(p.niveau)=lower(r.niveau) and lower(p.annee)=lower(r.annee) limit 1),
      'duplicateInviteCode', (select i.code from public.promos p join public.invites i on i.promo_id=p.id
        and i.owner_user_id is null and i.revoked_at is null where lower(p.etablissement)=lower(r.etablissement)
        and lower(p.filiere)=lower(r.filiere) and lower(p.niveau)=lower(r.niveau) and lower(p.annee)=lower(r.annee) limit 1)
    ) order by r.submitted_at)
    from public.promo_creation_requests r
    where p_status is null or r.status = p_status
  ), '[]'::jsonb);
end
$$;

create or replace function public.fl_promo_request_mine(p_requester uuid)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', r.id, 'etablissement', r.etablissement, 'filiere', r.filiere, 'niveau', r.niveau, 'annee', r.annee,
    'status', r.status, 'decisionNote', r.decision_note, 'requesterResponse', r.requester_response,
    'submittedAt', r.submitted_at, 'promoId', r.promo_id,
    'inviteCode', (select i.code from public.invites i where i.promo_id = r.promo_id and i.owner_user_id is null and i.revoked_at is null limit 1)
  )
  from public.promo_creation_requests r
  where r.requester_user_id = p_requester
  order by r.submitted_at desc limit 1
$$;

create or replace function public.fl_promo_request_respond(p_requester uuid, p_request uuid, p_response text, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare r public.promo_creation_requests;
begin
  if char_length(btrim(coalesce(p_response, ''))) < 3 or char_length(p_response) > 500 then
    perform fl_err('validation', 'Ajoute les informations demandées (500 caractères maximum).');
  end if;
  update public.promo_creation_requests set status = 'pending', requester_response = btrim(p_response)
  where id = p_request and requester_user_id = p_requester and status = 'more_info'
  returning * into r;
  if not found then perform fl_err('not_found', 'Demande à compléter introuvable.'); end if;
  return jsonb_build_object('id', r.id, 'status', r.status);
end
$$;

create or replace function public.fl_admin_promo_request_review(
  p_actor uuid, p_request uuid, p_action text, p_note text default null, p_now timestamptz default now()
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  r public.promo_creation_requests;
  v_promo jsonb;
  v_promo_id uuid;
begin
  if p_action not in ('accept', 'reject', 'more_info') then perform fl_err('validation', 'Action inconnue.'); end if;
  if p_action in ('reject', 'more_info') and nullif(btrim(p_note), '') is null then
    perform fl_err('validation', 'Un motif ou un détail est requis.');
  end if;
  select * into r from public.promo_creation_requests where id = p_request for update;
  if not found then perform fl_err('not_found', 'Demande introuvable.'); end if;
  if r.status not in ('pending', 'more_info') then perform fl_err('conflict', 'Cette demande a déjà été traitée.'); end if;

  if p_action = 'accept' then
    if exists (select 1 from public.promos p where lower(p.etablissement)=lower(r.etablissement)
      and lower(p.filiere)=lower(r.filiere) and lower(p.niveau)=lower(r.niveau) and lower(p.annee)=lower(r.annee)) then
      perform fl_err('conflict', 'Une promotion identique existe déjà. Oriente la demande vers cette communauté.');
    end if;
    if exists (select 1 from public.memberships where user_id = r.requester_user_id) then
      perform fl_err('conflict', 'Le demandeur a déjà rejoint une promotion.');
    end if;
    if not exists (select 1 from auth.users where id = r.requester_user_id and not is_anonymous and email_confirmed_at is not null) then
      perform fl_err('conflict', 'Le compte du demandeur n’a plus d’adresse vérifiée.');
    end if;
    v_promo := public.fl_admin_promo_create(jsonb_build_object(
      'etablissement', r.etablissement, 'filiere', r.filiere, 'niveau', r.niveau, 'annee', r.annee,
      'openThreshold', null, 'scope', 'promo'
    ), p_now, p_actor);
    v_promo_id := (v_promo ->> 'id')::uuid;
    insert into public.profiles (id, display_name, gender, adult_confirmed_at, created_at, last_seen_at)
    values (r.requester_user_id, r.requester_first_name, null, r.adult_confirmed_at, p_now, p_now)
    on conflict (id) do nothing;
    insert into public.memberships (user_id, promo_id, role, status, joined_at)
    values (r.requester_user_id, v_promo_id, 'ambassador', 'active', p_now);
    perform public.fl_create_invite(v_promo_id, r.requester_user_id);
    perform public.fl_refresh_pool_open(v_promo_id, false, p_now);
    update public.promo_creation_requests set status = 'accepted', promo_id = v_promo_id,
      decision_note = nullif(btrim(p_note), ''), decided_at = p_now, decided_by = p_actor where id = r.id;
    insert into public.events (event, user_id, promo_id, created_at)
    values ('promo_request_accepted', r.requester_user_id, v_promo_id, p_now) on conflict do nothing;
    perform public.fl_audit(p_actor, 'promo_request_accept', r.requester_user_id, v_promo_id, null,
      jsonb_build_object('requestId', r.id));
    return jsonb_build_object('status', 'accepted', 'promoId', v_promo_id);
  end if;

  update public.promo_creation_requests set
    status = case when p_action = 'reject' then 'rejected' else 'more_info' end,
    decision_note = btrim(p_note), decided_at = p_now, decided_by = p_actor
  where id = r.id;
  if p_action = 'reject' then
    insert into public.events (event, visitor_id, created_at) values ('promo_request_rejected', r.visitor_id, p_now);
  end if;
  perform public.fl_audit(p_actor, 'promo_request_' || p_action, r.requester_user_id, null, null,
    jsonb_build_object('requestId', r.id, 'noteLength', char_length(p_note)));
  return jsonb_build_object('status', case when p_action = 'reject' then 'rejected' else 'more_info' end);
end
$$;

create or replace function public.fl_admin_acquisition_kpis(p_days int default 28, p_now timestamptz default now())
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_base jsonb := public.fl_admin_kpis(p_days, p_now);
  v_extra jsonb;
  v_funnel jsonb;
  v_since timestamptz := p_now - make_interval(days => p_days);
begin
  select coalesce(jsonb_object_agg(f.event, coalesce(c.n, 0)), '{}'::jsonb) into v_extra
  from (values ('landing_view'), ('promo_join_intent'), ('promo_create_intent'), ('promo_search'),
    ('public_qr_open'), ('personal_qr_open'), ('promo_request_started'), ('promo_request_submitted'),
    ('promo_request_accepted'), ('promo_request_rejected'), ('promo_opened')) as f(event)
  left join (
    select e.event, count(distinct coalesce(e.user_id::text, e.visitor_id)) as n
    from public.events e where e.created_at >= v_since and e.created_at <= p_now group by e.event
  ) c on c.event = f.event;
  v_funnel := coalesce(v_base->'funnel', '{}'::jsonb) || v_extra;
  return v_base || jsonb_build_object(
    'funnel', v_funnel,
    'acquisition', jsonb_build_object(
      'landingVisits', coalesce((v_funnel->>'landing_view')::int, 0),
      'requestsPending', (select count(*) from public.promo_creation_requests where status in ('pending','more_info')),
      'requestsAccepted', (select count(*) from public.promo_creation_requests where status = 'accepted'),
      'requestsRejected', (select count(*) from public.promo_creation_requests where status = 'rejected'),
      'promosOpen', (select count(*) from public.promos where opened_at is not null),
      'promosWaiting', (select count(*) from public.promos where opened_at is null),
      'usersActivated', (select count(distinct user_id) from public.events where event = 'session_completed' and created_at >= v_since and created_at <= p_now),
      'cardShares', (select count(*) from public.events where event = 'share_completed' and created_at >= v_since and created_at <= p_now),
      'personalSignups', coalesce((select count(*) from public.events where event = 'signup_attributed' and link_kind = 'personal' and created_at >= v_since and created_at <= p_now), 0)
    )
  );
end
$$;

select app_private.fl_harden_functions();
