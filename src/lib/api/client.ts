import type { ApiErrorBody, ErrorCode } from "@/lib/contracts/types";

/**
 * Client HTTP typé (isomorphe : navigateur et serveur).
 * - `NEXT_PUBLIC_API_MOCKS=1` : toutes les requêtes passent par le routeur simulé (src/lib/api/mock),
 *   dans le navigateur comme côté serveur (generateMetadata, image OpenGraph).
 * - Sinon : fetch vers `/api/...` (même origine côté navigateur, SITE_URL côté serveur).
 */
export const API_MOCKS = process.env.NEXT_PUBLIC_API_MOCKS === "1";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode | "network";

  constructor(status: number, code: ErrorCode | "network", message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: "validation",
  401: "unauthenticated",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  422: "validation",
  429: "rate_limited",
};

/** URL absolue du site (rendu serveur, liens partagés). */
export function siteUrl(): string {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  if (typeof window !== "undefined") return window.location.origin;
  return "http://localhost:3000";
}

export interface RequestOptions {
  signal?: AbortSignal;
  /** Corps `FormData` (envoi de la photo). */
  formData?: FormData;
}

export async function api<T = void>(
  method: HttpMethod,
  path: string,
  body?: unknown,
  opts: RequestOptions = {},
): Promise<T> {
  // Condition littérale (et non `API_MOCKS`) : le bundler la remplace à la compilation et
  // retire le routeur simulé du build réel.
  if (process.env.NEXT_PUBLIC_API_MOCKS === "1") {
    const { mockRequest } = await import("./mock/router");
    return mockRequest<T>(method, path, opts.formData ?? body);
  }

  const isServer = typeof window === "undefined";
  const url = isServer ? `${siteUrl()}${path}` : path;
  const headers: Record<string, string> = { Accept: "application/json" };
  let payload: BodyInit | undefined;
  if (opts.formData) {
    payload = opts.formData;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: payload,
      credentials: "same-origin",
      cache: "no-store",
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new ApiError(0, "network", "Pas de connexion. Vérifie ton réseau et réessaie.");
  }

  if (res.status === 204) return undefined as T;

  if (!res.ok) {
    let code: ErrorCode = CODE_BY_STATUS[res.status] ?? "internal";
    let message = "Oups, un souci de notre côté. Réessaie dans un instant.";
    try {
      const data = (await res.json()) as Partial<ApiErrorBody>;
      if (data?.error?.code) code = data.error.code;
      if (data?.error?.message) message = data.error.message;
    } catch {
      /* corps non JSON : on garde les valeurs par défaut */
    }
    throw new ApiError(res.status, code, message);
  }

  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
