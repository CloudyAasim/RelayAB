/**
 * src/lib/plans/local.ts
 *
 * Serving a **local plan**: a model name of the plan's own, answered through
 * this deployment's providers.
 *
 * A passthrough plan is forwarded verbatim to a vendor; a local plan is the
 * other way round. The client calls `plan.localModel` — a name the operator
 * chose, which no provider has to define — and the gateway picks one entry
 * from the plan's pool, rewrites `model` to that entry's client model, and
 * runs the request through the ordinary proxy with that entry's provider
 * fixed. Translation, parameter policy, streaming and settlement are therefore
 * the same code every relay call goes through; this module only decides
 * *which* provider and model answer.
 *
 * Which pool entry answers rotates per request (see `pool.ts`). An entry whose
 * provider is gone, switched off, no longer maps the model, or does not serve
 * the surface the client called is skipped, so a pool with one dead provider
 * keeps working through the others; if none is left the plan answers 503
 * `plan_unavailable` instead of picking an arbitrary provider.
 *
 * Only the surfaces a local plan can actually answer are served here:
 *
 *   - `POST /v1/chat/completions`  (OpenAI Chat)
 *   - `POST /v1/messages`, `/anthropic/v1/messages` (Anthropic Messages)
 *   - `GET  /v1/models`, `/anthropic/v1/models` (the plan's own model name)
 *
 * Anything else on a local plan key is a 404: there is no vendor to forward
 * an unknown path to, and pretending otherwise would send a client to a
 * surface that does not exist.
 */
import { NextResponse } from "next/server";
import { getUserById } from "@/lib/db/users";
import { listProviders } from "@/lib/db/providers";
import { providerFaces, type ApiKey, type Provider } from "@/lib/db/types";
import { servesSurface, type SurfaceId } from "@/lib/protocol/surface-routes";
import { proxyError } from "@/lib/proxy/errors";
import { proxyChatCompletion } from "@/lib/proxy/chat";
import { proxyAnthropicSurface } from "@/lib/proxy/anthropic-surface";
import { proxyResultToResponse } from "@/lib/proxy/respond";
import { validateAnthropicBody, validateChatBody } from "@/lib/proxy/validate";
import { anthropicModelList, openAIModelList } from "@/lib/proxy/model-catalog";
import { normalizedPublicPathOf } from "./path";
import { pickPoolEntry } from "./pool";
import type { Plan, PlanPoolEntry } from "./types";

type TargetResult =
  | { ok: true; entry: PlanPoolEntry; provider: Provider }
  | { ok: false; status: number; code: string; message: string };

/**
 * Pick the pool entry for the next request on `surface`.
 *
 * The provider list is the cached enabled set — the same one model routing
 * reads — so disabling a provider removes it from the rotation within the
 * cache window, exactly as it removes it from ordinary model routing. The
 * model mapping is re-checked here rather than trusted from save time: a
 * provider's models can be edited after the plan was saved.
 */
async function chooseTarget(plan: Plan, surface: SurfaceId): Promise<TargetResult> {
  const pool = plan.pool ?? [];
  if (pool.length === 0) {
    return {
      ok: false,
      status: 503,
      code: "plan_unavailable",
      message: `Plan '${plan.name}' has no upstream pool configured`,
    };
  }

  const providers = await listProviders({ enabledOnly: true });
  const byId = new Map(providers.map((p) => [p.id, p]));
  const usable = pool.filter((entry) => {
    const provider = byId.get(entry.providerId);
    if (!provider) return false;
    if (!Object.prototype.hasOwnProperty.call(provider.modelMapping, entry.model)) return false;
    if (!servesSurface(provider, surface)) return false;
    // The Anthropic surface also reads the face flags, not only the route
    // table; a provider whose face is off cannot answer it even if a stale
    // route row says otherwise.
    if (surface === "anthropic-messages" && !providerFaces(provider).anthropic) return false;
    return true;
  });

  const entry = pickPoolEntry(plan.id, pool, usable);
  if (!entry) {
    return {
      ok: false,
      status: 503,
      code: "plan_unavailable",
      message: `No provider in plan '${plan.name}' can serve this request right now`,
    };
  }
  const provider = byId.get(entry.providerId);
  if (!provider) {
    // Unreachable while `usable` is derived from `byId`, but keeps the type
    // honest without a non-null assertion.
    return {
      ok: false,
      status: 503,
      code: "plan_unavailable",
      message: `No provider in plan '${plan.name}' can serve this request right now`,
    };
  }
  return { ok: true, entry, provider };
}

