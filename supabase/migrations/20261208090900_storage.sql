-- =====================================================================
-- Flamme — stockage : bucket PRIVÉ `avatars`
--
-- Les photos de profil ne sont jamais servies directement par Supabase :
-- seul le serveur (clé service, qui contourne la RLS) lit et écrit dans le
-- bucket. Les joueurs les voient via GET /api/photos/{userId}, qui vérifie
-- l'appartenance à la promo. Aucune politique client sur ce bucket, et une
-- politique RESTRICTIVE verrouille `avatars` même si quelqu'un ajoute plus
-- tard une politique permissive générale sur storage.objects.
-- Chemin des objets : {userId}/avatar-{version}.{jpg|webp|png}
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 307200, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy avatars_server_only on storage.objects
  as restrictive
  for all
  to anon, authenticated
  using (bucket_id <> 'avatars')
  with check (bucket_id <> 'avatars');
