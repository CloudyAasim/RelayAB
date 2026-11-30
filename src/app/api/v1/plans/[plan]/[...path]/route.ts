/**
 * app/api/v1/plans/[plan]/[...path]/route.ts
 *
 * `ANY /v1/plans/<planId>/<vendor path>` — subscription-plan passthrough.
 *
 * A plan is a real vendor account with its own quota (MiniMax Token Plan /
 * M Plan, ...). The client is expected to speak the vendor's protocol — MiniMax
 * Code speaks Anthropic Messages, an OpenAI-shaped SDK speaks
 * `/v1/chat/completions`, a voice client speaks `/v1/t2a_v2` — so there is no
 * surface table here: method, path, query, body and the response all pass
 * through untouched, and the plan's credential is substituted for the relay
 * key.
 *
 * What this route deliberately does that the media raw route does not:
 *   - no `?model=`: a plan is not billed per model, so nothing needs scoping;
 *   - no credit settlement: the vendor charges the subscription, and a second
 *     ledger here would only disagree with the one being paid for;
 *   - no credit-pool rejection: an empty relay balance must not lock a client
 *     out of a plan it already paid the vendor for;
 *   - the vendor's quota and errors reach the client verbatim, so
 *     `/anthropic/v1/messages` answering "insufficient balance" is what the
 *     client sees, exactly as with the official endpoint.
 */
import { authenticateBearer, reasonToHttp, resolveAuthHeader } from "@/lib/auth/apikey";
import { getPlanById } from "@/lib/db/plans";
import { proxyError } from "@/lib/proxy/errors";
import { rawResponseHeaders } from "@/lib/media/passthrough";
import { planRequestHeaders, resolvePlanTarget } from "@/lib/plans/proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(
  req: Request,
  params: Promise<{ plan: string; path: string[] }>,
): Promise<Response> {
  const { plan: planId, path } = await params;

  const plan = await getPlanById(planId);
  if (!plan || !plan.enabled) {
    return proxyError(404, "plan_not_found", `No enabled plan '${planId}'`);
  }

  // A plan request still spends the relay key's identity — it is how we know
  // *who* may use the plan — but not its credit pool: the subscription is
  // already paid for. `skipQuotaCheck` keeps an exhausted relay balance from
  // blocking a plan the user is entitled to.
  const auth = await authenticateBearer({
    authHeader: resolveAuthHeader(req),
    skipQuotaCheck: true,
  });
  if (!auth.ok) {
    const http = reasonToHttp(auth.reason);
    return proxyError(http.status, http.code, http.message);
  }

  // The relay key says *who* is asking; the plan whitelist says *which* plans
  // that account may reach. An empty list means "no plans": plans are handed
  // out one at a time, so silence is not permission.
  const allowedPlans = auth.user?.allowedPlans ?? [];
  if (!allowedPlans.includes(planId)) {
    return proxyError(403, "plan_not_allowed", `This account may not use plan '${planId}'`);
  }

  const url = new URL(req.url);
  /**
   * Everything after `/v1/plans/<planId>`.
   *
   * Taken from the raw URL when possible so a vendor path keeps its exact
   * spelling (Anthropic's `/anthropic/v1/messages`, Gemini's `:generateContent`,
   * dotted ids). Behind the `/v1/*` rewrite the request may still carry the
   * public path, and a direct call carries `/api/...` — both are recognised.
   * The params fallback joins already-decoded segments without re-encoding.
   */
  const prefixes = [`/api/v1/plans/${planId}`, `/v1/plans/${planId}`];
  const prefix = prefixes.find((candidate) => url.pathname.startsWith(candidate));
  const suffix = prefix ? url.pathname.slice(prefix.length) : `/${path.join("/")}`;

  let target;
  try {
    target = resolvePlanTarget({ plan, suffix, search: url.searchParams });
  } catch (err) {
    return proxyError(400, "invalid_path", err instanceof Error ? err.message : "invalid plan path");
  }

  const method = req.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  // The target is passed in because the header policy is per-upstream: the
  // Mavis gateway refuses `x-api-key` that the Anthropic surface expects.
  const headers = planRequestHeaders({ plan, incoming: req.headers, target: target.url });

  let upstream: Response;
  try {
    upstream = await fetch(target.url.toString(), {
      method,
      headers,
      ...(hasBody ? { body: await req.arrayBuffer() } : {}),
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

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: rawResponseHeaders(upstream.headers),
  });
}

type Ctx = { params: Promise<{ plan: string; path: string[] }> };
export const GET = (req: Request, ctx: Ctx) => handle(req, ctx.params);
export const POST = (req: Request, ctx: Ctx) => handle(req, ctx.params);
export const PUT = (req: Request, ctx: Ctx) => handle(req, ctx.params);
export const PATCH = (req: Request, ctx: Ctx) => handle(req, ctx.params);
export const DELETE = (req: Request, ctx: Ctx) => handle(req, ctx.params);
export const HEAD = (req: Request, ctx: Ctx) => handle(req, ctx.params);
