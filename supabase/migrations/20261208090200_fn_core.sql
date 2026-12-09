-- =====================================================================
-- Flamme — logique métier (1/7) : noyau
--
-- Toutes les fonctions `fl_*` sont SECURITY DEFINER, s'exécutent avec
-- `search_path` figé et ne sont appelables QUE par `service_role`
-- (cf. 20261208099900_hardening.sql). Elles ne font pas confiance au
-- client : l'identité (`p_user`) vient de la session vérifiée par le
-- serveur Next.js.
--
-- Convention d'erreur : `raise exception '<code>'` avec SQLSTATE P0001,
-- où <code> est un `ErrorCode` du contrat (not_found, forbidden, ...).
-- Le détail lisible est dans `detail`.
--
-- Toutes les fonctions sensibles au temps prennent `p_now` (défaut now())
-- pour être testables sans attendre.
-- =====================================================================

create or replace function public.fl_err(p_code text, p_detail text default null)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception '%', p_code using errcode = 'P0001', detail = p_detail;
end
$$;

create or replace function public.fl_label(p public.promos)
returns text
language sql immutable
set search_path = public, pg_temp
as $$
  select concat_ws(' · ', p.etablissement, p.filiere, p.niveau, p.annee)
$$;

-- Lundi 00:00 UTC de la semaine de p_now (Côte d'Ivoire = UTC+0)
create or replace function public.fl_week_start(p_now timestamptz default now())
returns date
language sql immutable
set search_path = public, pg_temp
as $$
  select date_trunc('week', p_now at time zone 'utc')::date
$$;

create or replace function public.fl_week_start_ts(p_now timestamptz default now())
returns timestamptz
language sql immutable
set search_path = public, pg_temp
as $$
  select date_trunc('week', p_now at time zone 'utc') at time zone 'utc'
$$;

-- Code d'invitation court (7 caractères, alphabet sans ambiguïté), source aléatoire forte
create or replace function public.fl_new_code()
returns text
language plpgsql volatile
set search_path = public, pg_temp
as $$
declare
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  b bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  r text := '';
  i int;
begin
  for i in 0..6 loop
    r := r || substr(alphabet, 1 + (get_byte(b, i) % length(alphabet)), 1);
  end loop;
  return r;
end
$$;

create or replace function public.fl_create_invite(p_promo uuid, p_owner uuid default null)
returns public.invites
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  inv public.invites;
  attempts int := 0;
begin
  loop
    attempts := attempts + 1;
    begin
      insert into invites (code, promo_id, owner_user_id)
      values (fl_new_code(), p_promo, p_owner)
      returning * into inv;
      return inv;
    exception when unique_violation then
      if p_owner is not null then
        select * into inv from invites where owner_user_id = p_owner;
      else
        select * into inv from invites where promo_id = p_promo and owner_user_id is null and revoked_at is null;
      end if;
      if found then
        return inv;
      end if;
      if attempts >= 10 then
        raise;
      end if;
    end;
  end loop;
end
$$;

-- ---------------------------------------------------------------------
-- Périmètre (« pool ») d'une promo : elle-même, ou élargie à la filière /
-- l'établissement. Le périmètre est SYMÉTRIQUE : deux promos ne se mélangent
-- que si chacune a accepté un périmètre qui couvre l'autre.
-- ---------------------------------------------------------------------
create or replace function public.fl_pool_promo_ids(p_promo uuid)
returns setof uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select b.id
  from promos a
  join promos b on lower(a.etablissement) = lower(b.etablissement)
  where a.id = p_promo
    and (
      b.id = a.id
      or (
        (case a.scope when 'promo' then false when 'filiere' then lower(a.filiere) = lower(b.filiere) else true end)
        and (case b.scope when 'promo' then false when 'filiere' then lower(a.filiere) = lower(b.filiere) else true end)
      )
    )
$$;

create or replace function public.fl_pool_count(p_promo uuid)
returns int
language sql stable security definer
set search_path = public, pg_temp
as $$
  select count(*)::int
  from memberships m
  where m.status = 'active' and m.promo_id in (select fl_pool_promo_ids(p_promo))
$$;

-- ---------------------------------------------------------------------
-- Ouverture des promos (seuil réglable, « collante »)
-- ---------------------------------------------------------------------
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
begin
  select * into pr from promos where id = p_promo for update;
  if not found then
    return false;
  end if;
  select * into s from settings;
  v_count := fl_pool_count(p_promo);
  v_thr := coalesce(pr.open_threshold, s.open_threshold);
  if p_force then
    if v_count >= v_thr then
      update promos set opened_at = coalesce(opened_at, p_now) where id = p_promo returning * into pr;
    else
      update promos set opened_at = null where id = p_promo returning * into pr;
    end if;
  elsif pr.opened_at is null and v_count >= v_thr then
    update promos set opened_at = p_now where id = p_promo returning * into pr;
  end if;
  return pr.opened_at is not null;
end
$$;

create or replace function public.fl_refresh_pool_open(p_promo uuid, p_force boolean default false, p_now timestamptz default now())
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  r record;
begin
  for r in select pid from fl_pool_promo_ids(p_promo) as pid loop
    perform fl_refresh_open(r.pid, p_force, p_now);
  end loop;
end
$$;

-- PromoPublic (contrat)
create or replace function public.fl_promo_public(p_promo uuid, p_now timestamptz default now())
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  pr public.promos;
  s public.settings;
  v_count int;
  v_thr int;
  v_open boolean;
  v_amb text;
begin
  select * into pr from promos where id = p_promo;
  if not found then
    perform fl_err('not_found', 'Promo introuvable.');
  end if;
  select * into s from settings;
  v_count := fl_pool_count(p_promo);
  v_thr := coalesce(pr.open_threshold, s.open_threshold);
  v_open := pr.opened_at is not null or v_count >= v_thr;
  select p.display_name into v_amb
  from memberships m join profiles p on p.id = m.user_id
  where m.promo_id = p_promo and m.role = 'ambassador' and m.status = 'active'
  limit 1;
  return jsonb_build_object(
    'id', pr.id,
    'label', fl_label(pr),
    'etablissement', pr.etablissement,
    'filiere', pr.filiere,
    'niveau', pr.niveau,
    'annee', pr.annee,
    'memberCount', v_count,
    'openThreshold', v_thr,
    'isOpen', v_open,
    'missing', case when v_open then 0 else greatest(v_thr - v_count, 0) end,
    'scope', pr.scope,
    'suggestWiden', (
      not v_open
      and pr.scope <> 'etablissement'
      and p_now - greatest(pr.created_at, coalesce(pr.scope_changed_at, pr.created_at))
          > make_interval(days => s.widen_after_days)
    ),
    'ambassadorName', v_amb
  );
end
$$;

-- Membre actif (ou en attente de modération si p_allow_removed)
create or replace function public.fl_active_membership(p_user uuid, p_allow_removed boolean default false)
returns public.memberships
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  m public.memberships;
begin
  select * into m from memberships where user_id = p_user;
  if not found then
    perform fl_err('not_found', 'Profil introuvable : rejoins d''abord une promo.');
  end if;
  if m.status = 'removed' and not p_allow_removed then
    perform fl_err('forbidden', 'Ton profil est en attente de validation par l''ambassadeur de ta promo.');
  end if;
  return m;
end
$$;

-- ---------------------------------------------------------------------
-- Limitation de débit (fenêtre fixe, partagée entre toutes les instances des fonctions Vercel)
-- ---------------------------------------------------------------------
create or replace function public.fl_rate_limit(
  p_key text, p_limit int, p_window_seconds int, p_now timestamptz default now()
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_window timestamptz;
  v_hits int;
begin
  v_window := to_timestamp(floor(extract(epoch from p_now) / p_window_seconds) * p_window_seconds);
  insert into rate_limits as rl (key, window_start, hits)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set hits = rl.hits + 1
  returning rl.hits into v_hits;
  return jsonb_build_object(
    'allowed', v_hits <= p_limit,
    'remaining', greatest(p_limit - v_hits, 0),
    'retryAfter', ceil(extract(epoch from (v_window + make_interval(secs => p_window_seconds) - p_now)))::int
  );
end
$$;

-- ---------------------------------------------------------------------
-- Entonnoir
-- ---------------------------------------------------------------------
create or replace function public.fl_record_event(
  p_user uuid, p_visitor text, p_event text, p_now timestamptz default now()
)
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_promo uuid;
begin
  -- personne sans profil (pas encore inscrite) : on ne garde que le visiteur, s'il existe
  if p_user is not null and not exists (select 1 from profiles where id = p_user) then
    p_user := null;
  end if;
  if p_user is null and p_visitor is null then
    return;
  end if;
  if p_user is not null then
    select promo_id into v_promo from memberships where user_id = p_user;
  end if;
  insert into events (event, user_id, visitor_id, promo_id, created_at)
  values (p_event, p_user, p_visitor, v_promo, p_now)
  on conflict do nothing;
end
$$;

-- Activité du jour + `return_d7` (calculé côté serveur : première activité
-- à partir du 7e jour calendaire après l'inscription).
create or replace function public.fl_touch(p_user uuid, p_now timestamptz default now())
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_joined timestamptz;
  v_promo uuid;
begin
  update profiles set last_seen_at = p_now where id = p_user returning created_at into v_joined;
  if not found then
    return;
  end if;
  insert into activity_days (user_id, day)
  values (p_user, (p_now at time zone 'utc')::date)
  on conflict do nothing;
  if (p_now at time zone 'utc')::date >= (v_joined at time zone 'utc')::date + 7 then
    select promo_id into v_promo from memberships where user_id = p_user;
    insert into events (event, user_id, promo_id, created_at)
    values ('return_d7', p_user, v_promo, p_now)
    on conflict do nothing;
  end if;
end
$$;
