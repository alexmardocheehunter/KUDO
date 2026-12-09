-- =====================================================================
-- KUDO — F1 : signalements -> quarantaine (jamais de retrait automatique), journal d'administration
--
-- * 3 signaleurs DISTINCTS ÉLIGIBLES (compte `auth.users.created_at` >= 48 h au moment du signalement,
--   calculé côté base, jamais depuis le client) sur `fake_profile` / `not_in_promo` => `quarantined` pour 24 h.
-- * Un signalement d'un compte < 48 h est enregistré (`eligible = false`) mais ne compte pas ; réponse identique.
-- * 1 signalement par (signaleur, cible), tous motifs confondus ; 3 nouveaux signalements maximum par
--   signaleur sur 24 h glissantes (au-delà : `rate_limited`).
-- * Quarantaine : exclue des tirages et des interactions de jeu ; lecture des Kudos conservée ; expiration
--   paresseuse (fl_quarantine_expire) + fl_housekeeping ; le dossier reste ouvert pour l'admin.
-- * Seul l'admin voit et traite les signalements ; chaque décision et chaque changement d'état est journalisé.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Journal d'administration
-- ---------------------------------------------------------------------
create or replace function public.fl_audit(
  p_actor uuid, p_action text, p_target uuid default null, p_promo uuid default null,
  p_report uuid default null, p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_email text;
begin
  if p_actor is not null then
    select coalesce(
             (select s.email from staff s where s.user_id = p_actor),
             (select u.email from auth.users u where u.id = p_actor))
      into v_email;
  end if;
  insert into admin_audit_log (actor_id, actor_email, action, target_user_id, promo_id, report_id, details)
  values (p_actor, v_email, p_action, p_target, p_promo, p_report, coalesce(p_details, '{}'::jsonb));
end
$$;

create or replace function public.fl_admin_audit_list(p_limit int default 50, p_before bigint default null)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'id', x.id, 'actorId', x.actor_id, 'actorEmail', x.actor_email, 'action', x.action,
             'targetUserId', x.target_user_id, 'promoId', x.promo_id, 'reportId', x.report_id,
             'details', x.details, 'createdAt', x.created_at)
           order by x.id desc), '[]'::jsonb)
  from (
    select * from admin_audit_log
    where p_before is null or id < p_before
    order by id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  ) x
$$;

-- ---------------------------------------------------------------------
-- Quarantaine : expiration (paresseuse + entretien)
-- ---------------------------------------------------------------------
create or replace function public.fl_quarantine_expire(p_user uuid default null, p_now timestamptz default now())
returns int
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  r record;
  v_n int := 0;
begin
  for r in
    select user_id, promo_id, quarantined_until
    from memberships
    where status = 'quarantined' and quarantined_until <= p_now and (p_user is null or user_id = p_user)
    order by user_id
    for update
  loop
    update memberships set status = 'active', quarantined_until = null where user_id = r.user_id;
    perform fl_audit(null, 'quarantine_expired', r.user_id, r.promo_id, null,
                     jsonb_build_object('quarantinedUntil', r.quarantined_until, 'at', p_now));
    v_n := v_n + 1;
  end loop;
  return v_n;
end
$$;

-- Membre actif. Un membre en quarantaine ou retiré est refusé (`forbidden`) sauf pour les lectures
-- (`p_allow_removed = true` : promo, lien personnel, cartes), où il reste autorisé.
-- Passe en volatile : lève paresseusement une quarantaine échue.
create or replace function public.fl_active_membership(p_user uuid, p_allow_removed boolean default false)
returns public.memberships
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  m public.memberships;
begin
  perform fl_quarantine_expire(p_user, now());
  select * into m from memberships where user_id = p_user;
  if not found then
    perform fl_err('not_found', 'Profil introuvable : rejoins d''abord une promo.');
  end if;
  if m.status = 'removed' and not p_allow_removed then
    perform fl_err('forbidden', 'Ton profil est en attente de validation par l''équipe.');
  end if;
  if m.status = 'quarantined' and not p_allow_removed then
    perform fl_err('forbidden', 'Ton profil est en quarantaine jusqu''à ' || to_char(m.quarantined_until at time zone 'utc', 'YYYY-MM-DD HH24:MI') || ' UTC.');
  end if;
  return m;
end
$$;

