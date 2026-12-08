-- =====================================================================
-- Flamme — schéma de base (pilote campus)
-- Tables, contraintes d'intégrité et index. La sécurité (RLS, privilèges)
-- est dans 20261208090100_rls.sql ; la logique métier dans les fichiers
-- suivants (fonctions fl_*).
--
-- Principes :
--  * `auth.users` (Supabase Auth, comptes anonymes inclus) est la racine :
--    supprimer un utilisateur auth supprime en cascade toutes ses données.
--  * Un joueur = une ligne `profiles` = une ligne `memberships` (une seule
--    promo par joueur en V1).
--  * Aucune table ne stocke le votant d'une flamme : seule `votes.voter_id`
--    le connaît, et `votes` n'est lisible par aucun rôle client.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Réglages (une seule ligne) — AdminSettings + réglages internes
-- ---------------------------------------------------------------------
create table public.settings (
  id boolean primary key default true check (id),
  open_threshold int not null default 20 check (open_threshold between 2 and 10000),
  questions_per_session int not null default 12 check (questions_per_session between 1 and 50),
  pause_minutes int not null default 60 check (pause_minutes between 0 and 10080),
  min_hint_group_size int not null default 10 check (min_hint_group_size >= 1),
  reports_before_removal int not null default 3 check (reports_before_removal >= 1),
  new_account_vote_delay_hours int not null default 48 check (new_account_vote_delay_hours >= 0),
  hint_requires_notifications boolean not null default false,
  flame_delivery_delay_hours_min numeric(6,2) not null default 2 check (flame_delivery_delay_hours_min >= 0),
  flame_delivery_delay_hours_max numeric(6,2) not null default 6 check (flame_delivery_delay_hours_max >= 0),
  -- réglages additifs (hors contrat de base, optionnels côté API)
  flame_batch_minutes int not null default 60 check (flame_batch_minutes between 1 and 1440),
  min_draws_per_week int not null default 8 check (min_draws_per_week between 0 and 500),
  widen_after_days int not null default 7 check (widen_after_days between 1 and 365),
  welcome_flame_enabled boolean not null default true,
  welcome_flame_delay_minutes int not null default 20 check (welcome_flame_delay_minutes >= 0),
  push_flame_enabled boolean not null default true,
  push_quiet_start_hour int not null default 22 check (push_quiet_start_hour between 0 and 23),
  push_quiet_end_hour int not null default 7 check (push_quiet_end_hour between 0 and 23),
  updated_at timestamptz not null default now(),
  check (flame_delivery_delay_hours_max >= flame_delivery_delay_hours_min)
);
insert into public.settings default values;

-- ---------------------------------------------------------------------
-- Questions (banque validée par Alex ; insérées inactives)
-- ---------------------------------------------------------------------
create table public.questions (
  id uuid primary key default gen_random_uuid(),
  text text not null check (char_length(text) between 5 and 200),
  theme text not null check (theme in ('style', 'humour', 'ambiance', 'ambition', 'entraide')),
  audience text not null default 'all' check (audience in ('all', 'boys', 'girls')),
  active boolean not null default false,
  is_system boolean not null default false,   -- question technique (flamme de bienvenue), jamais tirée
  deleted_at timestamptz,                     -- suppression logique si la question a déjà servi
  created_at timestamptz not null default now()
);
create unique index questions_text_uq on public.questions (lower(text)) where deleted_at is null;
create index questions_active_idx on public.questions (theme) where active and not is_system and deleted_at is null;

-- Question technique de la flamme de bienvenue (compliment de l'équipe).
insert into public.questions (id, text, theme, audience, active, is_system)
values (
  '00000000-0000-4000-8000-000000000001',
  'Bienvenue dans Flamme ! Ta promo gagne à t''avoir.',
  'ambiance', 'all', false, true
);

-- ---------------------------------------------------------------------
-- Promos
-- ---------------------------------------------------------------------
create table public.promos (
  id uuid primary key default gen_random_uuid(),
  etablissement text not null check (char_length(etablissement) between 2 and 120),
  filiere text not null check (char_length(filiere) between 1 and 120),
  niveau text not null check (char_length(niveau) between 1 and 40),
  annee text not null check (char_length(annee) between 1 and 20),
  open_threshold int check (open_threshold is null or open_threshold between 2 and 10000), -- null = réglage global
  scope text not null default 'promo' check (scope in ('promo', 'filiere', 'etablissement')),
  scope_changed_at timestamptz,
  opened_at timestamptz,                      -- ouverture « collante » : reste ouverte une fois atteinte
  created_at timestamptz not null default now()
);
create unique index promos_identity_uq on public.promos (lower(etablissement), lower(filiere), lower(niveau), lower(annee));
create index promos_etab_filiere_idx on public.promos (lower(etablissement), lower(filiere));

-- ---------------------------------------------------------------------
-- Profils (joueurs)
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 30),
  class_nickname text check (class_nickname is null or char_length(class_nickname) between 2 and 30),
  gender text not null check (gender in ('boy', 'girl')),
  adult_confirmed_at timestamptz not null,
  photo_path text,
  photo_status text not null default 'none'
    check (photo_status in ('none', 'unchecked', 'approved', 'rejected', 'removed')),
  photo_updated_at timestamptz,
  hidden_from_polls boolean not null default false,
  notifications_enabled boolean not null default false,
  app_installed boolean not null default false,
  visitor_id text,                            -- cookie navigateur (un seul compte par navigateur)
  secured_at timestamptz,                     -- compte lié à Google
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index profiles_visitor_uq on public.profiles (visitor_id) where visitor_id is not null;

