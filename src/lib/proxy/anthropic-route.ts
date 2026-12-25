/**
 * src/lib/proxy/anthropic-route.ts
 *
 * Shared request handler for the Anthropic Messages API compatible surface.
 *
 * Two paths reach it, and both must behave identically:
 *
 *   POST /anthropic/v1/messages  — explicit provider-style prefix
 *   POST /v1/messages            — Anthropic's own convention
 *
 * The second one matters for ONLYOFFICE: its built-in Anthropic template is
 * configured as `super("Anthropic", "https://api.anthropic.com", "", "v1")`,
 * i.e. the base URL is the bare origin and the SDK-style path `/v1/messages`
 * is appended. A user who mirrors that shape with the relay origin
 * (`https://relay.example.com`) would otherwise POST to `/v1/messages` and get a
 * 404 even though `/v1/models` right next to it works.
 *
 * Keeping one implementation here means the two routes cannot drift.
 */
import { NextResponse } from "next/server";
import { authenticateBearer, checkKeyStatus, reasonToHttp, resolveAuthHeader } from "@/lib/auth/apikey";
import { forwardIfPlanKey } from "@/lib/plans/forward";
import { forwardLocalPlan } from "@/lib/plans/local";
import { findAccessibleLocalPlanForModel } from "@/lib/plans/access";
import { proxyAnthropicSurface } from "@/lib/proxy/anthropic-surface";
import { proxyResultToResponse } from "@/lib/proxy/respond";
import { validateAnthropicBody } from "@/lib/proxy/validate";
import type { ApiKey } from "@/lib/db/types";
import { getUserById as lookupUserById } from "@/lib/db/users";

export async function handleAnthropicMessages(req: Request): Promise<Response> {
  // Authenticate before reading the body, because a plan key must reach the
  // vendor with that body *byte for byte*: `req.json()` consumes the stream,
  // and a forwarding handler that parsed it first would have nothing left to
  // send. A relay key carries on to the model-routing path below.
  const authHeader = resolveAuthHeader(req);
  const auth = await authenticateBearer({ authHeader, allowPlanKey: true });

  if (!auth.ok || !auth.key) {
    const http = reasonToHttp(auth.reason);
    return NextResponse.json(
      { ok: false, error: { code: http.code, message: http.message } },
      { status: http.status },
    );
  }

  const forwarded = await forwardIfPlanKey(req, auth.key);
  if (forwarded) return forwarded;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "bad_json", message: "Invalid JSON body" } },
      { status: 400 },
    );
  }


  const requestedModel =
    typeof body === "object" && body !== null && "model" in body
      ? String((body as Record<string, unknown>).model ?? "")
      : "";

  // The owner record carries the quota pool and the model whitelist.
  const owner = auth.user ?? (await lookupUserById(auth.key.userId));
  if (!owner) {
    return NextResponse.json(
      {
        ok: false,
        error: { code: "user_not_found", message: "The account owning this key no longer exists" },
      },
      { status: 403 },
    );
  }

  // A local plan ("其它服务商") granted to this account is callable by its
  // public model name through an ordinary key on the Anthropic surface too.
  if (!auth.key.planId) {
    const localPlan = await findAccessibleLocalPlanForModel(owner, requestedModel);
    if (localPlan) {
      const forwardedReq = new Request(req.url, {
        method: req.method,
        headers: req.headers,
        body: JSON.stringify(body),
        signal: req.signal,
      });
      return forwardLocalPlan(forwardedReq, localPlan, { ...auth.key, planId: localPlan.id });
    }
  }

  // The model whitelist is checked here rather than inside `authenticateBearer`
  // because the body — and therefore the model name — is only readable after
  // the plan branch above has had its chance at the untouched stream.
  const keyStatus = checkKeyStatus({
    key: auth.key,
    user: owner,
    requestedModel,
  });
  if (!keyStatus.ok) {
    const http = reasonToHttp(keyStatus.reason);
    return NextResponse.json(
      { ok: false, error: { code: http.code, message: http.message } },
      { status: http.status },
    );
  }

  // Shape check - after auth, before the upstream round trip. Anthropic
  // requires max_tokens, and a body without it would otherwise be forwarded
  // and reported back as a 502 for the upstream 400.
  const shapeError = validateAnthropicBody(body);
  if (shapeError) {
    const { status, ...error } = shapeError;
    return NextResponse.json({ ok: false, error }, { status });
  }

  const requestedStream =
    typeof body === "object" && body !== null && "stream" in body &&
    Boolean((body as Record<string, unknown>).stream);
  const result = await proxyAnthropicSurface({
    req: body as Parameters<typeof proxyAnthropicSurface>[0]["req"],
    apiKey: auth.key as ApiKey,
    user: owner,
    // Let a client disconnect settle the usage row instead of dropping it.
    signal: req.signal,
    deps: { clientHeaders: req.headers },
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status },
    );
  }
  return proxyResultToResponse(result, { streamRequest: requestedStream });
}