-- lit puis (si besoin) lève la quarantaine : ne peut plus être « stable »
create or replace function public.fl_promo_for_member(p_user uuid, p_promo uuid, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  m public.memberships;
begin
  m := fl_active_membership(p_user, true);
  if p_promo is distinct from m.promo_id and p_promo not in (select fl_pool_promo_ids(m.promo_id)) then
    perform fl_err('forbidden', 'Cette promo n''est pas la tienne.');
  end if;
  return fl_promo_public(p_promo, p_now);
end
$$;

-- ---------------------------------------------------------------------
-- Signalement
-- ---------------------------------------------------------------------
create or replace function public.fl_report(p_user uuid, p_kind text, p_target uuid, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  c_min_age constant interval := interval '48 hours';
  c_quarantine constant interval := interval '24 hours';
  c_daily_cap constant int := 3;
  m public.memberships;
  tm public.memberships;
  s public.settings;
  v_created timestamptz;
  v_eligible boolean;
  v_recent int;
  v_n int := 0;
  v_status text;
  v_new boolean := false;
  v_rows int;
begin
  perform fl_quarantine_expire(p_user, p_now);
  perform fl_quarantine_expire(p_target, p_now);
  m := fl_active_membership(p_user);
  if p_kind not in ('fake_profile', 'not_in_promo', 'claim_name', 'inappropriate_photo') then
    perform fl_err('validation', 'Motif de signalement inconnu.');
  end if;
  if p_target = p_user then
    perform fl_err('validation', 'Tu ne peux pas te signaler toi-même.');
  end if;
  select * into tm from memberships where user_id = p_target;
  if not found or tm.promo_id not in (select fl_pool_promo_ids(m.promo_id)) then
    perform fl_err('not_found', 'Personne introuvable dans ta promo.');
  end if;
  select * into s from settings;

  -- sérialise les signalements d'un même joueur (plafond sûr même en cas de requêtes concurrentes)
  perform 1 from profiles where id = p_user for update;

  -- 1 signalement par (signaleur, cible) : un second est ignoré (idempotent, sans erreur)
  if not exists (select 1 from reports where reporter_id = p_user and target_user_id = p_target) then
    select count(*) into v_recent
    from reports where reporter_id = p_user and created_at > p_now - interval '24 hours';
    if v_recent >= c_daily_cap then
      perform fl_err('rate_limited', 'Tu as atteint la limite de signalements pour aujourd''hui.');
    end if;
    -- ancienneté du compte : source de vérité = auth.users (jamais une valeur fournie par le client)
    select created_at into v_created from auth.users where id = p_user;
    v_eligible := v_created is not null and p_now - v_created >= c_min_age;
    insert into reports (reporter_id, target_user_id, promo_id, kind, eligible, created_at)
    values (p_user, p_target, tm.promo_id, p_kind, v_eligible, p_now)
    on conflict do nothing;
    get diagnostics v_rows = row_count;
    v_new := v_rows > 0;
  end if;

  if p_kind in ('not_in_promo', 'fake_profile') then
    select count(distinct r.reporter_id) into v_n
    from reports r
    where r.target_user_id = p_target and r.status = 'open' and r.eligible
      and r.kind in ('not_in_promo', 'fake_profile');
    select * into tm from memberships where user_id = p_target;
    -- le seuil n'est évalué que par un NOUVEAU signalement : rejouer un signalement déjà fait ne relance
    -- jamais une quarantaine échue (sinon un seul des signaleurs pourrait la renouveler indéfiniment)
    if v_new and v_n >= s.reports_before_removal and tm.status = 'active' and tm.role <> 'ambassador' then
      update memberships
      set status = 'quarantined', quarantined_until = p_now + c_quarantine
      where user_id = p_target;
      perform fl_audit(null, 'quarantine_started', p_target, tm.promo_id, null,
                       jsonb_build_object('reportCount', v_n, 'until', p_now + c_quarantine, 'at', p_now));
    end if;
  elsif p_kind = 'inappropriate_photo' then
    select count(distinct r.reporter_id) into v_n
    from reports r
    where r.target_user_id = p_target and r.status = 'open' and r.eligible and r.kind = 'inappropriate_photo';
    if v_n >= s.reports_before_removal then
      update profiles set photo_status = 'removed'
      where id = p_target and photo_status in ('unchecked', 'approved');
    end if;
  else
    select count(distinct r.reporter_id) into v_n
    from reports r
    where r.target_user_id = p_target and r.status = 'open' and r.eligible and r.kind = p_kind;
  end if;

  select status into v_status from memberships where user_id = p_target;
  return jsonb_build_object('quarantined', v_status = 'quarantined', 'reportCount', v_n, 'autoRemoved', false);
end
$$;

-- ---------------------------------------------------------------------
-- File de signalements : ADMIN SEULEMENT
-- ---------------------------------------------------------------------
create or replace function public.fl_admin_reports(
  p_actor uuid, p_is_admin boolean, p_status text default 'open', p_now timestamptz default now()
)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_res jsonb;
begin
  if not coalesce(p_is_admin, false) then
    perform fl_err('forbidden', 'Les signalements sont réservés à l''administration.');
  end if;
  if p_status not in ('open', 'dismissed', 'actioned') then
    perform fl_err('validation', 'Statut inconnu.');
  end if;
  with grp as (
    select r.target_user_id, r.promo_id, r.status,
           (array_agg(r.id order by r.created_at desc))[1] as id,
           count(distinct r.reporter_id)::int as cnt,
           count(distinct r.reporter_id) filter (where r.eligible)::int as eligible_cnt,
           min(r.created_at) as first_at,
           case
             when bool_or(r.kind = 'fake_profile') then 'fake_profile'
             when bool_or(r.kind = 'claim_name') then 'claim_name'
             when bool_or(r.kind = 'inappropriate_photo') then 'inappropriate_photo'
             else 'not_in_promo'
           end as kind
    from reports r
    where r.status = p_status
    group by r.target_user_id, r.promo_id, r.status
  )
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'id', g.id,
             'kind', g.kind,
             'status', g.status,
             'promoId', g.promo_id,
             'targetUserId', g.target_user_id,
             'targetDisplayName', p.display_name,
             'photoV', case when p.photo_status in ('unchecked', 'approved')
                            then (extract(epoch from p.photo_updated_at) * 1000)::bigint end,
             'reportCount', g.cnt,
             'eligibleReporters', g.eligible_cnt,
             'memberStatus', m.status,
             'quarantinedUntil', m.quarantined_until,
             'createdAt', g.first_at)
           order by (g.kind in ('fake_profile', 'claim_name')) desc, g.cnt desc, g.first_at),
         '[]'::jsonb)
    into v_res
  from grp g
  left join profiles p on p.id = g.target_user_id
  left join memberships m on m.user_id = g.target_user_id;
  return v_res;