-- ---------------------------------------------------------------------
-- Liens d'invitation
-- owner_user_id null = lien de la promo (donné à l'ambassadeur)
-- ---------------------------------------------------------------------
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9]{4,16}$'),
  promo_id uuid not null references public.promos (id) on delete cascade,
  owner_user_id uuid references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index invites_owner_uq on public.invites (owner_user_id) where owner_user_id is not null;
create unique index invites_promo_generic_uq on public.invites (promo_id)
  where owner_user_id is null and revoked_at is null;

-- ---------------------------------------------------------------------
-- Appartenance à une promo (un joueur = une promo en V1)
-- ---------------------------------------------------------------------
create table public.memberships (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  promo_id uuid not null references public.promos (id) on delete cascade,
  role text not null default 'player' check (role in ('player', 'ambassador')),
  status text not null default 'active' check (status in ('active', 'removed')),
  removed_reason text check (removed_reason in ('auto_reports', 'moderator')),
  removed_at timestamptz,
  invite_id uuid references public.invites (id) on delete set null,
  referrer_id uuid references public.profiles (id) on delete set null,
  via_player_link boolean not null default false, -- instantané : venu par le lien personnel d'un joueur
  joined_at timestamptz not null default now(),
  check ((status = 'removed') = (removed_reason is not null))
);
create index memberships_promo_idx on public.memberships (promo_id, status);
create index memberships_referrer_idx on public.memberships (referrer_id) where referrer_id is not null;
create unique index memberships_one_ambassador_uq on public.memberships (promo_id)
  where role = 'ambassador' and status = 'active';

-- Récompense d'invitation : chaque inscrit via le lien d'un joueur = 1 session débloquée
create table public.invite_unlocks (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles (id) on delete cascade,
  joined_user_id uuid not null unique references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  consumed_at timestamptz
);
create index invite_unlocks_open_idx on public.invite_unlocks (referrer_id) where consumed_at is null;

-- ---------------------------------------------------------------------
-- Relations « je connais / je ne connais pas » et blocages
-- ---------------------------------------------------------------------
create table public.relations (
  user_id uuid not null references public.profiles (id) on delete cascade,
  target_id uuid not null references public.profiles (id) on delete cascade,
  relation text not null check (relation in ('know', 'unknown')),
  updated_at timestamptz not null default now(),
  primary key (user_id, target_id),
  check (user_id <> target_id)
);
create index relations_target_idx on public.relations (target_id);

create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked_idx on public.blocks (blocked_id);

-- ---------------------------------------------------------------------
-- Sessions de sondage (12 questions) et leurs éléments
-- ---------------------------------------------------------------------
create table public.poll_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  promo_id uuid not null references public.promos (id) on delete cascade,
  total int not null check (total >= 1),
  unlocked_by_invite boolean not null default false,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index poll_sessions_user_idx on public.poll_sessions (user_id, started_at desc);
create unique index poll_sessions_one_open_uq on public.poll_sessions (user_id) where finished_at is null;

create table public.session_items (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.poll_sessions (id) on delete cascade,
  position int not null check (position >= 1),
  question_id uuid not null references public.questions (id) on delete restrict,
  candidate_ids uuid[],                       -- tirés à la première présentation ; remplacés par « Mélanger »
  shuffled boolean not null default false,
  outcome text check (outcome in ('vote', 'skip')),
  answered_at timestamptz,
  unique (session_id, position)
);
create index session_items_question_idx on public.session_items (question_id);

