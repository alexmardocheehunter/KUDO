-- =====================================================================
-- KUDO — F3 + genre facultatif + attribution : inscription, session, tirage, Kudos
--
--  * genre facultatif : `fl_join(p_gender default null)`, plus d'indice par genre, `audience` des questions ignorée
--    (toute question est traitée comme « tous ») ;
--  * crédits d'invitation SUPPRIMÉS : `fl_join` n'écrit plus d'`invite_unlocks`, `fl_session_state` ne les consomme
--    plus : la pause de 60 min ne se contourne par aucun lien ni endpoint (table conservée : historique) ;
--  * règle des 48 h et classement retirés : tout vote compte dès l'inscription, `fl_leaderboard` supprimée
--    (aucune dépendance SQL ni dans src/) ;
--  * Kudos sans indice : `fl_get_flames` ne renvoie plus `hint` / `hintLocked` et ne lit plus la table `votes` ;
--    `fl_hint_text` supprimée ;
--  * liens : jeton personnel aléatoire de 14 caractères (les codes de 7 caractères existants restent valides) ;
--  * attribution : `signup_attributed` dans `fl_join`, `session_completed` à la fin de la 1re session,
--    `referral_qualified` (inscription attribuée + 1re session terminée, règles anti-fraude).
-- =====================================================================

drop function if exists public.fl_leaderboard(uuid, timestamptz);
drop function if exists public.fl_hint_text(uuid, uuid, int);

-- Jeton personnel : 14 caractères d'un alphabet de 31 symboles (~69 bits), source forte, sans biais (rejet >= 248).
create or replace function public.fl_new_token(p_len int default 14)
returns text
language plpgsql volatile
set search_path = public, pg_temp
as $$
declare
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  b bytea;
  r text := '';
  i int;
begin
  while length(r) < p_len loop
    b := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    for i in 0..15 loop
      continue when i in (6, 8);                  -- octets de version / variante : pas aléatoires
      continue when get_byte(b, i) >= 248;        -- 248 = 8 x 31 : pas de biais de modulo
      r := r || substr(alphabet, 1 + (get_byte(b, i) % 31), 1);
      exit when length(r) >= p_len;
    end loop;
  end loop;
  return r;
end
$$;

-- Lien personnel (p_owner non nul) = jeton de 14 caractères ; lien de communauté (p_owner nul) = code de 7 caractères.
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
      values (case when p_owner is null then fl_new_code() else fl_new_token() end, p_promo, p_owner)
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

-- `p_audience` est conservé pour la compatibilité des appels mais IGNORÉ (genre supprimé du parcours).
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
    and not exists (
      select 1 from relations r
      where r.user_id = p_voter and r.target_id = p.id and r.relation = 'unknown')
    and not exists (
      select 1 from blocks b
      where (b.blocker_id = p_voter and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = p_voter))
$$;
create or replace function public.fl_pick_questions(p_voter uuid, p_n int, p_now timestamptz default now())
returns uuid[]
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_all int;
  v_res uuid[];
begin
  select count(*) into v_all from fl_eligible(p_voter, 'all');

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
      and v_all >= 4   -- l'audience (garçons / filles) est ignorée : toute question vaut « tous »
  ),
  pick as (
    select id, rn from cand order by rn, random() limit p_n
  )
  select array_agg(id order by rn, random()) into v_res from pick;

  return coalesce(v_res, '{}');
end
$$;

-- Parrainage activé : inscription attribuée ET 1re session terminée, visiteur distinct du parrain, pas
-- d'auto-parrainage, un visiteur / appareil ne qualifie qu'une fois (index unique), filleul et parrain actifs.
-- Une inscription sans identifiant visiteur ne peut pas être contrôlée : elle ne qualifie pas.
create or replace function public.fl_try_qualify_referral(p_user uuid, p_now timestamptz default now())
returns boolean
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  m public.memberships;
  p public.profiles;
  ev public.events;
  rp public.profiles;
  rm public.memberships;
  v_rows int;
