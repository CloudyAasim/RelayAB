/**
 * src/lib/plans/libretranslate.ts
 *
 * The native LibreTranslate surface for an "other provider" of type
 * `libretranslate`.
 *
 * A LibreTranslate service is not a chat model pool, so it is not served by
 * `forwardLocalPlan`'s chat routes. Instead `/libretranslate/translate`,
 * `/libretranslate/detect`, `/libretranslate/languages` and any other
 * LibreTranslate path are forwarded to the upstream configured on the local
 * plan, with the caller authenticated by a RelayAB key and the upstream
 * `api_key` supplied from the plan's encrypted credential.
 *
 * The client's RelayAB key may arrive the way LibreTranslate clients send it
 * (`api_key` in JSON/form body or query) as well as the RelayAB conventions
 * (`Authorization: Bearer`, `x-api-key`). It is always removed before the
 * request leaves, and the upstream key is injected in its place — a relay key
 * must never be forwarded to a third-party instance.
 */
import { NextResponse } from "next/server";
import {
  authenticateBearer,
  parseBearer,
  reasonToHttp,
} from "@/lib/auth/apikey";
import { decryptSecret } from "@/lib/crypto/secrets";
import { touchApiKeyLastUsed } from "@/lib/db/keys";
import { getPlanById, listPlans } from "@/lib/db/plans";
import { getUserById } from "@/lib/db/users";
import type { ApiKey, User } from "@/lib/db/types";
import { rawResponseHeaders } from "@/lib/media/passthrough";
import { normalizedPublicPathOf } from "./path";
import { recordPlanUsage } from "./usage";
import { isLibreTranslatePlan, type Plan } from "./types";

export const LIBRETRANSLATE_PATH_PREFIX = "/libretranslate";

/** Upper bound for a translation call, including file translation. */
const LIBRETRANSLATE_TIMEOUT_MS = 120_000;

function errorResponse(status: number, error: string): Response {
  return NextResponse.json({ error }, { status });
}

/** The RelayAB key from the standard headers, if one is present. */
function headerKey(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth) {
    const token = parseBearer(auth);
    if (token) return token;
  }
  const xApiKey = req.headers.get("x-api-key")?.trim();
  return xApiKey || null;
}

type ParsedRequestBody =
  | { kind: "none" }
  | { kind: "json"; value: Record<string, unknown>; raw: Buffer; bodyKey: string | null }
  | { kind: "form"; params: URLSearchParams; raw: Buffer; bodyKey: string | null }
  | { kind: "multipart"; form: FormData; raw: Buffer; bodyKey: string | null }
  | { kind: "raw"; raw: Buffer; bodyKey: null };

/**
 * Read the body once and identify its shape.
 *
 * LibreTranslate accepts JSON, form-urlencoded and multipart (file
 * translation), and clients put their `api_key` in any of them. The parsed
 * representation is kept so the upstream call can remove/replace that key
 * without re-reading a consumed stream.
 */
