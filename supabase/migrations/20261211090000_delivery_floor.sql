-- =====================================================================
-- Kudo — plancher de livraison des Kudos (anonymat du votant).
-- Constat QA (Q-3) : rien n'empêchait de régler min = max = 0 : un Kudo arrivait alors dans la minute du vote
-- et pouvait être relié à la personne vue en ligne à cet instant. Plancher : au moins 1 h de délai et une grille
-- de lots d'au moins 15 min. Additif : les réglages existants sont relevés au plancher, rien n'est supprimé.
-- =====================================================================
update public.settings set flame_delivery_delay_hours_min = 1 where flame_delivery_delay_hours_min < 1;
update public.settings set flame_delivery_delay_hours_max = flame_delivery_delay_hours_min
  where flame_delivery_delay_hours_max < flame_delivery_delay_hours_min;
update public.settings set flame_batch_minutes = 15 where flame_batch_minutes < 15;

alter table public.settings
  add constraint settings_flame_delay_floor check (flame_delivery_delay_hours_min >= 1 and flame_batch_minutes >= 15);

select app_private.fl_harden_functions();
