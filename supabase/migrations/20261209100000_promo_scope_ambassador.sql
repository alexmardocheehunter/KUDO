-- =====================================================================
-- Flamme — l'ambassadeur peut élargir le périmètre de SA promo
--
-- SPEC § « Limites et décisions de conception » (petites promos) : après 7 jours
-- sous le seuil, on propose d'ouvrir au niveau filière ou établissement. Le contrat
-- (`PromoPublic.scope`) parle de « décision admin/ambassadeur » : jusqu'ici seul l'admin
-- pouvait agir. Cette fonction ouvre la décision à l'ambassadeur, avec des garde-fous :
--  * seulement sur SA promo (fl_can_moderate) ;
--  * pour ÉLARGIR : seulement quand l'élargissement est proposé (`suggestWiden` :
--    promo toujours fermée après `widen_after_days` jours) ;
--  * pour RESSERRER : à tout moment ;
--  * le seuil d'ouverture reste réservé à l'admin (aucun paramètre ici).
-- Rien n'est partagé pour autant : deux promos ne se voient que si LES DEUX ont élargi
-- (symétrie, voir fl_pool_promo_ids).
-- La fin du fichier réapplique le verrouillage des fonctions `fl_*` (voir …099900_hardening).
-- =====================================================================

create or replace function public.fl_promo_set_scope(
  p_actor uuid, p_is_admin boolean, p_promo uuid, p_scope text, p_now timestamptz default now()
)
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  pr public.promos;
  c_scopes constant text[] := array['promo', 'filiere', 'etablissement'];
begin
  if p_scope is null or not (p_scope = any (c_scopes)) then
    perform fl_err('validation', 'Périmètre inconnu.');
  end if;
  select * into pr from promos where id = p_promo;
  if not found then
    perform fl_err('not_found', 'Promo introuvable.');
  end if;
  if not fl_can_moderate(p_actor, p_is_admin, p_promo) then
    perform fl_err('forbidden', 'Tu ne peux pas modifier cette promo.');
  end if;
  if not p_is_admin
     and array_position(c_scopes, p_scope) > array_position(c_scopes, pr.scope)
     and not coalesce((fl_promo_public(p_promo, p_now) ->> 'suggestWiden')::boolean, false) then
    perform fl_err('forbidden', 'L''élargissement n''est possible que si la promo reste sous le seuil depuis plusieurs jours.');
  end if;
  return fl_admin_promo_update(p_promo, jsonb_build_object('scope', p_scope), p_now);
end
$$;

-- Verrouillage : toute fonction `fl_*` n'est appelable que par `service_role`.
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
