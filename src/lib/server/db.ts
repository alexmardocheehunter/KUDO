import { ApiError, ERROR_CODES } from "./errors";
import type { ErrorCode } from "@/lib/contracts/types";

/**
 * Seule porte d'accès aux données : des fonctions SQL `fl_*` appelées avec la
 * clé service. Aucune requête SQL ni accès aux tables ailleurs dans le code.
 */
export interface Db {
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>;
}

/** Erreur brute de la base (PostgREST ou PGlite). */
export class DbError extends Error {
  readonly code: string | undefined;
  readonly details: string | undefined;
  constructor(message: string, code?: string, details?: string) {
    super(message);
    this.name = "DbError";
    this.code = code;
    this.details = details;
  }
}

/**
 * Traduit une erreur base en `ApiError`.
 *  - P0001 + message = code du contrat → ce code (les fonctions SQL lèvent `not_found`, `forbidden`...) ;
 *  - 23505 (unicité) → 409 conflict ; 23514 / 22xxx (valeur invalide) → 422 validation ;
 *  - le reste est interne : détail journalisé, jamais renvoyé au client.
 */
export function translateDbError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  if (e instanceof DbError) {
    if (e.code === "P0001" && ERROR_CODES.has(e.message)) {
      return new ApiError(e.message as ErrorCode, e.details || defaultMessage(e.message as ErrorCode));
    }
    if (e.code === "23505") return new ApiError("conflict", "Cet élément existe déjà.");
    if (e.code === "23514" || e.code === "23502" || e.code?.startsWith("22")) {
      return new ApiError("validation", "Données invalides.");
    }
    if (e.code === "23503") return new ApiError("conflict", "Cet élément est référencé ailleurs.");
    console.error("[db] erreur inattendue", { code: e.code, message: e.message, details: e.details });
    return new ApiError("internal", "Erreur interne.");
  }
  console.error("[db] erreur inattendue", e);
  return new ApiError("internal", "Erreur interne.");
}

function defaultMessage(code: ErrorCode): string {
  switch (code) {
    case "not_found":
      return "Introuvable.";
    case "forbidden":
      return "Accès refusé.";
    case "already_member":
      return "Tu es déjà inscrit(e).";
    case "promo_not_open":
      return "Ta communauté n'est pas encore ouverte.";
    case "pause_active":
      return "La prochaine session n'est pas encore débloquée.";
    case "shuffle_used":
      return "Tu as déjà mélangé cette question.";
    case "rate_limited":
      return "Trop de tentatives. Réessaie plus tard.";
    default:
      return "Requête refusée.";
  }
}

/** Enveloppe une fonction « rpc brute » (qui lève `DbError`) en `Db` qui lève `ApiError`. */
export function wrapRawRpc(raw: (fn: string, args: Record<string, unknown>) => Promise<unknown>): Db {
  return {
    async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
      try {
        return (await raw(fn, args)) as T;
      } catch (e) {
        throw translateDbError(e);
      }
    },
  };
}
