/**
 * src/middleware.ts
 *
 * Edge middleware for global request handling.
 *
 * - Normalises double-/v1/ paths produced by OnlyOffice's OpenAI template
 *   when the user configures a base URL that already ends in /v1
 *   (e.g. OnlyOffice calls /v1/v1/models → rewritten to /v1/models).
 * - Answers CORS preflights and stamps CORS response headers on the public
 *   OpenAI/Anthropic surface, so browser-hosted clients (the ONLYOFFICE AI
 *   plugin, the OpenAI SDK in a web app, ...) can read the responses.
 * - Forwards the retired `/admin/plan-usage` screen to the merged usage page
 *   (plan is a scope there), keeping the reader's query string.
 * - Remembers the usage screens' last-used view (range/scope/metric/…)
 *   in a cookie and replays it when the URL carries no view params.
 * - Returns early for static / public assets.
 */
import { NextResponse, type NextRequest } from "next/server";
import {
  applyCorsHeaders,
  corsHeaders,
  corsRequestInfo,
  isCorsPathname,
} from "@/lib/http/cors";
import { usageViewCookieName, usageViewFromParams } from "@/lib/usage/view-prefs";
import {
  PLAN_USAGE_PATH,
  planUsageRedirectSearch,
} from "@/lib/usage/legacy-plan-usage";
import { isKnownDocsPath } from "@/lib/docs/sections";
import {
  classifyHost,
  hostnameOfUrl,
  pathAllowed,
  splitConfigured,
  type HostMap,
} from "@/lib/host-routing";

/**
 * Strip a duplicate /v1/ segment from the start of a URL path.
 *
 * OnlyOffice's OpenAI template builds the target URL by appending an
 * OpenAI-style endpoint (e.g. /v1/models) to the user-configured base.
 * If the base already ends in /v1 (a common user mistake), the resulting
 * path is /v1/v1/... which has no handler and returns 404.
 *
 * This rewrite is safe and specific — it only fires when the path
 * literally begins with the exact two-segment sequence /v1/v1/.
 */
function cleanDoubleV1Path(path: string): string {
  if (path.startsWith("/v1/v1/") || path === "/v1/v1") {
    return path.replace(/^\/v1\/v1(\/.*)?$/, "/v1$1");
  }
  return path;
}

/**
 * Cookie-authenticated API surfaces. Responses here are per-session and must
 * never be stored by a shared/proxy cache, so we force `Cache-Control: no-store`
 * as defence in depth (the handlers also read cookies, which makes them
 * dynamic, but an explicit header is cheap and unambiguous).
 */
const NO_STORE_API_PREFIXES = [
  "/api/auth",
  "/api/admin",
  "/api/user",
  // Assistant threads and artifacts are per-user too; without this a shared
  // cache in front of the app could serve one account's list to another.
  "/api/assistant",
] as const;

function isNoStoreApiPath(pathname: string): boolean {
  return NO_STORE_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** Apply CORS (public surface), no-store (session surface) and view cookies. */
function stampResponse(
  response: NextResponse,
  pathname: string,
  cors: ReturnType<typeof corsRequestInfo> | null,
  viewCookie?: { name: string; value: string } | null,
): NextResponse {
  if (cors) applyCorsHeaders(response.headers, cors);
  if (isNoStoreApiPath(pathname)) {
    response.headers.set("Cache-Control", "no-store");
  }
  if (viewCookie) {
    response.cookies.set(viewCookie.name, viewCookie.value, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return response;
}

/**
 * The two hosts, when the operator has declared both.
 *
 * Both must be set before anything is refused: a deployment with only one
 * configured is a single-host install, and gating it would take the site down
 * the first time someone opened the "wrong" address.
 */
function hostSplit(): HostMap | null {
  const map: HostMap = {
    apiHost: hostnameOfUrl(process.env.RELAY_PUBLIC_URL),
    consoleHost: hostnameOfUrl(process.env.RELAY_CONSOLE_URL),
  };
  return splitConfigured(map) ? map : null;
}

export function middleware(request: NextRequest) {
  const url = request.nextUrl;
  const cleanPath = cleanDoubleV1Path(url.pathname);

  // Panel and API are separate products on separate domains. The API host may
  // answer only the public API, and the console host may not answer it at all;
  // any other hostname is refused rather than becoming a third door in.
  const split = hostSplit();
  if (split) {
    const host =
      request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    const surface = classifyHost(host, split);
    if (!pathAllowed(surface, cleanPath)) {
      return new NextResponse("Not Found", { status: 404 });
    }
  }

  // The retired plan-usage screen forwards to the merged usage page. Done here
  // for the same reason as the docs redirect below: the console streams, so a
  // redirect() from the page body cannot set a status and visitors get a 200
  // with a client-side hop instead of a real 307.
  const planUsageSearch = planUsageRedirectSearch(cleanPath, url.searchParams);
  if (planUsageSearch) {
    const target = url.clone();
    target.pathname = PLAN_USAGE_PATH;
    target.search = planUsageSearch;
    return NextResponse.redirect(target);
  }

  // Unknown docs slug → back to that surface's index. Done here (not in the
  // page) because the authenticated docs areas stream: once the response has
  // started, a redirect or notFound() from the page can no longer set a status.
  if (!isKnownDocsPath(cleanPath)) {
    const target = url.clone();
    target.pathname = cleanPath.replace(/\/[^/]+\/?$/, "/");
    target.search = "";
    return NextResponse.redirect(target);
  }

  // Usage screens remember the last-used view (range/scope/metric/group/…).
  // Persist it when the URL carries one; replay it when the URL carries none.
  let viewCookie: { name: string; value: string } | null = null;
  const viewCookieName =
    request.method === "GET" ? usageViewCookieName(cleanPath) : null;
  if (viewCookieName) {
    // `?reset=1` is the escape hatch: forget the saved view and land on the
    // bare URL, which renders the defaults.
    if (url.searchParams.has("reset")) {
      const target = url.clone();
      target.search = "";
      const response = NextResponse.redirect(target);
      response.cookies.delete(viewCookieName);
      return response;
    }
    const current = usageViewFromParams(url.searchParams);
    if (current) {
      viewCookie = { name: viewCookieName, value: current };
    } else {
      const stored = request.cookies.get(viewCookieName)?.value;
      const replay = stored
        ? usageViewFromParams(new URLSearchParams(stored))
        : null;
      if (replay) {
        const target = url.clone();
        target.search = `?${replay}`;
        return NextResponse.redirect(target);
      }
    }
  }

  // A browser client (OnlyOffice plugin, dashboard, SDK in a web app) always
  // sends an Origin header; without CORS headers the response is unusable
  // there even when the request itself succeeds.
  const cors = isCorsPathname(cleanPath) ? corsRequestInfo(request.headers) : null;

  if (cors && request.method === "OPTIONS") {
    return new NextResponse(null, { status: 204, headers: corsHeaders(cors) });
  }

  if (cleanPath !== url.pathname) {
    // Rewrite the path so the Next.js router dispatches to the correct handler.
    const rewritten = request.nextUrl.clone();
    rewritten.pathname = cleanPath;
    return stampResponse(NextResponse.rewrite(rewritten), cleanPath, cors, viewCookie);
  }

  return stampResponse(NextResponse.next(), cleanPath, cors, viewCookie);
}

export const config = {
  // Only true static assets skip the gate. The old extension-based skip
  // (`*.png` and friends) let any API route carrying such a suffix — e.g.
  // `/api/v1/raw/openai/images/x.png` — be served on the console host without
  // the host check ever running.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|fonts/).*)"],
};
