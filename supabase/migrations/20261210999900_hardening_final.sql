-- =====================================================================
-- KUDO — verrouillage final (DOIT rester le DERNIER fichier de migration)
--
-- Relance le bloc de durcissement : aucune fonction de `public` / `app_private` n'est exécutable par
-- `anon` / `authenticated` (hors les deux aides RLS documentées dans docs/DB-CONTRACT.md § 5) ;
-- `service_role` peut tout exécuter ; toute SECURITY DEFINER a un `search_path` figé.
-- Test de CI : tests/backend/sql-privileges.test.ts. Toute nouvelle migration doit être nommée AVANT ce fichier
-- (ou ce fichier doit être renommé après elle) et appeler `select app_private.fl_harden_functions();` en dernier.
-- =====================================================================
select app_private.fl_harden_functions();
