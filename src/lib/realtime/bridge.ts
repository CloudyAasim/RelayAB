/**
 * src/lib/realtime/bridge.ts
 *
 * The bridge between a WebSocket socket and a realtime session.
 *
 * ## Why there is no HTTP hop
 *
 * The obvious way to get a socket into the application is over HTTP: the
 * custom server forwards the client's bytes as a request body and the
 * application's answer comes back as a response body. That was the first
 * design here, and it does not work — Next.js buffers the request body of
 * every request when a middleware exists, and a realtime session's body never
 * ends. The handler would wait for a body that only ends when the client
 * leaves, and the client would wait for the handler.
 *
 * So the session does not travel over HTTP at all. It runs in this process,
 * next to the custom server, and the two talk over a pair of streams: the
 * client's bytes go in one end, the frames come out the other.
 *
 * ## How the two halves find each other
 *
 * Through `globalThis`. The custom server (`server.mjs`) cannot import the
 * application's TypeScript — the modules use path aliases and syntax that
 * only Next's own compiler handles — but it shares a process with them, and a
 * process shares one `globalThis`. The instrumentation hook installs the
 * bridge there when the application starts (see `src/instrumentation.ts`), and
 * the custom server picks it up.
 *
 * That is the same pattern the database connection uses, and for the same
 * reason: two entry points, one process, one shared instance.
 */

import { Duplex } from "node:stream";
import {
  FrameParser,
  OPCODE,
  buildHandshakeResponse,
  encodeClosePayload,
  encodeFrame,
  type ParsedFrame,
} from "../ws/frames";
import type { ApiKey, User } from "../db/types";

/** What the custom server asks for: an upgrade, and the headers it carries. */
export interface RealtimeOpenRequest {
  /** The upgrade request's headers. */
  headers: Record<string, string | string[] | undefined>;
  /** The upgrade request's URL, query string included. */
  url: string;
}

/** What the bridge answers with. */
export type RealtimeOpenResult =
  /** The session refused to start: an HTTP answer, with a reason. */
  | { ok: false; status: number; body: string }
  /** The session started: the handshake head, and the frame stream. */
  | { ok: true; head: string; frames: Duplex };

/** The shape the custom server finds on `globalThis`. */
export interface RealtimeBridge {
  open(request: RealtimeOpenRequest): Promise<RealtimeOpenResult>;
}

const BRIDGE_KEY = "__relayabRealtimeBridge";

interface BridgeGlobals {
  [BRIDGE_KEY]?: RealtimeBridge;
}

/**
 * Put the bridge where the custom server can find it.
 *
 * Called once, when the application starts.
 */
export function installRealtimeBridge(): void {
  const g = globalThis as unknown as BridgeGlobals;
  if (g[BRIDGE_KEY]) return;
  g[BRIDGE_KEY] = { open: openRealtimeSession };
}

/**
 * Open a realtime session for one upgrade.
 *
 * The heavy modules are imported here rather than at the top of the file on
 * purpose: this runs inside the application, where the framework's own
 * modules are already loaded, and importing them at module scope would mean
 * loading them while the framework is still starting up.
 */