begin
  select * into m from memberships where user_id = p_user;
  select * into p from profiles where id = p_user;
  if m.user_id is null or m.status <> 'active' or p.visitor_id is null then
    return false;
  end if;
  select * into ev from events where user_id = p_user and event = 'signup_attributed';
  if not found then
    return false;
  end if;
  if ev.link_kind = 'personal' then
    if ev.referrer_id is null or ev.referrer_id = p_user then
      return false;
    end if;
    select * into rp from profiles where id = ev.referrer_id;
    select * into rm from memberships where user_id = ev.referrer_id;
    if rp.id is null or rm.user_id is null or rm.status <> 'active' then
      return false;
    end if;
    if rp.visitor_id is not null and rp.visitor_id = p.visitor_id then
      return false;   -- même appareil / navigateur que le parrain
    end if;
  end if;
  insert into events (event, user_id, visitor_id, promo_id, invite_id, link_kind, referrer_id, created_at)
  values ('referral_qualified', p_user, p.visitor_id, m.promo_id, ev.invite_id, ev.link_kind, ev.referrer_id, p_now)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end
$$;

create or replace function public.fl_on_session_finished(p_user uuid, p_now timestamptz default now())
returns void
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  v_promo uuid;
  v_rows int;
begin
  select promo_id into v_promo from memberships where user_id = p_user;
  insert into events (event, user_id, promo_id, created_at)
  values ('session_completed', p_user, v_promo, p_now)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows > 0 then
    perform fl_try_qualify_referral(p_user, p_now);
  end if;
end
$$;


drop function if exists public.fl_join(uuid, text, text, text, text, text, timestamptz);
create or replace function public.fl_join(
  p_user uuid,
  p_invite_code text,
  p_display_name text,
  p_gender text default null,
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
  v_kind text;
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
    select user_id into v_ref from memberships where user_id = inv.owner_user_id and status in ('active', 'quarantined');
    v_via := v_ref is not null;
  end if;
  v_kind := case when inv.owner_user_id is not null then 'personal' else 'community' end;

  begin
    insert into profiles (id, display_name, class_nickname, gender, adult_confirmed_at, visitor_id, last_seen_at, created_at)
    values (p_user, p_display_name, nullif(p_class_nickname, ''), nullif(p_gender, ''), p_now, p_visitor_id, p_now, p_now);
  exception when unique_violation then
    perform fl_err('conflict', 'Un compte existe déjà sur ce navigateur.');
  end;

  insert into memberships (user_id, promo_id, role, status, invite_id, referrer_id, via_player_link, joined_at)
  values (p_user, pr.id, 'player', 'active', inv.id, v_ref, v_via, p_now);

  insert into events (event, user_id, visitor_id, promo_id, invite_id, link_kind, referrer_id, created_at)
  values ('join', p_user, p_visitor_id, pr.id, inv.id, v_kind, v_ref, p_now);
  -- inscription attribuée (serveur) : lien de communauté ou lien personnel ; AUCUN crédit d'invitation (F3)
  insert into events (event, user_id, visitor_id, promo_id, invite_id, link_kind, referrer_id, created_at)
  values ('signup_attributed', p_user, p_visitor_id, pr.id, inv.id, v_kind, v_ref, p_now);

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
  perform fl_quarantine_expire(p_user, p_now);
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
    'photoV', case when p.photo_status in ('unchecked', 'approved')
                   then (extract(epoch from p.photo_updated_at) * 1000)::bigint end,
    'classNickname', p.class_nickname,
    'notificationsEnabled', p.notifications_enabled,
    'appInstalled', p.app_installed,
    'hiddenFromPolls', p.hidden_from_polls,
    'role', m.role,
    'membershipStatus', m.status,
    'quarantinedUntil', m.quarantined_until,
    'promo', fl_promo_public(m.promo_id, p_now),
    'flamesUnread', (select count(*) from flames f
                      where f.recipient_id = p_user and f.deliver_at <= p_now and f.seen_at is null),
    'flamesTotal', (select count(*) from flames f
                     where f.recipient_id = p_user and f.deliver_at <= p_now)
  );
