/**
 * Internal application API contract.
 *
 * Every browser-facing route outside the external gateway surfaces
 * (/api/v1, /api/anthropic, /api/v1beta) answers either
 *   { ok: true, data }
 * or
 *   { ok: false, error: { code, message, fieldErrors?, details? } }.
 *
 * Route handlers declare auth and input schemas once; auth failures,
 * validation failures, and unknown exceptions all map to the same envelope,
 * and raw exception text never reaches the browser.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser, type AuthedUser } from "@/lib/auth/session";

export type ApiAuthMode = "public" | "user" | "admin";

export interface ApiErrorBody {
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
  details?: unknown;
}

export type ApiSuccess<T> = { ok: true; data: T };
export type ApiFailure = { ok: false; error: ApiErrorBody };

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
    public readonly fieldErrors?: Record<string, string[]>,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function ok<T>(
  data: T,
  init?: ResponseInit,
  extra?: Record<string, unknown>,
): NextResponse<ApiSuccess<T> & Record<string, unknown>> {
  return NextResponse.json({ ...(extra ?? {}), ok: true, data } as ApiSuccess<T> & Record<string, unknown>, {
    ...init,
    headers: { "Cache-Control": "no-store", ...(init?.headers ?? {}) },
  });
}

export function fail(
  code: string,
  message: string,
  status = 400,
  extra?: { fieldErrors?: Record<string, string[]>; details?: unknown },
): NextResponse<ApiFailure> {
  return NextResponse.json(
    { ok: false, error: { code, message, ...(extra ?? {}) } } as ApiFailure,
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export function zodFieldErrors(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

export function validationError(error: z.ZodError): ApiError {
  const first = error.issues[0]?.message ?? "Invalid request";
  return new ApiError("validation_failed", first, 400, zodFieldErrors(error));
}

/**
 * Read a JSON body without losing the route's legacy bad_json wording.
 * Most routes can use readBody directly; hand-validated form-style routes use
 * this to avoid duplicating the same try/catch around req.json().
 */
export async function readJson(req: Request, badJsonMessage = "Invalid JSON body"): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ApiError("bad_json", badJsonMessage, 400);
  }
}

export interface ReadBodyOptions {
  strictJson?: boolean;
  /** Preserve a legacy invalid-JSON message while still returning the shared envelope. */
  badJsonMessage?: string;
  /**
   * Preserve legacy `bad_request` message/status while adding fieldErrors.
   * When omitted, schema failures use the newer `validation_failed` contract.
   */
  badRequestMessage?: string | ((error: z.ZodError) => string);
}

export async function readBody<T>(
  req: Request,
  schema: z.ZodType<T>,
  opts: ReadBodyOptions = {},
): Promise<T> {
  const raw = await readJson(req, opts.badJsonMessage);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    if (opts.badRequestMessage !== undefined) {
      const message =
        typeof opts.badRequestMessage === "function"
          ? opts.badRequestMessage(parsed.error)
          : opts.badRequestMessage;
      throw new ApiError("bad_request", message, 400, zodFieldErrors(parsed.error));
    }
    throw validationError(parsed.error);
  }
  if (opts.strictJson && raw && typeof raw === "object" && Array.isArray(raw)) {
    throw new ApiError("validation_failed", "Body must be a JSON object", 400);
  }
  return parsed.data;
}

export function readQuery<T>(req: Request, schema: z.ZodType<T>): T {
  const url = new URL(req.url);
  const raw = Object.fromEntries(url.searchParams.entries());
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data;
}

export interface AuthorizeOptions {
  /** Legacy admin routes returned 403, not 401, to anonymous callers. */
  adminAnonymousForbidden?: boolean;
}

export async function authorize(
  mode: ApiAuthMode,
  opts: AuthorizeOptions = {},
): Promise<AuthedUser | null> {
  const me = await getCurrentUser();
  if (mode === "public") return me;
  if (!me) {
    if (mode === "admin" && opts.adminAnonymousForbidden) {
      throw new ApiError("forbidden", "Admin required", 403);
    }
    throw new ApiError("unauthenticated", "Login required", 401);
  }
  if (mode === "admin" && me.role !== "admin") {
    throw new ApiError("forbidden", "Admin required", 403);
  }
  return me;
}

export function errorResponse(err: unknown): NextResponse<ApiFailure> {
  if (err instanceof ApiError) {
    return fail(err.code, err.message, err.status, {
      ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
      ...(err.details !== undefined ? { details: err.details } : {}),
    });
  }
  // Never log raw exception objects or messages: they can contain credentials,
  // SQLite paths, upstream bodies, or other operator-sensitive detail.
  console.error("[api] unhandled error");
  return fail("internal_error", "Internal server error", 500);
}

type RouteContext = { params: Promise<Record<string, string>> };

export function defineRoute(opts: {
  auth?: ApiAuthMode;
  /**
   * Keep the legacy admin-route behavior for anonymous callers (403 forbidden
   * instead of the newer 401 unauthenticated). New routes should omit this.
   */
  adminAnonymousForbidden?: boolean;
  /**
   * Public routes such as login/logout do not need the session lookup. In
   * particular, login must check its throttle before bootstrap runs.
   */
  skipAuthLookup?: boolean;
  handler: (ctx: {
    req: Request;
    user: AuthedUser | null;
    params: Record<string, string>;
  }) => Promise<Response> | Response;
}) {
  if (opts.skipAuthLookup && opts.auth !== "public") {
    throw new Error("skipAuthLookup is only allowed for public routes");
  }
  return async (req: Request, context?: RouteContext): Promise<Response> => {
    try {
      const user = opts.skipAuthLookup
        ? null
        : await authorize(opts.auth ?? "user", {
            adminAnonymousForbidden: opts.adminAnonymousForbidden,
          });
      const params = context?.params ? await context.params : {};
      return await opts.handler({ req, user, params });
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/** Wrap an existing Next.js route handler signature. */
export function withApi(
  mode: ApiAuthMode,
  handler: (req: Request, ctx: { user: AuthedUser | null; params: Record<string, string> }) => Promise<Response> | Response,
) {
  return async (req: Request, context?: { params?: Promise<Record<string, string>> }): Promise<Response> => {
    try {
      const user = await authorize(mode);
      const params = context?.params ? await context.params : {};
      return await handler(req, { user, params });
    } catch (err) {
      return errorResponse(err);
    }
  };
}
