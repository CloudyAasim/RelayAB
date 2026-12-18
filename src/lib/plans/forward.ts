/**
 * src/lib/plans/forward.ts
 *
 * Forwarding for **plan keys** — the credential a client gets when it is meant
 * to talk to a vendor subscription rather than to this relay's model table.
 *
 * ## Why the address is ordinary
 *
 * A plan used to be reachable at `/v1/plans/<planId>/…`, with the plan id in the
 * URL and an ordinary relay key for authentication. That made every client
 * vendor-specific: the base URL could never be the same twice, and a user who
 * had been handed two plans had to keep two addresses straight.
 *
 * Now the client is given one of the gateway's own hosts and one key. The key
 * names the plan (`ApiKey.planId`), so the path is the vendor's path — MiniMax
 * Code sends `/v1/messages` under its base URL, and that is exactly what
 * forwarded — and the *host* picks which of the plan's upstreams answers, the
 * way `agent.minimax.cn` and `api.minimax.com` are two surfaces of the same
 * MiniMax account.
 *
 * The Host is read from the raw request here and passed down explicitly:
 * `planRequestHeaders` drops `host` from what it forwards (it is a hop header,
 * and the vendor has its own), so by the time headers are built the routing
 * signal is gone.
 *
 * ## What is forwarded
 *
 * Method, path, query, body and response, untouched — the same contract the
 * old route had. Two things are not the client's to send and are rebuilt:
 * `Authorization` (the plan's credential) and the hop headers a proxy would
 * otherwise leak upstream (see `planRequestHeaders`).
 */
import type { ApiKey } from "@/lib/db/types";
import { touchApiKeyLastUsed } from "@/lib/db/keys";
import { getPlanById } from "@/lib/db/plans";
import { proxyError } from "@/lib/proxy/errors";
import { rawResponseHeaders } from "@/lib/media/passthrough";
import { ssePassthrough } from "@/lib/proxy/stream-tap";
import { planRequestHeaders, resolvePlanTarget, type PlanTarget } from "./proxy";
import { publicPathOf } from "./path";
import { forwardLocalPlan } from "./local";
import {
  createSseUsageCollector,
  recordPlanUsage,
  usageFromJson,
  type PlanUsageTokens,
} from "./usage";
import { isLocalPlan, type Plan } from "./types";

// Re-exported so callers that already read the public path through this module
// keep working; the definition lives in `path.ts` to keep the import graph
// acyclic (`local.ts` reads it too).
export { publicPathOf };

/**
 * The plan a key is bound to, or `null` when it is an ordinary relay key.
 *
 * Returned as a discriminated result rather than `Plan | null` so a key that
 * names a plan that has since been deleted or disabled fails loudly instead of
 * quietly falling through to model routing — which would answer a plan client
 * with a model-not-found error that has nothing to do with what went wrong.
 */
export async function planFor(
  key: ApiKey,
): Promise<{ plan: Plan } | { error: Response } | null> {
  if (!key.planId) return null;
  const plan = await getPlanById(key.planId);
  if (!plan || !plan.enabled) {
    return {
      error: proxyError(
        403,
        "plan_unavailable",
        `The plan this key belongs to ('${key.planId}') is no longer available`,
      ),
    };
  }
  return { plan };
}

/** Forward the request verbatim to the plan's upstream. */
export async function forwardToPlan(
  req: Request,
  plan: Plan,
  key: ApiKey,
  pathname: string = publicPathOf(req),
): Promise<Response> {
  const search = new URL(req.url).searchParams;
  // Which host the client dialled decides which upstream answers. Read before
  // anything forwards headers: `planRequestHeaders` strips `host`.
  const host = req.headers.get("host");

  let target: PlanTarget;
  try {
    target = resolvePlanTarget({ plan, suffix: pathname, search, host });
  } catch (err) {
    return proxyError(
      400,
      "invalid_path",
      err instanceof Error ? err.message : "invalid plan path",
    );
  }

  const method = req.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  const headers = planRequestHeaders({ plan, incoming: req.headers, target: target.url });

  // Read the body once: the proxy needs the bytes to forward them, and the plan
  // page needs the model name to label the usage row.
  const bodyBytes = hasBody ? Buffer.from(await req.arrayBuffer()) : null;
  const model = modelFromBody(bodyBytes);

  let upstream: Response;
  try {
    upstream = await fetch(target.url.toString(), {
      method,
      headers,
      ...(bodyBytes ? { body: bodyBytes } : {}),
      signal: req.signal,
      // The vendor's own redirects are the client's business, not a proxy's.
      redirect: "manual",
    });
  } catch (err) {
    return proxyError(
      502,
      "upstream_unreachable",
      err instanceof Error ? err.message : "upstream request failed",
    );
  }

  // "Last used" is a fact about the key, not about the body: record it for any
  // successful call, including ones whose vendor usage this relay cannot read.
  if (upstream.ok) {
    void touchApiKeyLastUsed(key.id).catch((err) => {
      console.error("[relayab] plan key last-used update failed:", err);
    });
  }

  const responseHeaders = rawResponseHeaders(upstream.headers);
  const contentType = (upstream.headers.get("content-type") ?? "").toLowerCase();
  const settle = (tokens: PlanUsageTokens): void => {
    // Usage must never fail the client's request, and must never double-count.
    void recordPlanUsage({ key, plan, model, tokens }).catch((err) => {
      console.error("[relayab] plan usage record failed:", err);
    });
  };

  // A successful call may carry the vendor's own usage. Read it, forward the
  // bytes unchanged, and keep the relay's ledger out of it (credits stay 0).
  if (upstream.ok && upstream.body && bodyBytes) {
    if (contentType.includes("application/json")) {
      const text = await upstream.text();
      try {
        const tokens = usageFromJson(JSON.parse(text));
        if (tokens) settle(tokens);
      } catch {
        /* not JSON despite the header; forward it as it is */
      }
      return new Response(text, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    }

    if (contentType.includes("text/event-stream")) {
      const collector = createSseUsageCollector();
      const tapped = ssePassthrough(upstream.body, {
        signal: req.signal,
        onLine: collector.consumeLine,
        onEnd: collector.end,
        settle: () => {
          const tokens = collector.result();
          if (tokens) settle(tokens);
        },
      });
      return new Response(tapped, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    }
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

/** The model id a request body names, when it names one. */
function modelFromBody(body: Buffer | null): string {
  if (!body) return "";
  try {
    const parsed = JSON.parse(body.toString("utf8")) as { model?: unknown };
    return typeof parsed.model === "string" ? parsed.model : "";
  } catch {
    return "";
  }
}

/**
 * Forward the request for a plan key, or `null` when the key is an ordinary
 * relay key.
 *
 * This is the whole branch the public handlers need: authenticate, hand the key
 * here, and if it comes back non-null the request belonged to a plan and has
 * already been answered. Which answer depends on the plan's shape: a
 * passthrough plan forwards verbatim to its vendor, a local plan routes
 * through this deployment's providers (see `local.ts`).
 */
export async function forwardIfPlanKey(
  req: Request,
  key: ApiKey,
): Promise<Response | null> {
  const found = await planFor(key);
  if (found === null) return null;
  if ("error" in found) return found.error;
  if (isLocalPlan(found.plan)) return forwardLocalPlan(req, found.plan, key);
  return forwardToPlan(req, found.plan, key);
}
