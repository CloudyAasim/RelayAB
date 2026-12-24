/**
 * src/lib/proxy/anthropic-surface.ts
 *
 * The Anthropic **client** surface.
 *
 * ## The two ways this surface is served
 *
 * A provider's Anthropic face has two modes, and they are different things
 * rather than two spellings of one:
 *
 *  - **native** — the vendor publishes its own `/v1/messages`, and the request
 *    goes out in Anthropic's shape. This is what the face has always meant.
 *  - **translated** — the vendor speaks no Anthropic at all, and the gateway
 *    rewrites the request into the protocol it does speak.
 *
 * The choice is the operator's because the gateway cannot know it: guessing
 * would either 404 on a vendor that has no Anthropic endpoint, or bypass the
 * endpoint of one that has.
 *
 * ## The pivot
 *
 * The Responses API, as everywhere else in this gateway: the Anthropic request
 * becomes a Responses request, the vendor is called in whatever dialect it
 * speaks, and the answer is translated back into an Anthropic message.
 */
import { providerFaces, type ApiKey, type Provider, type User } from "@/lib/db/types";
import { routesOf } from "@/lib/protocol/surface-routes";
import { findAnthropicProvidersForModel } from "@/lib/db/providers";
import { checkKeyStatus, reasonToHttp } from "@/lib/auth/apikey";
import { shouldRejectBeforeRequest } from "@/lib/quota/calculator";
import { proxyAnthropicMessage, type AnthropicRequest } from "./anthropic";
import { proxyResponsesViaDialect } from "./pivot";
import type { ProxyDeps, ProxyResult, ResponseAPIRequest } from "./types";
import {
  anthropicToResponsesRequest,
  responsesToAnthropicResponse,
} from "../protocol/anthropic";
import { anthropicFrameMapper } from "../protocol/stream-frames";
import { sseRewrite } from "./stream-tap";

export async function proxyAnthropicSurface(args: {
  req: AnthropicRequest;
  apiKey: ApiKey;
  user: User;
  signal?: AbortSignal;
  deps?: ProxyDeps;
  /**
   * The row to serve this request from.
   *
   * Absent means "pick one" — the usual case. It is passed when the caller has
   * already chosen one: a local plan's pool entry.
   */
  provider?: Provider;
}): Promise<ProxyResult> {
  const { req, apiKey, user, signal, deps } = args;
  const model = typeof req.model === "string" ? req.model : "";
  if (!model) {
    return { ok: false, status: 400, error: { code: "missing_model", message: "model is required" } };
  }

  // The row this surface picks: the ones that answer this surface, or the one
  // the caller fixed for this request.
  const candidates = args.provider ? [args.provider] : await findAnthropicProvidersForModel(model);
  const provider: Provider | undefined = candidates[0];
  const face = provider ? providerFaces(provider).anthropic : null;
  if (!provider || !face) {
    return {
      ok: false,
      status: 400,
      error: {
        code: "model_not_mapped",
        message: `No Anthropic provider configured for model '${model}'`,
      },
    };
  }

  /**
   * How this surface is answered, as the row's route says.
   *
   * `passthrough` is the vendor's own `/v1/messages` — the path that has
   * always worked, and it is left exactly as it was. A route to another
   * dialect means the request is rewritten on the way out.
   */
  const route = routesOf(provider)["anthropic-messages"];
  if (route.kind === "unsupported") {
    return {
      ok: false,
      status: 400,
      error: {
        code: "model_not_mapped",
        message: `No Anthropic provider configured for model '${model}'`,
      },
    };
  }
  if (route.kind === "passthrough") {
    // The vendor serves Anthropic itself: the request goes out as it is. This
    // is the path that has always worked, and it is left exactly as it was.
    return proxyAnthropicMessage({ req, apiKey, user, signal, deps, provider });
  }

  // The vendor speaks no Anthropic. The checks the native path does for itself
  // are done here, because this path does not go through it.
  const status = checkKeyStatus({
    key: apiKey,
    user,
    requestedModel: model,
    // A local plan calls this surface with its plan key; the plan's own pool,
    // not the relay's model whitelist, decides what it may reach.
    allowPlanKey: true,
  });
  if (!status.ok) {
    const http = reasonToHttp(status.reason);
    return { ok: false, status: http.status, error: { code: http.code, message: http.message } };
  }
  const preFlight = shouldRejectBeforeRequest(user, apiKey);
  if (preFlight) {
    const http = reasonToHttp(preFlight.reason);
    return { ok: false, status: http.status, error: { code: http.code, message: http.message } };
  }

  // The Anthropic request becomes the pivot, the pivot becomes the vendor's
  // dialect, and the answer comes back the same way.
  const pivot = anthropicToResponsesRequest(req as unknown as Record<string, unknown>);
  const viaPivot = await proxyResponsesViaDialect({
    req: pivot as unknown as ResponseAPIRequest,
    provider,
    apiKey,
    user,
    signal,
    deps,
    surface: "anthropic-messages",
  });
  if (!viaPivot.ok) return viaPivot;

  if (viaPivot.body) {
    // A streamed answer: the pivot's frames are translated into Anthropic's
    // own event stream as they arrive, so a client sees text incrementally
    // rather than waiting for the upstream to finish.
    const mapper = anthropicFrameMapper(model);
    return {
      ok: true,
      status: 200,
      body: sseRewrite(viaPivot.body, {
        map: mapper.map,
        onEnd: mapper.onEnd,
        signal,
      }),
      contentType: "text/event-stream; charset=utf-8",
    };
  }

  return {
    ok: true,
    status: 200,
    data: responsesToAnthropicResponse(viaPivot.data, req),
  };
}
