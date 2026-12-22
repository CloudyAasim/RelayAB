/**
 * src/lib/realtime/passthrough.ts
 *
 * Transparent WebSocket passthrough for `/v1/realtime`.
 *
 * When a provider has `realtimeUrl`, the gateway authenticates the client,
 * replaces the credential with the provider's, maps the model name, and relays
 * every WebSocket frame in both directions. Response usage frames are observed
 * for billing without altering the stream.
 */
import { Duplex } from "node:stream";
import { WebSocket as UndiciWebSocket } from "undici";
import { decryptSecret } from "@/lib/crypto/secrets";
import { settleUsage } from "@/lib/proxy/billing";
import type { ApiKey, Provider, User } from "@/lib/db/types";
import { encodeClosePayload, encodeFrame, FrameParser, OPCODE, type ParsedFrame } from "../ws/frames";
import { normalizeRealtimeUrl } from "./url";

export interface UpstreamSocketHandlers {
  onMessage: (data: string | Buffer) => void;
  onClose: (code: number, reason: string) => void;
  onError: (message: string) => void;
}

export interface UpstreamSocket {
  sendText: (text: string) => void;
  sendBinary: (bytes: Buffer) => void;
  close: (code?: number, reason?: string) => void;
}

export type UpstreamConnector = (
  url: string,
  opts: { headers: Record<string, string>; protocols: string[] },
  handlers: UpstreamSocketHandlers,
) => Promise<UpstreamSocket>;

const DROP_CLIENT_HEADERS = new Set([
  "host",
  "connection",
  "upgrade",
  "sec-websocket-key",
  "sec-websocket-version",
  "sec-websocket-extensions",
  "sec-websocket-protocol",
  "sec-websocket-accept",
  "content-length",
  "accept-encoding",
  "authorization",
  "x-api-key",
  "x-goog-api-key",
  "cookie",
  "origin",
]);

const CREDENTIAL_QUERY = new Set(["api_key", "key"]);

export function buildRealtimeUpstream(args: {
  provider: Provider;
  clientModel: string;
  clientUrl: URL;
  requestHeaders: Record<string, string | string[] | undefined>;
}): { url: string; headers: Record<string, string>; protocols: string[] } | null {
  const base = normalizeRealtimeUrl(args.provider.realtimeUrl);
  if (!base) return null;
  const target = new URL(base);
  for (const [key, value] of args.clientUrl.searchParams.entries()) {
    if (CREDENTIAL_QUERY.has(key.toLowerCase())) continue;
    if (key === "model") continue;
    target.searchParams.set(key, value);
  }
  const upstreamModel = args.provider.modelMapping[args.clientModel] ?? args.clientModel;
  target.searchParams.set("model", upstreamModel);

  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(args.requestHeaders)) {
    const lower = name.toLowerCase();
    if (DROP_CLIENT_HEADERS.has(lower)) continue;
    const raw = Array.isArray(value) ? value[0] : value;
    if (typeof raw === "string" && raw) headers[name] = raw;
  }
  for (const [name, value] of Object.entries(args.provider.headers ?? {})) {
    headers[name] = value;
  }
  const hasAuth = Object.keys(headers).some((k) => k.toLowerCase() === "authorization");
  if (!hasAuth) {
    headers.Authorization = `Bearer ${decryptSecret(args.provider.encryptedApiKey)}`;
  }

  const protocolHeader = args.requestHeaders["sec-websocket-protocol"];
  const rawProtocols = Array.isArray(protocolHeader) ? protocolHeader.join(",") : protocolHeader ?? "";
  const protocols = rawProtocols
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  return { url: target.toString(), headers, protocols };
}

