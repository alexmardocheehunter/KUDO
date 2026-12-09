-- =====================================================================
-- Kudo — planification du dispatcher de notifications (pg_cron + pg_net)
--
-- À exécuter UNE FOIS, à la main, dans l'éditeur SQL du projet Supabase, APRÈS le déploiement
-- du site. Ce n'est volontairement pas une migration : elle contient l'adresse du site et le secret.
--
--   * Toutes les 15 minutes, la base appelle  GET /api/cron/dispatch  avec « Authorization: Bearer <CRON_SECRET> ».
--   * Le dispatcher envoie les notifications autorisées (2 par jour au maximum par joueur, toutes catégories,
--     jamais entre 22 h et 7 h, fuseau Africa/Abidjan) et fait l'entretien (dont la fin des quarantaines de 24 h).
--     La visibilité des Kudos N'EN DÉPEND PAS.
--   * vercel.json prévoit en plus un appel quotidien (filet de sécurité) : le plan gratuit Vercel Hobby
--     n'autorise pas de cron plus fréquent qu'un passage par jour, d'où ce job pg_cron toutes les 15 minutes.
--
-- Prérequis : extensions pg_cron et pg_net activées (Dashboard > Database > Extensions).
-- Remplacez les DEUX valeurs entre chevrons (jamais de secret dans ce dépôt).
-- =====================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Adresse du site et secret : rangés dans le coffre Supabase (Vault), pas en clair dans le job.
select vault.create_secret('<https://votre-domaine.example>', 'flamme_site_url')
where not exists (select 1 from vault.secrets where name = 'flamme_site_url');
select vault.create_secret('<la même valeur que CRON_SECRET>', 'flamme_cron_secret')
where not exists (select 1 from vault.secrets where name = 'flamme_cron_secret');

-- Remplace une planification existante.
select cron.unschedule(jobid) from cron.job where jobname = 'flamme-dispatch';

select cron.schedule(
  'flamme-dispatch',
  '*/15 * * * *',
  $job$
    select net.http_get(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'flamme_site_url') || '/api/cron/dispatch',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'flamme_cron_secret')
      ),
      timeout_milliseconds := 55000
    ) as request_id;
  $job$
);

-- Vérifications :
--   select * from cron.job where jobname = 'flamme-dispatch';
--   select * from cron.job_run_details order by start_time desc limit 5;
--   select id, status_code, error_msg, created from net._http_response order by created desc limit 5;
-- Arrêt : select cron.unschedule('flamme-dispatch');
