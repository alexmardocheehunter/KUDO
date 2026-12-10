-- =====================================================================
-- Kudo — données de DÉVELOPPEMENT LOCAL (jamais en production).
-- Exécuté par `supabase db reset` (voir supabase/config.toml, [db.seed]).
--
-- GARDE : ce script ÉCHOUE hors base locale. Il exige, au choix,
--   * le secret JWT public de la pile locale `supabase start` (`app.settings.jwt_secret`), ou
--   * l'accord explicite  set kudo.allow_demo_seed = 'on';  (autre base de développement jetable),
-- ET refuse toujours une base contenant déjà de vraies données (comptes non anonymes, ou une promo autre que
-- la promo de démonstration). Un projet hébergé n'a jamais le secret local ; aucune variable n'est à
-- définir en production : il suffit de ne pas exécuter ce fichier.
--
--   * promo de démonstration « Université Démo · Droit · L3 · 2026-2027 » : 25 membres, ouverte ;
--   * lien de promo stable : /j/demo2026 ;
--   * 15 questions ACTIVES (3 par thème) pour jouer tout de suite ;
--   * quelques flammes déjà livrées au premier membre (ambassadeur de la promo).
-- Rejouable : ne fait rien si la promo existe déjà.
-- =====================================================================
do $$
declare
  c_local_jwt constant text := 'super-secret-jwt-token-with-at-least-32-characters-long'; -- valeur PUBLIQUE de la pile locale
  v_promo uuid;
  v_first uuid;
  v_ref_code text;
  v_user uuid;
  v_code text;
  v_vote uuid;
  v_q uuid;
  v_names text[] := array[
    'Awa K.', 'Koffi A.', 'Fatou S.', 'Yao B.', 'Mariam T.', 'Serge N.', 'Adjoua D.', 'Ibrahim C.', 'Aya Z.',
    'Moussa L.', 'Nadia G.', 'Cédric M.', 'Esther B.', 'Landry O.', 'Sandra Y.', 'Franck K.', 'Grace A.',
    'Didier T.', 'Rosine N.', 'Romaric S.', 'Carine D.', 'Boris Z.', 'Nathalie K.', 'Hervé B.', 'Linda M.'
  ];
  v_nicks text[] := array['La Boss', null, null, 'Le Pro', null, null, null, 'Prof', null];
  i int;