/** Parse a JSON body that has to be an object; `null` on anything else. */
async function readJsonObject(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await req.json();
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Anthropic-surface errors keep the `{ ok, error }` shape the Anthropic route uses. */
function anthropicError(status: number, code: string, message: string): Response {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

function localOpenAIModels(plan: Plan): Response {
  const ids = plan.localModel ? [plan.localModel] : [];
  const created = Math.floor(Date.now() / 1000);
  const data = openAIModelList(ids, created).map((entry) => ({
    ...entry,
    relay: { kind: "chat" },
  }));
  return NextResponse.json({ object: "list", data });
}

function localAnthropicModels(plan: Plan): Response {
  const ids = plan.localModel ? [plan.localModel] : [];
  const data = anthropicModelList(ids, new Date());
  return NextResponse.json({
    data,
    has_more: false,
    first_id: data.length > 0 ? data[0].id : null,
    last_id: data.length > 0 ? data[data.length - 1].id : null,
  });
}

async function localChat(req: Request, plan: Plan, key: ApiKey): Promise<Response> {
  if (!plan.localModel) {
    return proxyError(503, "plan_unavailable", `Plan '${plan.name}' has no model configured`);
  }
  const body = await readJsonObject(req);
  if (!body) return proxyError(400, "bad_json", "Invalid JSON body");

  const requested = typeof body.model === "string" ? body.model : "";
  if (!requested) return proxyError(400, "missing_model", "model is required");
  if (requested !== plan.localModel) {
    return proxyError(
      400,
      "model_not_mapped",
      `Plan '${plan.name}' serves model '${plan.localModel}', not '${requested}'`,
    );
  }

  // Same shape check the relay route runs before any upstream round trip.
  const shapeError = validateChatBody(body);
  if (shapeError) return proxyError(shapeError.status, shapeError.code, shapeError.message);

  const owner = await getUserById(key.userId);
  if (!owner) {
    return proxyError(403, "user_not_found", "The account owning this key no longer exists");
  }

  const chosen = await chooseTarget(plan, "openai-chat");
  if (!chosen.ok) return proxyError(chosen.status, chosen.code, chosen.message);

  const result = await proxyChatCompletion({
    req: { ...body, model: chosen.entry.model } as Parameters<typeof proxyChatCompletion>[0]["req"],
    apiKey: key,
    user: owner,
    signal: req.signal,
    provider: chosen.provider,
  });
  return proxyResultToResponse(result, { streamRequest: Boolean(body.stream) });
}

async function localAnthropic(req: Request, plan: Plan, key: ApiKey): Promise<Response> {
  if (!plan.localModel) {
    return anthropicError(503, "plan_unavailable", `Plan '${plan.name}' has no model configured`);
  }
  const body = await readJsonObject(req);
  if (!body) return anthropicError(400, "bad_json", "Invalid JSON body");

  const requested = typeof body.model === "string" ? body.model : "";
  if (!requested) return anthropicError(400, "missing_model", "model is required");
  if (requested !== plan.localModel) {
    return anthropicError(
      400,
      "model_not_mapped",
      `Plan '${plan.name}' serves model '${plan.localModel}', not '${requested}'`,
    );
  }

  // Same shape check the relay route runs before any upstream round trip;
  // `max_tokens` stays the proxy's own more specific `missing_max_tokens`.
  const shapeError = validateAnthropicBody(body);
  if (shapeError) return anthropicError(shapeError.status, shapeError.code, shapeError.message);

  const owner = await getUserById(key.userId);
  if (!owner) {
    return anthropicError(403, "user_not_found", "The account owning this key no longer exists");
  }

  const chosen = await chooseTarget(plan, "anthropic-messages");
  if (!chosen.ok) return anthropicError(chosen.status, chosen.code, chosen.message);

  const result = await proxyAnthropicSurface({
    req: {
      ...body,
      model: chosen.entry.model,
    } as Parameters<typeof proxyAnthropicSurface>[0]["req"],
    apiKey: key,
    user: owner,
    signal: req.signal,
    provider: chosen.provider,
  });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return proxyResultToResponse(result, { streamRequest: Boolean(body.stream) });
}

/**
 * Answer a request that carried a local plan's key.
 *
 * The five entry points call this before reading the body or the catalogue;
 * dispatching on the public pathname is what tells a chat call, an Anthropic
 * call, a model list and an unknown path apart.
 */
export async function forwardLocalPlan(
  req: Request,
  plan: Plan,
  key: ApiKey,
): Promise<Response> {
  const path = normalizedPublicPathOf(req);
  if (path === "/v1/models") return localOpenAIModels(plan);
  if (path === "/anthropic/v1/models") return localAnthropicModels(plan);
  if (path === "/v1/chat/completions") return localChat(req, plan, key);
  if (path === "/v1/messages" || path === "/anthropic/v1/messages") {
    return localAnthropic(req, plan, key);
  }
  return proxyError(
    404,
    "not_found",
    `Local plan '${plan.name}' does not serve ${path}`,
  );
}
