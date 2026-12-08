-- =====================================================================
-- Flamme — logique métier (2/7) : joueurs, inscription, profil, photo
-- =====================================================================

-- Aperçu public d'une promo par code d'invitation. Enregistre `invite_click`
-- (une fois par visiteur et par lien) sauf pour les robots d'aperçu.
create or replace function public.fl_promo_by_invite(
  p_code text, p_visitor text default null, p_is_bot boolean default false, p_now timestamptz default now()
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  inv public.invites;
begin
  select * into inv from invites where code = lower(p_code) and revoked_at is null;
  if not found then
    perform fl_err('not_found', 'Lien d''invitation inconnu.');
  end if;
  if p_visitor is not null and not p_is_bot then
    insert into events (event, visitor_id, promo_id, invite_id, created_at)
    values ('invite_click', p_visitor, inv.promo_id, inv.id, p_now)
    on conflict do nothing;
  end if;
  return fl_promo_public(inv.promo_id, p_now);
end
$$;

-- Promo visible d'un membre (sa promo, ou une promo de son périmètre)
create or replace function public.fl_promo_for_member(p_user uuid, p_promo uuid, p_now timestamptz default now())
returns jsonb
language plpgsql stable security definer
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

-- Inscription : crée profil, appartenance, parrainage, lien personnel,
-- flamme de bienvenue, événement `join`.
create or replace function public.fl_join(
  p_user uuid,
  p_invite_code text,
  p_display_name text,
  p_gender text,
  p_class_nickname text default null,
  p_visitor_id text default null,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  inv public.invites;
  pr public.promos;
  s public.settings;
  v_ref uuid;
  v_via boolean := false;
begin
  if exists (select 1 from profiles where id = p_user) then
    perform fl_err('already_member', 'Tu es déjà inscrit(e).');
  end if;
  select * into inv from invites where code = lower(p_invite_code) and revoked_at is null;
  if not found then
    perform fl_err('not_found', 'Lien d''invitation inconnu.');
  end if;
  if p_visitor_id is not null and exists (select 1 from profiles where visitor_id = p_visitor_id) then
    perform fl_err('conflict', 'Un compte existe déjà sur ce navigateur.');
  end if;
  select * into s from settings;
  select * into pr from promos where id = inv.promo_id;

  if inv.owner_user_id is not null then
    select user_id into v_ref from memberships where user_id = inv.owner_user_id and status = 'active';
    v_via := v_ref is not null;
  end if;

  begin
    insert into profiles (id, display_name, class_nickname, gender, adult_confirmed_at, visitor_id, last_seen_at, created_at)
    values (p_user, p_display_name, nullif(p_class_nickname, ''), p_gender, p_now, p_visitor_id, p_now, p_now);
  exception when unique_violation then
    perform fl_err('conflict', 'Un compte existe déjà sur ce navigateur.');
  end;

  insert into memberships (user_id, promo_id, role, status, invite_id, referrer_id, via_player_link, joined_at)
  values (p_user, pr.id, 'player', 'active', inv.id, v_ref, v_via, p_now);

  insert into events (event, user_id, visitor_id, promo_id, invite_id, created_at)
  values ('join', p_user, p_visitor_id, pr.id, inv.id, p_now);

  if v_via then
    insert into invite_unlocks (referrer_id, joined_user_id, created_at) values (v_ref, p_user, p_now);
  end if;

  perform fl_create_invite(pr.id, p_user);
  perform fl_refresh_pool_open(pr.id, false, p_now);

  if s.welcome_flame_enabled then
    insert into flames (recipient_id, question_id, kind, deliver_at, created_at)
    values (
      p_user, '00000000-0000-4000-8000-000000000001', 'welcome',
      p_now + make_interval(mins => s.welcome_flame_delay_minutes), p_now
    );
  end if;

  return jsonb_build_object('userId', p_user, 'promoId', pr.id);
end
$$;

-- Profil « Me » (le serveur ajoute isAdmin, isAnonymous et l'URL de la photo)
create or replace function public.fl_get_me(
  p_user uuid, p_is_anonymous boolean default true, p_now timestamptz default now()
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  p public.profiles;
  m public.memberships;
begin
  select * into p from profiles where id = p_user;
  if not found then
    perform fl_err('not_found', 'Profil introuvable : rejoins d''abord une promo.');
  end if;
  select * into m from memberships where user_id = p_user;

  perform fl_touch(p_user, p_now);
  if not p_is_anonymous then
    update profiles set secured_at = coalesce(secured_at, p_now) where id = p_user;
    insert into events (event, user_id, promo_id, created_at)
    values ('account_secured', p_user, m.promo_id, p_now)
    on conflict do nothing;
  end if;

  return jsonb_build_object(
    'id', p.id,
    'displayName', p.display_name,
    'gender', p.gender,
    'photoV', case when p.photo_status in ('unchecked', 'approved')
                   then (extract(epoch from p.photo_updated_at) * 1000)::bigint end,
    'classNickname', p.class_nickname,
    'notificationsEnabled', p.notifications_enabled,
    'appInstalled', p.app_installed,
    'hiddenFromPolls', p.hidden_from_polls,
    'role', m.role,
    'membershipStatus', m.status,
    'promo', fl_promo_public(m.promo_id, p_now),
    'flamesUnread', (select count(*) from flames f
                      where f.recipient_id = p_user and f.deliver_at <= p_now and f.seen_at is null),
    'flamesTotal', (select count(*) from flames f
                     where f.recipient_id = p_user and f.deliver_at <= p_now)
  );
end
$$;

-- Modification du profil (validation et filtrage de prénom faits côté serveur Next.js)
create or replace function public.fl_update_me(p_user uuid, p_patch jsonb, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
begin
  update profiles set
    display_name = coalesce(p_patch ->> 'displayName', display_name),
    class_nickname = case when p_patch ? 'classNickname' then nullif(p_patch ->> 'classNickname', '') else class_nickname end,
    hidden_from_polls = coalesce((p_patch ->> 'hiddenFromPolls')::boolean, hidden_from_polls),
    app_installed = coalesce((p_patch ->> 'appInstalled')::boolean, app_installed),
    notifications_enabled = coalesce((p_patch ->> 'notificationsEnabled')::boolean, notifications_enabled)
  where id = p_user;
  if not found then
    perform fl_err('not_found', 'Profil introuvable.');
  end if;
  return fl_get_me(p_user, true, p_now);
end
$$;

create or replace function public.fl_get_invite(p_user uuid, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  m public.memberships;
  inv public.invites;
begin
  m := fl_active_membership(p_user, true);
  select * into inv from invites where owner_user_id = p_user;
  if not found then
    inv := fl_create_invite(m.promo_id, p_user);
  end if;
  return jsonb_build_object(
    'code', inv.code,
    'joinedCount', (select count(*) from memberships x where x.referrer_id = p_user),
    'promo', fl_promo_public(m.promo_id, p_now)
  );
end
$$;

-- ---------------------------------------------------------------------
-- Photos
-- ---------------------------------------------------------------------
-- Remplace la photo ; renvoie l'ancien chemin pour suppression dans le stockage
create or replace function public.fl_set_photo(
  p_user uuid, p_path text, p_status text, p_now timestamptz default now()
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_old text;
begin
  if p_status not in ('unchecked', 'approved') then
    perform fl_err('validation', 'Statut de photo invalide.');
  end if;
  select photo_path into v_old from profiles where id = p_user for update;
  if not found then
    perform fl_err('not_found', 'Profil introuvable.');
  end if;
  update profiles set photo_path = p_path, photo_status = p_status, photo_updated_at = p_now where id = p_user;
  return jsonb_build_object('oldPath', v_old, 'version', (extract(epoch from p_now) * 1000)::bigint);
end
$$;

create or replace function public.fl_clear_photo(p_user uuid, p_now timestamptz default now())
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_old text;
begin
  select photo_path into v_old from profiles where id = p_user for update;
  if not found then
    perform fl_err('not_found', 'Profil introuvable.');
  end if;
  update profiles set photo_path = null, photo_status = 'none', photo_updated_at = p_now where id = p_user;
  return jsonb_build_object('oldPath', v_old);
end
$$;

-- Contrôle d'accès à une photo : soi-même, un membre du même périmètre, ou un admin.
create or replace function public.fl_photo_info(p_viewer uuid, p_target uuid, p_is_admin boolean default false)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  p public.profiles;
  vm public.memberships;
  tm public.memberships;
  v_ok boolean := false;
begin
  select * into p from profiles where id = p_target;
  if not found or p.photo_path is null or p.photo_status in ('none', 'rejected', 'removed') then
    perform fl_err('not_found', 'Photo introuvable.');
  end if;
  if p_viewer = p_target or p_is_admin then
    v_ok := true;
  else
    select * into vm from memberships where user_id = p_viewer and status = 'active';
    select * into tm from memberships where user_id = p_target and status = 'active';
    if vm.user_id is not null and tm.user_id is not null
       and tm.promo_id in (select fl_pool_promo_ids(vm.promo_id)) then
      v_ok := true;
    end if;
  end if;
  if not v_ok then
    perform fl_err('not_found', 'Photo introuvable.');
  end if;
  return jsonb_build_object(
    'path', p.photo_path,
    'status', p.photo_status,
    'version', (extract(epoch from p.photo_updated_at) * 1000)::bigint
  );
end
$$;

-- ---------------------------------------------------------------------
-- Suppression de compte : efface le profil et, par cascade, toutes les
-- données du joueur. (Les votes émis perdent le lien vers lui : la flamme
-- reste à son destinataire.) L'utilisateur auth est supprimé ensuite par
-- l'API d'administration ; supprimer `auth.users` en cascade produit le
-- même résultat.
-- ---------------------------------------------------------------------
create or replace function public.fl_delete_account(p_user uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted int;
begin
  delete from profiles where id = p_user;
  get diagnostics v_deleted = row_count;
  delete from staff where user_id = p_user;
  return jsonb_build_object('deleted', v_deleted > 0);
end
$$;