end
$$;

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
  v_qs uuid[];
  v_id uuid;
  v_created boolean := false;
  v_state jsonb;
begin
  perform fl_quarantine_expire(p_user, p_now);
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
    perform fl_on_session_finished(p_user, p_now);
  end if;

  select * into lst
  from poll_sessions
  where user_id = p_user and finished_at is not null
  order by finished_at desc
  limit 1;
  if found and lst.finished_at + make_interval(mins => s.pause_minutes) > p_now then
    -- la pause est incontournable : aucun lien, aucune invitation, aucun endpoint ne la lève (F3)
    return fl_pause_state(p_user, lst.finished_at, p_now);
  end if;

  v_qs := fl_pick_questions(p_user, s.questions_per_session, p_now);
  if cardinality(v_qs) = 0 then
    return jsonb_build_object('status', 'no_candidates', 'promo', fl_promo_public(m.promo_id, p_now));
  end if;

  begin
    insert into poll_sessions (user_id, promo_id, total, unlocked_by_invite, started_at)
    values (p_user, m.promo_id, cardinality(v_qs), false, p_now)
    returning id into v_id;
    v_created := true;
  exception when unique_violation then
    -- une requête concurrente vient de démarrer la session
    select id into v_id from poll_sessions where user_id = p_user and finished_at is null;
  end;

  if v_created then
    insert into session_items (session_id, position, question_id)
    select v_id, t.ord, t.q from unnest(v_qs) with ordinality as t(q, ord);
  end if;

  v_state := fl_session_current(p_user, v_id, p_now);
  if v_state is null then
    -- aucune question jouable (plus assez de candidats) : on annule la session
    if v_created then
      delete from poll_sessions where id = v_id;
    end if;
    return jsonb_build_object('status', 'no_candidates', 'promo', fl_promo_public(m.promo_id, p_now));
  end if;
  return v_state;
end
$$;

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
  v_vote uuid;
  v_new uuid[];
  v_soft uuid[];
  v_state jsonb;
begin
  perform fl_quarantine_expire(p_user, p_now);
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
    -- tout vote compte dès l'inscription (règle des 48 h et classement retirés)
    insert into votes (voter_id, candidate_id, question_id, promo_id, session_id, ranked, created_at)
    values (p_user, p_candidate, p_question, m.promo_id, ps.id, true, p_now)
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
    perform fl_on_session_finished(p_user, p_now);
    return fl_pause_state(p_user, p_now, p_now);
  end if;
  return v_state;
end
$$;

-- Kudos livrés (deliver_at <= now, calculé à la lecture). `receivedAt` = date de livraison, JAMAIS l'heure du vote.
-- Aucun indice, aucun lien vers un vote : la table `votes` n'est pas lue. Lisible aussi en quarantaine.
create or replace function public.fl_get_flames(p_user uuid, p_now timestamptz default now())
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_items jsonb;
begin
  if not exists (select 1 from profiles where id = p_user) then
    perform fl_err('not_found', 'Profil introuvable.');
  end if;

  select coalesce(jsonb_agg(x.item order by x.deliver_at desc, x.id), '[]'::jsonb) into v_items
  from (
    select f.id, f.deliver_at,
      jsonb_build_object(
        'id', f.id,
        'kind', f.kind,
        'question', jsonb_build_object('id', q.id, 'text', q.text, 'theme', q.theme),
        'receivedAt', f.deliver_at,
        'shared', f.shared_at is not null,
        'seen', f.seen_at is not null
      ) as item
    from flames f
    join questions q on q.id = f.question_id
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

select app_private.fl_harden_functions();
