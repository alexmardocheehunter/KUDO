-- =====================================================================
-- KUDO — F2 : durcissement des privilèges de fonctions (lot « sécurité »)
--
-- Faille corrigée : une fonction SECURITY DEFINER créée APRÈS les migrations (par `postgres` ou par
-- `supabase_admin`, les deux créateurs réels sur Supabase) naissait exécutable par `anon` et
-- `authenticated` (EXECUTE accordé à PUBLIC par défaut + privilèges par défaut de la plateforme).
--
-- Correctifs :
--  1. `app_private.fl_harden_functions()` : révoque EXECUTE de PUBLIC / anon / authenticated sur TOUTE
--     fonction de `public` et `app_private`, accorde EXECUTE à `service_role`, fige le `search_path` de toute
--     SECURITY DEFINER qui n'en a pas ; seules exceptions : les deux aides RLS (`my_promo_ids`,
--     `promo_mate_ids`, exécutables par `authenticated`, documentées dans docs/DB-CONTRACT.md § 5).
--     >>> CHAQUE migration qui ajoute des fonctions se termine par `select app_private.fl_harden_functions();`
--  2. privilèges PAR DÉFAUT : PUBLIC n'a plus EXECUTE sur les futures fonctions de `postgres` /
--     `supabase_admin` / rôle courant ; `anon` / `authenticated` n'ont plus rien par défaut dans `public`
--     et `app_private` ; `service_role` reçoit EXECUTE par défaut.
--  NB : `ALTER DEFAULT PRIVILEGES IN SCHEMA` ne peut pas retirer le droit de PUBLIC accordé globalement ;
--  la révocation de PUBLIC se fait donc dans la forme globale (sans IN SCHEMA) de chaque rôle créateur.
-- =====================================================================

create or replace function app_private.fl_harden_functions()
returns void
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  r record;
begin
  for r in
    select p.oid::pg_catalog.regprocedure as sig, p.prosecdef, n.nspname, p.proname,
           (p.proconfig is null
            or not exists (select 1 from pg_catalog.unnest(p.proconfig) c where c like 'search\_path=%')) as no_path
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'app_private')
      and p.prokind in ('f', 'p')
  loop
    if r.prosecdef and r.no_path then
      execute format('alter routine %s set search_path = public, pg_temp', r.sig);
    end if;
    execute format('revoke all on routine %s from public, anon, authenticated', r.sig);
    execute format('grant execute on routine %s to service_role', r.sig);
    -- seules exceptions : les aides RLS (lisent auth.uid(), ne renvoient que des lignes de l'appelant)
    if r.nspname = 'app_private' and r.proname in ('my_promo_ids', 'promo_mate_ids') then
      execute format('grant execute on routine %s to authenticated', r.sig);
    end if;
  end loop;
end
$$;

-- Privilèges par défaut des rôles qui créent réellement des objets.
do $$
declare
  v_role text;
begin
  foreach v_role in array array['postgres', 'supabase_admin', current_user::text]
  loop
    continue when not exists (select 1 from pg_roles where rolname = v_role);
    begin
      -- PUBLIC n'a plus EXECUTE sur les futures fonctions de ce rôle (forme globale : seule efficace)
      execute format('alter default privileges for role %I revoke execute on functions from public', v_role);
      -- plus rien par défaut pour les rôles client dans nos schémas
      execute format('alter default privileges for role %I in schema public revoke all on functions from anon, authenticated', v_role);
      execute format('alter default privileges for role %I in schema public revoke all on tables from anon, authenticated', v_role);
      execute format('alter default privileges for role %I in schema public revoke all on sequences from anon, authenticated', v_role);
      execute format('alter default privileges for role %I in schema app_private revoke all on functions from anon, authenticated', v_role);
      -- le serveur (service_role) peut utiliser tout de suite une fonction future
      execute format('alter default privileges for role %I in schema public grant execute on functions to service_role', v_role);
      execute format('alter default privileges for role %I in schema app_private grant execute on functions to service_role', v_role);
    exception when insufficient_privilege then
      -- hébergé : `postgres` n'a pas toujours le droit de modifier les défauts de `supabase_admin`.
      -- Le test de CI (sql-privileges) et le bloc de durcissement relancé à chaque migration couvrent ce cas.
      raise notice 'privilèges par défaut du rôle % non modifiables avec ce compte : à vérifier dans le tableau de bord', v_role;
    end;
  end loop;
end
$$;

select app_private.fl_harden_functions();