export async function openRealtimeSession(
  request: RealtimeOpenRequest,
  deps?: {
    connect?: import("./passthrough").UpstreamConnector;
    createAudioIo?: typeof import("./pipeline").createMediaAudioIo;
    /** Pre-authenticated credential for in-process callers (account tests). */
    credential?: { apiKey: ApiKey; user: User };
    /**
     * Internal callers (the AI assistant's configured Realtime service) keep
     * working when the administrator switches off the gateway's fallback
     * /v1/realtime endpoint. Only the public fallback endpoint is gated.
     */
    allowWhenGatewayDisabled?: boolean;
  },
): Promise<RealtimeOpenResult> {
  const [
    { authenticateBearer, checkKeyStatus, reasonToHttp },
    { modelAllowedFor },
    { findOpenAIProvidersForModelUncached },
    { getUserById },
    { getSettings },
    { RealtimeSession },
    passthrough,
    pipeline,
    urlHelper,
  ] = await Promise.all([
    import("../auth/apikey"),
    import("../auth/model-access"),
    import("../db/providers"),
    import("../db/users"),
    import("../db/settings"),
    import("./session"),
    import("./passthrough"),
    import("./pipeline"),
    import("./url"),
  ]);

  // 1. The handshake needs the client's key; without it there is nothing to
  //    answer with.
  const secKey = headerValue(request.headers["sec-websocket-key"]);
  if (!secKey) {
    return httpError(400, "bad_request", "Missing Sec-WebSocket-Key");
  }

  // 2. The gateway fallback Realtime endpoint is opt-in. A deployment that has
  //    not enabled it must not answer public /v1/realtime upgrades; configured
  //    Realtime services (such as the AI assistant) pass through internally.
  const settings = await getSettings();
  if (settings.realtimeEnabled !== true && !deps?.allowWhenGatewayDisabled) {
    return httpError(
      403,
      "realtime_disabled",
      "Gateway fallback /v1/realtime is disabled. An administrator must enable it in System Settings first.",
    );
  }

  // 3. The model the client asked for. The Realtime API carries it in the
  //    query string of the upgrade; it may be omitted when the user or the
  //    administrator configured a default.
  const url = new URL(request.url, "http://localhost");
  const requestedModel = (url.searchParams.get("model") ?? "").trim();

  // 4. Authenticate — the same rules as every other surface.
  const authHeader = resolveAuthHeader(request.headers, url);
  let key: ApiKey;
  let user: User;
  if (deps?.credential) {
    const checked = checkKeyStatus({
      key: deps.credential.apiKey,
      user: deps.credential.user,
      ...(requestedModel ? { requestedModel } : {}),
    });
    if (!checked.ok) {
      const http = reasonToHttp(checked.reason);
      return httpError(http.status, http.code, http.message);
    }
    key = deps.credential.apiKey;
    user = deps.credential.user;
  } else {
    const auth = await authenticateBearer({
      authHeader,
      ...(requestedModel ? { requestedModel } : {}),
    });
    if (!auth.ok || !auth.key) {
      const http = reasonToHttp(auth.reason);
      return httpError(http.status, http.code, http.message);
    }
    key = auth.key;
    const resolvedUser = auth.user ?? (await getUserById(key.userId));
    if (!resolvedUser) {
      return httpError(403, "user_not_found", "The account owning this key no longer exists");
    }
    user = resolvedUser;
  }

  // 5. Resolve the model: the client's explicit choice wins; otherwise the
  //    user's own preference, then the administrator's default.
  let model = requestedModel;
  if (!model) {
    const candidates = [user.realtimeModel, settings.realtimeDefaultModel]
      .map((value) => (value ?? "").trim())
      .filter(Boolean);
    const picked = candidates.find((candidate) => modelAllowedFor(candidate, key, user));
    if (!picked) {
      if (candidates.length > 0) {
        const http = reasonToHttp("model_not_allowed");
        return httpError(http.status, http.code, http.message);
      }
      return httpError(
        400,
        "missing_model",
        "The realtime session needs a model (ws://host/v1/realtime?model=…), or a default Realtime model configured by an administrator",
      );
    }
    model = picked;
  }

  // 6. The row that serves the model. The pivot needs an OpenAI face — any
  //    dialect will do, because the request is rewritten into whatever the
  //    vendor speaks.
  const provider = findOpenAIProvidersForModelUncached(model)[0];
  if (!provider) {
    return httpError(400, "model_not_mapped", `No provider configured for model '${model}'`);
  }

  const extraHeaders: Record<string, string> = {};
  const subprotocol = headerValue(request.headers["sec-websocket-protocol"]);
  if (subprotocol) extraHeaders["Sec-WebSocket-Protocol"] = subprotocol;

  // 6a. WebSocket passthrough when the provider names an upstream realtime
  //     address. Frames are relayed verbatim and usage is observed in passing.
  if (urlHelper.normalizeRealtimeUrl(provider.realtimeUrl)) {
    const opened = await passthrough.openPassthrough({
      provider,
      apiKey: key,
      user,
      clientModel: model,
      clientUrl: url,
      requestHeaders: request.headers,
      ...(deps?.connect ? { connect: deps.connect } : {}),
    });
    if (!opened.ok) return httpError(opened.status, opened.code, opened.message);
    return { ok: true, head: buildHandshakeResponse(secKey, extraHeaders), frames: opened.frames };
  }

  // 6b. Otherwise the gateway serves the session itself. When media STT/TTS
  //     models exist (or the operator pinned defaults), audio modality is
  //     available through the pipeline.
  let audio: import("./pipeline").RealtimeAudioIo | null = null;
  try {
    const createIo = deps?.createAudioIo ?? pipeline.createMediaAudioIo;
    audio = await createIo({
      apiKey: key,
      user,
      sttModel: url.searchParams.get("stt_model") ?? settings.realtimeDefaultSttModel ?? null,
      ttsModel: url.searchParams.get("tts_model") ?? settings.realtimeDefaultTtsModel ?? null,
      voice: url.searchParams.get("voice"),
    });
  } catch (err) {
    console.error("[relayab] realtime audio pipeline setup failed:", err);
    audio = null;
  }

  // 7. The stream. Everything the client says arrives as bytes; everything the
  //    session says leaves as bytes.
  let session: InstanceType<typeof RealtimeSession>;
  const frames = new Duplex({
    read() {
      /* the readable side is fed by push() */
    },
    write(chunk, _encoding, callback) {
      try {
        for (const frame of parser.push(Buffer.from(chunk))) handleFrame(frame);
        callback();
      } catch (err) {
        // A protocol violation: the connection cannot continue.
        callback(err instanceof Error ? err : new Error(String(err)));
      }
    },
    final(callback) {
      session.abort();
      callback();
    },
  });

  const parser = new FrameParser();
  let queue: Promise<void> = Promise.resolve();

  const send = (event: Record<string, unknown>): void => {
    const payload = Buffer.from(JSON.stringify(event), "utf8");
    try {
      frames.push(encodeFrame(OPCODE.TEXT, payload));
    } catch {
      // The client is gone: the stream has been closed and there is nobody
      // left to push to.
    }
  };

  const handleFrame = (frame: ParsedFrame): void => {
    if (frame.opcode === OPCODE.TEXT) {
      const raw = frame.payload.toString("utf8");
      queue = queue
        .then(() => session.handleRaw(raw))
        .catch((err) => console.error("[relayab] realtime event failed:", err));
      return;
    }
    if (frame.opcode === OPCODE.PING) {
      frames.push(encodeFrame(OPCODE.PONG, frame.payload));
      return;
    }
    if (frame.opcode === OPCODE.CLOSE) {
      frames.push(encodeFrame(OPCODE.CLOSE, encodeClosePayload(1000)));
      frames.push(null);
      session.abort();
    }
  };

  session = new RealtimeSession({
    apiKey: key,
    user,
    provider,
    model,
    sessionId: `rt_${Math.random().toString(36).slice(2, 12)}`,
    send,
    audio,
    resolve: async (nextModel) => {
      // A model is not a provider: the row is looked up again, and the key is
      // checked again, because the key may not be allowed to use the new one.
      if (deps?.credential) {
        const again = checkKeyStatus({ key, user, requestedModel: nextModel });
        if (!again.ok) {
          const http = reasonToHttp(again.reason);
          return { ok: false, error: { code: http.code, message: http.message } };
        }
      } else {
        const again = await authenticateBearer({ authHeader, requestedModel: nextModel });
        if (!again.ok) {
          const http = reasonToHttp(again.reason);
          return { ok: false, error: { code: http.code, message: http.message } };
        }
      }
      const row = findOpenAIProvidersForModelUncached(nextModel)[0];
      if (!row) {
        return {
          ok: false,
          error: {
            code: "model_not_mapped",
            message: `No provider configured for model '${nextModel}'`,
          },
        };
      }
      return { ok: true, provider: row };
    },
  });

  session.greet();

  // 8. The handshake head. A subprotocol the client asked for is echoed back,
  //    because a client that asked for one and did not get it treats the
  //    handshake as failed.
  return { ok: true, head: buildHandshakeResponse(secKey, extraHeaders), frames };
}

/** The bridge the custom server looks for, or null when it is not installed. */
export function realtimeBridge(): RealtimeBridge | null {
  const g = globalThis as unknown as BridgeGlobals;
  return g[BRIDGE_KEY] ?? null;
}

function headerValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

/**
 * The key, in whichever carrier it arrived in.
 *
 * The same order the HTTP surfaces use: the Authorization header first, then
 * the Anthropic-style header, then the query parameter.
 */
function resolveAuthHeader(
  headers: Record<string, string | string[] | undefined>,
  url: URL,
): string | null {
  const authorization = headerValue(headers["authorization"]).trim();
  if (authorization.toLowerCase().startsWith("bearer ")) return authorization;

  const xApiKey = headerValue(headers["x-api-key"]).trim();
  if (xApiKey) return `Bearer ${xApiKey}`;

  const queryKey = url.searchParams.get("api_key") ?? "";
  if (queryKey) return `Bearer ${queryKey}`;

  return authorization || null;
}

function httpError(status: number, code: string, message: string): RealtimeOpenResult {
  return {
    ok: false,
    status,
    body: JSON.stringify({ error: { code, message } }),
  };
}