end
$$;

-- Décision sur un signalement : ADMIN SEUL ; s'applique à tous les signalements ouverts de la cible.
--   dismiss        : classer sans suite (lève une quarantaine en cours)
--   remove_member  : sanction, retrait de la promo
--   restore_member : lever la quarantaine / rétablir
--   remove_photo   : masquer sa photo
create or replace function public.fl_admin_resolve_report(
  p_actor uuid, p_is_admin boolean, p_report uuid, p_action text, p_now timestamptz default now()
)
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  r public.reports;
  tm public.memberships;
begin
  if not coalesce(p_is_admin, false) then
    perform fl_err('forbidden', 'Les signalements sont réservés à l''administration.');
  end if;
  if p_action not in ('dismiss', 'remove_member', 'restore_member', 'remove_photo') then
    perform fl_err('validation', 'Action inconnue.');
  end if;
  select * into r from reports where id = p_report;
  if not found then
    perform fl_err('not_found', 'Signalement introuvable.');
  end if;
  select * into tm from memberships where user_id = r.target_user_id;

  if p_action = 'dismiss' then
    update reports set status = 'dismissed', resolved_at = p_now, resolved_by = p_actor
    where target_user_id = r.target_user_id and promo_id = r.promo_id and status = 'open';
    if tm.user_id is not null
       and (tm.status = 'quarantined' or (tm.status = 'removed' and tm.removed_reason = 'auto_reports')) then
      update memberships
      set status = 'active', removed_reason = null, removed_at = null, quarantined_until = null
      where user_id = tm.user_id;
    end if;
    update profiles set photo_status = 'unchecked'
    where id = r.target_user_id and photo_status = 'removed' and photo_path is not null
      and not exists (
        select 1 from reports x
        where x.target_user_id = r.target_user_id and x.kind = 'inappropriate_photo' and x.status = 'actioned');

  elsif p_action = 'remove_member' then
    if tm.user_id is null then
      perform fl_err('not_found', 'Membre introuvable.');
    end if;
    update memberships
    set status = 'removed', removed_reason = 'moderator', removed_at = p_now, role = 'player', quarantined_until = null
    where user_id = tm.user_id;
    update reports set status = 'actioned', resolved_at = p_now, resolved_by = p_actor
    where target_user_id = r.target_user_id and promo_id = r.promo_id and status = 'open';

  elsif p_action = 'restore_member' then
    if tm.user_id is null then
      perform fl_err('not_found', 'Membre introuvable.');
    end if;
    update memberships
    set status = 'active', removed_reason = null, removed_at = null, quarantined_until = null
    where user_id = tm.user_id;
    update reports set status = 'dismissed', resolved_at = p_now, resolved_by = p_actor
    where target_user_id = r.target_user_id and promo_id = r.promo_id and status = 'open';

  else -- remove_photo
    update profiles set photo_status = 'removed'
    where id = r.target_user_id and photo_status in ('unchecked', 'approved');
    update reports set status = 'actioned', resolved_at = p_now, resolved_by = p_actor
    where target_user_id = r.target_user_id and promo_id = r.promo_id and status = 'open';
  end if;

  perform fl_audit(p_actor, 'report_' || p_action, r.target_user_id, r.promo_id, p_report,
                   jsonb_build_object('previousStatus', tm.status, 'at', p_now));
end
$$;

select app_private.fl_harden_functions();