export const defaultUpstreamConnector: UpstreamConnector = (url, opts, handlers) =>
  new Promise<UpstreamSocket>((resolve, reject) => {
    const ws = new UndiciWebSocket(url, {
      headers: opts.headers,
      ...(opts.protocols.length > 0 ? { protocols: opts.protocols } : {}),
    });
    ws.binaryType = "arraybuffer";
    let opened = false;
    const timeout = setTimeout(() => {
      if (opened) return;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      reject(new Error("upstream realtime connection timed out"));
    }, 15_000);
    ws.addEventListener("open", () => {
      opened = true;
      clearTimeout(timeout);
      resolve({
        sendText: (text) => ws.send(text),
        sendBinary: (bytes) => ws.send(new Uint8Array(bytes)),
        close: (code, reason) => {
          try {
            if (code !== undefined) ws.close(code, reason);
            else ws.close();
          } catch {
            /* already closed */
          }
        },
      });
    });
    ws.addEventListener("error", (event) => {
      const message = String((event as { message?: unknown }).message ?? "upstream websocket error");
      if (!opened) {
        clearTimeout(timeout);
        reject(new Error(message));
      } else {
        handlers.onError(message);
      }
    });
    ws.addEventListener("close", (event) => {
      clearTimeout(timeout);
      if (!opened) {
        reject(new Error("upstream realtime connection closed before opening"));
        return;
      }
      handlers.onClose(Number(event.code) || 1000, String(event.reason ?? ""));
    });
    ws.addEventListener("message", (event) => {
      const data = (event as { data: unknown }).data;
      if (typeof data === "string") {
        handlers.onMessage(data);
        return;
      }
      if (data instanceof ArrayBuffer) {
        handlers.onMessage(Buffer.from(data));
        return;
      }
      if (ArrayBuffer.isView(data)) {
        handlers.onMessage(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
        return;
      }
      if (data && typeof (data as Blob).arrayBuffer === "function") {
        void (data as Blob)
          .arrayBuffer()
          .then((buf) => handlers.onMessage(Buffer.from(buf)))
          .catch(() => handlers.onError("failed to read upstream binary frame"));
      }
    });
  });

function validCloseCode(code: number): number {
  if (!Number.isInteger(code) || code < 1000 || code > 4999) return 1011;
  if (code === 1004 || code === 1005 || code === 1006 || code === 1015) return 1011;
  return code;
}

export interface PassthroughOptions {
  provider: Provider;
  apiKey: ApiKey;
  user: User;
  clientModel: string;
  clientUrl: URL;
  requestHeaders: Record<string, string | string[] | undefined>;
  connect?: UpstreamConnector;
}

export type PassthroughOpen =
  | { ok: true; frames: Duplex; upstreamUrl: string }
  | { ok: false; status: number; code: string; message: string };

/**
 * Connect upstream and return a Duplex carrying raw WebSocket bytes for the
 * client side of the bridge.
 */
export async function openPassthrough(opts: PassthroughOptions): Promise<PassthroughOpen> {
  const target = buildRealtimeUpstream({
    provider: opts.provider,
    clientModel: opts.clientModel,
    clientUrl: opts.clientUrl,
    requestHeaders: opts.requestHeaders,
  });
  if (!target) {
    return {
      ok: false,
      status: 400,
      code: "invalid_realtime_url",
      message: "The provider's realtimeUrl is not a valid ws/wss URL",
    };
  }
  const upstreamModel = opts.provider.modelMapping[opts.clientModel] ?? opts.clientModel;
  const settledResponses = new Set<string>();
  let upstream: UpstreamSocket | null = null;
  let closed = false;

  const frames = new Duplex({
    read() {
      /* notifying side is pushed from upstream */
    },
    write(chunk, _encoding, callback) {
      try {
        for (const frame of parser.push(Buffer.from(chunk))) onClientFrame(frame);
        callback();
      } catch (err) {
        callback(err instanceof Error ? err : new Error(String(err)));
      }
    },
    final(callback) {
      closeUpstream(1000, "");
      callback();
    },
    destroy(err, callback) {
      closeUpstream(1000, "");
      callback(err);
    },
  });

  const push = (frame: Buffer): void => {
    if (closed) return;
    try {
      frames.push(frame);
    } catch {
      /* client is gone */
    }
  };
  const closeUpstream = (code: number, reason: string): void => {
    if (closed) return;
    closed = true;
    try {
      upstream?.close(validCloseCode(code), reason.slice(0, 123));
    } catch {
      /* already closed */
    }
    try {
      frames.push(null);
    } catch {
      /* already ended */
    }
  };

  const parser = new FrameParser({ requireMask: true });
  let fragmentOpcode: number | null = null;
  const fragmentChunks: Buffer[] = [];

  const onClientFrame = (frame: ParsedFrame): void => {
    if (closed) return;
    if (frame.opcode === OPCODE.PING) {
      push(encodeFrame(OPCODE.PONG, frame.payload));
      return;
    }
    if (frame.opcode === OPCODE.PONG) return;
    if (frame.opcode === OPCODE.CLOSE) {
      let code = 1000;
      let reason = "";
      if (frame.payload.length >= 2) code = frame.payload.readUInt16BE(0);
      if (frame.payload.length > 2) reason = frame.payload.subarray(2).toString("utf8");
      try {
        upstream?.close(validCloseCode(code), reason.slice(0, 123));
      } catch {
        /* ignore */
      }
      push(encodeFrame(OPCODE.CLOSE, encodeClosePayload(1000)));
      closed = true;
      try {
        frames.push(null);
      } catch {
        /* ignore */
      }
      return;
    }
    if (frame.opcode === OPCODE.TEXT || frame.opcode === OPCODE.BINARY) {
      if (frame.fin) {
        sendUpstream(frame.opcode, frame.payload);
      } else {
        fragmentOpcode = frame.opcode;
        fragmentChunks.length = 0;
        fragmentChunks.push(frame.payload);
      }
      return;
    }
    if (frame.opcode === OPCODE.CONTINUATION && fragmentOpcode !== null) {
      fragmentChunks.push(frame.payload);
      if (frame.fin) {
        const payload = Buffer.concat(fragmentChunks);
        fragmentChunks.length = 0;
        const opcode = fragmentOpcode;
        fragmentOpcode = null;
        sendUpstream(opcode, payload);
      }
    }
  };

  const sendUpstream = (opcode: number, payload: Buffer): void => {
    if (!upstream) return;
    if (opcode === OPCODE.TEXT) upstream.sendText(payload.toString("utf8"));
    else upstream.sendBinary(payload);
  };

  const connect = opts.connect ?? defaultUpstreamConnector;
  let socket: UpstreamSocket;
  try {
    socket = await connect(target.url, { headers: target.headers, protocols: target.protocols }, {
      onMessage: (data) => {
        if (typeof data === "string") {
          observeUsage(data);
          push(encodeFrame(OPCODE.TEXT, Buffer.from(data, "utf8")));
        } else {
          push(encodeFrame(OPCODE.BINARY, data));
        }
      },
      onClose: (code, reason) => {
        if (closed) return;
        closed = true;
        try {
          frames.push(encodeFrame(OPCODE.CLOSE, encodeClosePayload(validCloseCode(code), reason.slice(0, 123))));
          frames.push(null);
        } catch {
          /* ignore */
        }
      },
      onError: (message) => {
        if (closed) return;
        closed = true;
        try {
          frames.push(encodeFrame(OPCODE.CLOSE, encodeClosePayload(1011, message.slice(0, 123))));
          frames.push(null);
        } catch {
          /* ignore */
        }
      },
    });
  } catch (err) {
    return {
      ok: false,
      status: 502,
      code: "realtime_upstream_failed",
      message: err instanceof Error ? err.message : "upstream realtime connection failed",
    };
  }
  upstream = socket;

  const observeUsage = (text: string): void => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object") return;
    const event = parsed as Record<string, unknown>;
    if (event.type !== "response.done") return;
    const response = event.response;
    if (!response || typeof response !== "object") return;
    const record = response as Record<string, unknown>;
    const id = typeof record.id === "string" && record.id ? record.id : `anon_${settledResponses.size}`;
    if (settledResponses.has(id)) return;
    const usage = record.usage;
    if (!usage || typeof usage !== "object") return;
    const u = usage as Record<string, unknown>;
    const num = (value: unknown): number =>
      typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : 0;
    const promptTokens = num(u.input_tokens) || num(u.prompt_tokens);
    const completionTokens = num(u.output_tokens) || num(u.completion_tokens);
    if (promptTokens === 0 && completionTokens === 0) return;
    settledResponses.add(id);
    void settleUsage({
      apiKey: opts.apiKey,
      provider: opts.provider,
      user: opts.user,
      model: opts.clientModel,
      upstreamModel,
      promptTokens,
      completionTokens,
      billingMode: "usage",
    }).catch((err) => {
      console.error("[relayab] realtime passthrough usage settlement failed:", err);
    });
  };

  return { ok: true, frames, upstreamUrl: target.url };
}