async function readRequestBody(req: Request): Promise<ParsedRequestBody> {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD") return { kind: "none" };
  const raw = Buffer.from(await req.arrayBuffer());
  if (raw.length === 0) return { kind: "raw", raw, bodyKey: null };

  const contentType = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();

  if (contentType === "application/json" || contentType.endsWith("+json")) {
    try {
      const parsed: unknown = JSON.parse(raw.toString("utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const value = parsed as Record<string, unknown>;
        const bodyKey = typeof value.api_key === "string" ? value.api_key.trim() || null : null;
        return { kind: "json", value, raw, bodyKey };
      }
    } catch {
      /* let the upstream answer its own malformed-JSON error */
    }
    return { kind: "raw", raw, bodyKey: null };
  }

  if (contentType === "application/x-www-form-urlencoded") {
    const params = new URLSearchParams(raw.toString("utf8"));
    const apiKey = params.get("api_key");
    return { kind: "form", params, raw, bodyKey: apiKey?.trim() || null };
  }

  if (contentType === "multipart/form-data") {
    try {
      const headerValue = req.headers.get("content-type") ?? "";
      const form = await new Response(raw, {
        headers: { "content-type": headerValue },
      }).formData();
      const apiKey = form.get("api_key");
      return {
        kind: "multipart",
        form,
        raw,
        bodyKey: typeof apiKey === "string" ? apiKey.trim() || null : null,
      };
    } catch {
      return { kind: "raw", raw, bodyKey: null };
    }
  }

  return { kind: "raw", raw, bodyKey: null };
}

/**
 * Pick the LibreTranslate service this key may call.
 *
 * A plan-bound key names its service directly. An ordinary key uses the
 * deployment's account grant (`allowedPlans`), the same list that grants local
 * plan models; when several LibreTranslate services are granted, priority order
 * (the plan list's own order) decides, so a single-service grant is always
 * unambiguous.
 */
async function resolveService(
  key: ApiKey,
  owner: User,
): Promise<{ plan: Plan } | { error: Response }> {
  if (key.planId) {
    const plan = await getPlanById(key.planId);
    if (!plan || !plan.enabled) {
      return { error: errorResponse(403, "The plan this key belongs to is no longer available") };
    }
    if (!isLibreTranslatePlan(plan)) {
      return { error: errorResponse(403, "This plan key is not bound to a LibreTranslate service") };
    }
    return { plan };
  }

  const allowed = new Set(owner.allowedPlans ?? []);
  if (allowed.size === 0) {
    return { error: errorResponse(403, "No LibreTranslate service is available to this account") };
  }
  const plans = (await listPlans({ enabledOnly: true })).filter(
    (plan) => allowed.has(plan.id) && isLibreTranslatePlan(plan),
  );
  if (plans.length === 0) {
    return { error: errorResponse(403, "No LibreTranslate service is available to this account") };
  }
  return { plan: plans[0] };
}

/**
 * Handle one request to `/libretranslate/*`.
 *
 * Paths are forwarded unchanged (minus the public prefix); the upstream
 * origin is the plan's `baseUrl`, and its trailing slash is neutralised before
 * the path is appended.
 */
export async function handleLibreTranslateRequest(req: Request): Promise<Response> {
  const publicPath = normalizedPublicPathOf(req);
  if (!publicPath.startsWith(`${LIBRETRANSLATE_PATH_PREFIX}/`)) {
    return errorResponse(404, "Not found");
  }
  const rest = publicPath.slice(LIBRETRANSLATE_PATH_PREFIX.length).replace(/^\/+/, "");
  if (!rest) return errorResponse(404, "Not found");
  const segments = rest.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === ".." || segment.includes("\\"))) {
    return errorResponse(404, "Not found");
  }

  const parsedBody = await readRequestBody(req);
  const url = new URL(req.url);
  const bodyKey = parsedBody.kind === "none" || parsedBody.kind === "raw" ? null : parsedBody.bodyKey;
  const queryKey = url.searchParams.get("api_key")?.trim() || null;
  const providedKey = headerKey(req) ?? queryKey ?? bodyKey;
  if (!providedKey) {
    return errorResponse(401, "Missing API key");
  }

  const auth = await authenticateBearer({
    authHeader: `Bearer ${providedKey}`,
    allowPlanKey: true,
  });
  if (!auth.ok || !auth.key) {
    const http = reasonToHttp(auth.reason);
    return errorResponse(http.status, http.message);
  }
  const key = auth.key;
  const owner = auth.user ?? (await getUserById(key.userId));
  if (!owner) {
    return errorResponse(403, "The account owning this key no longer exists");
  }

  const resolved = await resolveService(key, owner);
  if ("error" in resolved) return resolved.error;
  const plan = resolved.plan;

  let upstreamKey = "";
  if (plan.encryptedApiKey) {
    try {
      upstreamKey = decryptSecret(plan.encryptedApiKey);
    } catch {
      return errorResponse(500, "The stored LibreTranslate API key could not be decrypted");
    }
  }

  const upstreamBase = plan.baseUrl.replace(/\/+$/, "");
  let target: URL;
  try {
    target = new URL(`${upstreamBase}/${rest}`);
  } catch {
    return errorResponse(500, "The LibreTranslate service has an invalid upstream address");
  }

  // Never forward the client's RelayAB key, whether it arrived in the query,
  // the body or a header. The configured upstream key replaces it if present.
  const outQuery = new URLSearchParams();
  for (const [name, value] of url.searchParams) {
    if (name !== "api_key") outQuery.append(name, value);
  }
  if (upstreamKey) outQuery.set("api_key", upstreamKey);
  target.search = outQuery.toString();

  const headers = new Headers();
  const accept = req.headers.get("accept");
  if (accept) headers.set("accept", accept);

  let upstreamBody: BodyInit | undefined;
  if (parsedBody.kind === "json") {
    const copy: Record<string, unknown> = { ...parsedBody.value };
    if (upstreamKey) copy.api_key = upstreamKey;
    else delete copy.api_key;
    upstreamBody = JSON.stringify(copy);
    headers.set("content-type", "application/json");
  } else if (parsedBody.kind === "form") {
    const out = new URLSearchParams();
    for (const [name, value] of parsedBody.params) {
      if (name !== "api_key") out.append(name, value);
    }
    if (upstreamKey) out.set("api_key", upstreamKey);
    upstreamBody = out.toString();
    headers.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8");
  } else if (parsedBody.kind === "multipart") {
    const out = new FormData();
    parsedBody.form.forEach((value, name) => {
      if (name !== "api_key") out.append(name, value);
    });
    if (upstreamKey) out.append("api_key", upstreamKey);
    upstreamBody = out;
    // The browser/undici sets the multipart boundary; copying the incoming
    // content-type would carry the old boundary and corrupt the rebuilt body.
    headers.delete("content-type");
  } else if (parsedBody.kind === "raw") {
    upstreamBody = new Uint8Array(parsedBody.raw);
    const contentType = req.headers.get("content-type");
    if (contentType) headers.set("content-type", contentType);
  }

  let upstream: Response;
  try {
    upstream = await fetch(target.toString(), {
      method: req.method.toUpperCase(),
      headers,
      ...(upstreamBody !== undefined ? { body: upstreamBody } : {}),
      signal: AbortSignal.timeout(LIBRETRANSLATE_TIMEOUT_MS),
    });
  } catch (err) {
    return errorResponse(
      502,
      `LibreTranslate upstream unreachable: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (upstream.ok) {
    void touchApiKeyLastUsed(key.id).catch((err) => {
      console.error("[relayab] plan key last-used update failed:", err);
    });
    void recordPlanUsage({
      key,
      plan,
      model: plan.localModel || "libretranslate",
      // LibreTranslate reports no token usage; the row still counts the
      // request on the plan ledger without inventing a token figure.
      tokens: { promptTokens: 0, completionTokens: 0 },
    }).catch((err) => {
      console.error("[relayab] LibreTranslate usage record failed:", err);
    });
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: rawResponseHeaders(upstream.headers),
  });
}
