-- =====================================================================
-- Flamme — verrouillage final des fonctions
--
-- Toute fonction `fl_*` est un point d'entrée privilégié (SECURITY DEFINER) :
-- elle n'est appelable que par `service_role` (le serveur Next.js). `anon`
-- et `authenticated` n'ont aucun droit d'exécution, y compris via PUBLIC.
-- >>> À RÉEXÉCUTER (ou recopier) à la fin de toute future migration qui
-- >>> ajoute des fonctions `fl_*`.
-- =====================================================================
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'fl\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end
$$;
