import type { ApiErrorBody, ErrorCode } from "@/lib/contracts/types";

/** Statut HTTP de chaque code d'erreur du contrat (docs/CONTRACT.md § Conventions). */
export const STATUS_BY_CODE: Record<ErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  adult_required: 403,
  promo_not_open: 403,
  not_found: 404,
  already_member: 409,
  conflict: 409,
  pause_active: 409,
  shuffle_used: 409,
  validation: 422,
  name_not_allowed: 422,
  photo_rejected: 422,
  rate_limited: 429,
  internal: 500,
};

export const ERROR_CODES = new Set<string>(Object.keys(STATUS_BY_CODE));

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly headers: Record<string, string>;

  constructor(code: ErrorCode, message: string, headers: Record<string, string> = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.headers = headers;
  }
}

export function errorBody(code: ErrorCode, message: string): ApiErrorBody {
  return { error: { code, message } };
}

export const Errors = {
  unauthenticated: (msg = "Connexion requise.") => new ApiError("unauthenticated", msg),
  forbidden: (msg = "Accès refusé.") => new ApiError("forbidden", msg),
  notFound: (msg = "Introuvable.") => new ApiError("not_found", msg),
  validation: (msg = "Données invalides.") => new ApiError("validation", msg),
  conflict: (msg = "Conflit.") => new ApiError("conflict", msg),
};
