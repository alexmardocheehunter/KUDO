import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { supabaseAuthProvider, type AuthProvider } from "./auth";
import { loadConfig, type ServerConfig } from "./config";
import type { Db } from "./db";
import { NoopModerator, type ImageModerator } from "./moderation";
import { createWebPushSender, disabledPushSender, type PushSender } from "./push";
import { supabaseAvatarStorage, type AvatarStorage } from "./storage";
import { supabaseDb } from "./supabase-db";

/**
 * Dépendances externes du serveur, regroupées pour être remplaçables dans les
 * tests d'intégration (base PGlite, stockage mémoire, push factice...).
 */
export interface Deps {
  db: Db;
  auth: AuthProvider;
  storage: AvatarStorage;
  push: PushSender;
  moderator: ImageModerator;
  config: ServerConfig;
}

let override: Deps | null = null;
let cached: Deps | null = null;

export function getDeps(): Deps {
  if (override) return override;
  if (!cached) cached = createDefaultDeps();
  return cached;
}

/** Tests uniquement : remplace les dépendances (null = retour au comportement par défaut). */
export function setDepsForTests(deps: Deps | null): void {
  override = deps;
}

function createDefaultDeps(): Deps {
  const config = loadConfig();
  const admin = createSupabaseAdmin();
  return {
    db: supabaseDb(admin),
    auth: supabaseAuthProvider(createSupabaseServer, createSupabaseAdmin),
    storage: supabaseAvatarStorage(admin),
    push: config.vapid ? createWebPushSender(config.vapid) : disabledPushSender,
    // Aucun fournisseur de modération d'images branché : voir docs/BACKEND.md.
    moderator: new NoopModerator(),
    config,
  };
}
