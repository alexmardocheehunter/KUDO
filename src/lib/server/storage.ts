import type { SupabaseClient } from "@supabase/supabase-js";

/** Stockage des photos (bucket privé `avatars`). Chemin : {userId}/avatar-{version}.{ext}. */
export interface AvatarStorage {
  put(path: string, bytes: Uint8Array, mime: string): Promise<void>;
  get(path: string): Promise<{ bytes: Uint8Array; mime: string } | null>;
  remove(paths: string[]): Promise<void>;
  /** Supprime tous les objets d'un joueur (suppression de compte). */
  removeAllForUser(userId: string): Promise<void>;
}

const BUCKET = "avatars";

export function supabaseAvatarStorage(client: SupabaseClient): AvatarStorage {
  const bucket = () => client.storage.from(BUCKET);
  return {
    async put(path, bytes, mime) {
      const { error } = await bucket().upload(path, bytes, { contentType: mime, upsert: true, cacheControl: "31536000" });
      if (error) throw new Error(`storage.put: ${error.message}`);
    },
    async get(path) {
      const { data, error } = await bucket().download(path);
      if (error || !data) return null;
      return { bytes: new Uint8Array(await data.arrayBuffer()), mime: data.type || "application/octet-stream" };
    },
    async remove(paths) {
      if (paths.length === 0) return;
      const { error } = await bucket().remove(paths);
      if (error) throw new Error(`storage.remove: ${error.message}`);
    },
    async removeAllForUser(userId) {
      const { data, error } = await bucket().list(userId, { limit: 100 });
      if (error) throw new Error(`storage.list: ${error.message}`);
      const paths = (data ?? []).map((o) => `${userId}/${o.name}`);
      if (paths.length > 0) {
        const res = await bucket().remove(paths);
        if (res.error) throw new Error(`storage.remove: ${res.error.message}`);
      }
    },
  };
}