-- ---------------------------------------------------------------------
-- Votes et flammes
-- votes.voter_id est la SEULE trace du votant. Il passe à NULL si le votant
-- supprime son compte (la flamme reste au destinataire, sans lien vers lui).
-- ---------------------------------------------------------------------
create table public.votes (
  id uuid primary key default gen_random_uuid(),
  voter_id uuid references public.profiles (id) on delete set null,
  candidate_id uuid not null references public.profiles (id) on delete cascade,
  question_id uuid not null references public.questions (id) on delete restrict,
  promo_id uuid not null references public.promos (id) on delete cascade, -- promo du votant
  session_id uuid references public.poll_sessions (id) on delete set null,
  ranked boolean not null,                    -- compte pour le classement (compte du votant > 48 h au moment du vote)
  created_at timestamptz not null default now(),
  check (voter_id is null or voter_id <> candidate_id)
);
create unique index votes_session_question_uq on public.votes (session_id, question_id) where session_id is not null;
create index votes_rank_idx on public.votes (promo_id, question_id, created_at) where ranked;
create index votes_candidate_idx on public.votes (candidate_id);
create index votes_voter_idx on public.votes (voter_id);

create table public.flames (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  question_id uuid not null references public.questions (id) on delete restrict,
  vote_id uuid unique references public.votes (id) on delete cascade, -- null = flamme de bienvenue de l'équipe
  kind text not null default 'vote' check (kind in ('vote', 'welcome')),
  deliver_at timestamptz not null,            -- visible quand deliver_at <= now() (calculé à la lecture)
  seen_at timestamptz,
  shared_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind = 'vote') = (vote_id is not null))
);
create index flames_recipient_idx on public.flames (recipient_id, deliver_at desc);
create index flames_notify_idx on public.flames (deliver_at) where notified_at is null;

-- Compteur d'expositions hebdomadaires (équité des tirages)
create table public.draw_counts (
  week_start date not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  shown int not null default 0,
  primary key (week_start, user_id)
);
create index draw_counts_user_idx on public.draw_counts (user_id);

-- ---------------------------------------------------------------------
-- Signalements
-- ---------------------------------------------------------------------
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  target_user_id uuid not null references public.profiles (id) on delete cascade,
  promo_id uuid not null references public.promos (id) on delete cascade,
  kind text not null check (kind in ('fake_profile', 'not_in_promo', 'claim_name', 'inappropriate_photo')),
  status text not null default 'open' check (status in ('open', 'dismissed', 'actioned')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null,
  check (reporter_id <> target_user_id),
  unique (reporter_id, target_user_id, kind)
);
create index reports_target_idx on public.reports (target_user_id, status);
create index reports_promo_idx on public.reports (promo_id, status);

-- ---------------------------------------------------------------------
-- Entonnoir et activité
-- ---------------------------------------------------------------------
create table public.events (
  id bigint generated always as identity primary key,
  event text not null check (event in (
    'invite_click', 'join', 'first_vote', 'install_prompt_shown', 'install_accepted',
    'notif_prompt_shown', 'notif_accepted', 'share_clicked', 'share_completed',
    'account_secured', 'return_d7')),
  user_id uuid references public.profiles (id) on delete cascade,
  visitor_id text,
  promo_id uuid references public.promos (id) on delete set null,
  invite_id uuid references public.invites (id) on delete set null,
  created_at timestamptz not null default now(),
  check (user_id is not null or visitor_id is not null)
);
-- étapes uniques par joueur (hors partages, répétables)
create unique index events_once_user_uq on public.events (user_id, event)
  where user_id is not null and event not in ('share_clicked', 'share_completed');
create unique index events_click_once_uq on public.events (visitor_id, invite_id)
  where event = 'invite_click' and invite_id is not null;
create index events_event_time_idx on public.events (event, created_at);
create index events_visitor_idx on public.events (visitor_id) where visitor_id is not null;

create table public.activity_days (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  primary key (user_id, day)
);

-- ---------------------------------------------------------------------
-- Notifications push
-- ---------------------------------------------------------------------
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) <= 2048),
  p256dh text not null,
  auth text not null,
  user_agent text,
  failure_count int not null default 0,
  created_at timestamptz not null default now(),
  last_success_at timestamptz
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

create table public.push_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('flame_delivered', 'welcome', 'session_ready', 'promo_new_members', 'weekly_leaderboard')),
  tag text not null,
  sent_at timestamptz not null default now(),
  unique (user_id, tag)
);
create index push_log_user_day_idx on public.push_log (user_id, sent_at desc);

-- ---------------------------------------------------------------------
-- Divers : débit, mots interdits, équipe
-- ---------------------------------------------------------------------
create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (key, window_start)
);
create index rate_limits_window_idx on public.rate_limits (window_start);

create table public.forbidden_names (
  id uuid primary key default gen_random_uuid(),
  word text not null unique check (word = lower(word) and word ~ '^[a-z0-9]{2,40}$'), -- forme normalisée
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

create table public.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  role text not null default 'admin' check (role in ('admin')),
  created_at timestamptz not null default now()
);
