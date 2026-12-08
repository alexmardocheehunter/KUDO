import type { SupabaseClient } from "@supabase/supabase-js";
import { DbError, wrapRawRpc, type Db } from "./db";

/** `Db` adossé au client Supabase « service » (PostgREST `rpc`). */
export function supabaseDb(client: SupabaseClient): Db {
  return wrapRawRpc(async (fn, args) => {
    const { data, error } = await client.rpc(fn, args);
    if (error) {
      throw new DbError(error.message, error.code, error.details ?? undefined);
    }
    return data;
  });
}