begin
  -- 1. garde « base locale » (échoue avant toute écriture)
  if coalesce(current_setting('app.settings.jwt_secret', true), '') <> c_local_jwt
     and coalesce(current_setting('kudo.allow_demo_seed', true), '') <> 'on' then
    raise exception 'dev.sql refusé : ce n''est pas une base locale (secret JWT local absent, kudo.allow_demo_seed non activé). Ce seed ne doit jamais tourner en production.'
      using errcode = 'P0001';
  end if;
  -- 2. jamais sur de vraies données : comptes non anonymes ou promo autre que la démonstration
  if exists (select 1 from auth.users u where not coalesce(u.is_anonymous, false))
     or exists (select 1 from public.promos pr where pr.etablissement <> 'Université Démo') then
    raise exception 'dev.sql refusé : la base contient de vraies données (comptes non anonymes ou promo réelle).'
      using errcode = 'P0001';
  end if;

  if exists (select 1 from public.promos where etablissement = 'Université Démo') then
    raise notice 'dev.sql : la promo de démonstration existe déjà, rien à faire.';
    return;
  end if;

  v_promo := (public.fl_admin_promo_create(jsonb_build_object(
    'etablissement', 'Université Démo', 'filiere', 'Droit', 'niveau', 'L3', 'annee', '2026-2027'
  )) ->> 'id')::uuid;
  update public.invites set code = 'demo2026'
  where promo_id = v_promo and owner_user_id is null and revoked_at is null;

  for i in 1..25 loop
    v_user := gen_random_uuid();
    insert into auth.users (id, aud, role, is_anonymous)
    values (v_user, 'authenticated', 'authenticated', true);
    -- les 6 premiers viennent par le lien de la promo ; ensuite, un sur deux par le lien du premier membre
    if i <= 6 or i % 2 = 1 then
      v_code := 'demo2026';
    else
      v_code := v_ref_code;
    end if;
    perform public.fl_join(
      v_user, v_code, v_names[i], null, v_nicks[((i - 1) % 9) + 1], null, now() - interval '10 days'
    );
    if i = 1 then
      v_first := v_user;
      select code into v_ref_code from public.invites where owner_user_id = v_first;
      perform public.fl_admin_set_ambassador(v_promo, v_first);
    end if;
  end loop;

  -- Questions actives pour jouer en local (les 100 candidates restent inactives).
  insert into public.questions (text, theme, audience, active) values
    ('Qui est toujours bien sapé, quelle que soit l''occasion ?', 'style', 'all', true),
    ('Qui a les meilleures baskets de la promo ?', 'style', 'all', true),
    ('Qui pourrait lancer sa propre marque de vêtements ?', 'style', 'all', true),
    ('Qui te fait rire aux larmes sans même essayer ?', 'humour', 'all', true),
    ('Qui a les meilleures blagues de la promo ?', 'humour', 'all', true),
    ('Qui a le rire le plus contagieux ?', 'humour', 'all', true),
    ('Qui est le plus enjaillé de l''amphi ?', 'ambiance', 'all', true),
    ('Qui danse le mieux de la promo ?', 'ambiance', 'all', true),
    ('Qui organise les meilleures sorties de groupe ?', 'ambiance', 'all', true),
    ('Qui va devenir boss en premier ?', 'ambition', 'all', true),
    ('Qui est le plus travailleur de la promo ?', 'ambition', 'all', true),
    ('Qui aura sa propre entreprise dans dix ans ?', 'ambition', 'all', true),
    ('Avec qui tu montes un business ?', 'entraide', 'all', true),
    ('Qui est toujours là quand on a besoin d''un coup de main ?', 'entraide', 'all', true),
    ('Qui explique le mieux une leçon difficile ?', 'entraide', 'all', true)
  on conflict do nothing;
  update public.questions set active = true
  where text in (
    'Qui est toujours bien sapé, quelle que soit l''occasion ?', 'Qui a les meilleures baskets de la promo ?',
    'Qui pourrait lancer sa propre marque de vêtements ?', 'Qui te fait rire aux larmes sans même essayer ?',
    'Qui a les meilleures blagues de la promo ?', 'Qui a le rire le plus contagieux ?',
    'Qui est le plus enjaillé de l''amphi ?', 'Qui danse le mieux de la promo ?',
    'Qui organise les meilleures sorties de groupe ?', 'Qui va devenir boss en premier ?',
    'Qui est le plus travailleur de la promo ?', 'Qui aura sa propre entreprise dans dix ans ?',
    'Avec qui tu montes un business ?', 'Qui est toujours là quand on a besoin d''un coup de main ?',
    'Qui explique le mieux une leçon difficile ?'
  );

  -- Quelques flammes déjà livrées au premier membre (votes de camarades, il y a 1 à 3 jours).
  for i in 2..7 loop
    select id into v_q from public.questions where active and not is_system order by text limit 1 offset (i - 2);
    select id into v_user from public.profiles where display_name = v_names[i];
    insert into public.votes (voter_id, candidate_id, question_id, promo_id, ranked, created_at)
    values (v_user, v_first, v_q, v_promo, true, now() - make_interval(hours => 24 + i * 6))
    returning id into v_vote;
    insert into public.flames (recipient_id, question_id, vote_id, kind, deliver_at, created_at)
    values (v_first, v_q, v_vote, 'vote', now() - make_interval(hours => 18 + i * 6), now() - make_interval(hours => 24 + i * 6));
  end loop;

  raise notice 'dev.sql : promo de démonstration créée (lien /j/demo2026, 25 membres, ambassadeur : Awa K.).';
end
$$;
