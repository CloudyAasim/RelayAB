/**
 * src/lib/realtime/test-turn.ts
 *
 * One Realtime turn, driven on the server for the test page's account and
 * "other provider" paths. The browser path opens a WebSocket itself; these two
 * cannot (the account credential has no plaintext, and arbitrary upstreams
 * need headers a browser WebSocket cannot set), so they run here with the same
 * event sequence a client would send.
 */
import { FrameParser, OPCODE, encodeClientFrame } from "../ws/frames";
import { openRealtimeSession } from "./bridge";
import { defaultUpstreamConnector } from "./passthrough";
import { normalizeRealtimeUrl } from "./url";
import {
  buildAudioAppendEvent,
  buildAudioCommitEvent,
  buildResponseCreateEvent,
  buildSessionUpdate,
  buildUserMessageEvent,
  bytesToBase64,
  chunkBase64Pcm,
  parseRealtimeEvent,
  REALTIME_PCM_SAMPLE_RATE,
  summarizeRealtimeEvents,
  type RealtimeEvent,
  type RealtimeSummary,
  type RealtimeTurnDetectionInput,
} from "./client-protocol";
import type { ApiKey, User } from "../db/types";

export interface RealtimeTestTurnInput {
  model: string;
  prompt?: string;
  instructions?: string;
  modalities?: Array<"text" | "audio">;
  voice?: string | null;
  /** Base64 PCM16 (24 kHz mono) to transcribe before answering. */
  inputAudio?: string | null;
  turnDetection?: RealtimeTurnDetectionInput | null;
  inputAudioTranscription?: { model?: string; language?: string } | null;
  /**
   * Prior conversation turns. The gateway's HTTP turn paths open a fresh
   * session per request, so the client replays the conversation to keep
   * context; a persistent WebSocket session already holds it and omits this.
   */
  history?: Array<{ role: "user" | "assistant"; text: string }>;
}

export interface RealtimeTurnOutcome {
  events: RealtimeEvent[];
  summary: RealtimeSummary;
  latencyMs: number;
  ttftMs: number | null;
}

export type RealtimeTurnResult =
  | { ok: true; data: RealtimeTurnOutcome & { model: string } }
  | { ok: false; status: number; error: { code: string; message: string } };

/** Build the client events for one turn. */
export function buildTurnClientEvents(
  input: RealtimeTestTurnInput,
): { ok: true; events: Record<string, unknown>[] } | { ok: false; message: string } {
  const prompt = input.prompt?.trim() ?? "";
  const audio = input.inputAudio?.trim() ?? "";
  if (!prompt && !audio) {
    return { ok: false, message: "prompt or inputAudio is required" };
  }
  const modalities =
    input.modalities && input.modalities.length > 0
      ? [...new Set(input.modalities)]
      : ["text"];

  const events: Record<string, unknown>[] = [
    buildSessionUpdate({
      ...(input.instructions !== undefined ? { instructions: input.instructions } : {}),
      modalities,
      ...(input.voice !== undefined ? { voice: input.voice } : {}),
      inputAudioFormat: "pcm16",
      outputAudioFormat: "pcm16",
      ...(input.inputAudioTranscription !== undefined
        ? { inputAudioTranscription: input.inputAudioTranscription }
        : {}),
      ...(input.turnDetection !== undefined ? { turnDetection: input.turnDetection } : {}),
    }),
  ];

  for (const item of input.history ?? []) {
    const text = item.text.trim();
    if (!text) continue;
    events.push({
      type: "conversation.item.create",
      item: {
        type: "message",
        role: item.role === "assistant" ? "assistant" : "user",
        content: [
          {
            type: item.role === "assistant" ? "text" : "input_text",
            text,
          },
        ],
      },
    });
  }

  if (audio) {
    for (const chunk of chunkBase64Pcm(audio, 4096)) {
      events.push(buildAudioAppendEvent(chunk));
    }
    if (input.turnDetection && input.turnDetection.type === "server_vad") {
      // VAD commits on silence; a short silent tail lets an uploaded clip end
      // the turn the way a live microphone would.
      const silenceMs = 700;
      const silence = new Uint8Array(
        Math.round((REALTIME_PCM_SAMPLE_RATE * silenceMs) / 1000) * 2,
      );
      for (const chunk of chunkBase64Pcm(bytesToBase64(silence), 4096)) {
        events.push(buildAudioAppendEvent(chunk));
      }
    } else {
      events.push(buildAudioCommitEvent());
      events.push(buildResponseCreateEvent());
    }
  } else {
    events.push(buildUserMessageEvent(prompt));
    events.push(buildResponseCreateEvent());
  }

  return { ok: true, events };
}

export async function driveRealtimeTurn(opts: {
  clientEvents: Record<string, unknown>[];
  send: (event: Record<string, unknown>) => void;
  subscribe: (listener: (event: RealtimeEvent) => void) => () => void;
  subscribeClose?: (listener: () => void) => () => void;
  timeoutMs?: number;
}): Promise<RealtimeTurnOutcome> {
  const started = Date.now();
  const events: RealtimeEvent[] = [];
  let ttftMs: number | null = null;

  return new Promise<RealtimeTurnOutcome>((resolve) => {
    let finished = false;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    let errorGrace: ReturnType<typeof setTimeout> | null = null;
    let unsubscribe = () => {};
    let unsubscribeClose = () => {};

    const finish = () => {
      if (finished) return;
      finished = true;
      if (timeout) clearTimeout(timeout);
      if (errorGrace) clearTimeout(errorGrace);
      unsubscribe();
      unsubscribeClose();
      resolve({
        events,
        summary: summarizeRealtimeEvents(events),
        latencyMs: Date.now() - started,
        ttftMs,
      });
    };

    const onEvent = (event: RealtimeEvent) => {
      events.push(event);
      const type = event.type ?? "";
      if (type === "response.created") {
        if (errorGrace) {
          clearTimeout(errorGrace);
          errorGrace = null;
        }
      }
      if (
        ttftMs === null &&
        (type === "response.output_text.delta" ||
          type === "response.audio_transcript.delta" ||
          type === "response.audio.delta")
      ) {
        ttftMs = Date.now() - started;
      }
      if (type === "response.done") {
        finish();
        return;
      }
      if (type === "error" && !events.some((e) => e.type === "response.created")) {
        if (!errorGrace) errorGrace = setTimeout(finish, 300);
      }
    };

    unsubscribe = opts.subscribe(onEvent);
    if (opts.subscribeClose) {
      unsubscribeClose = opts.subscribeClose(() => setTimeout(finish, 50));
    }
    timeout = setTimeout(finish, opts.timeoutMs ?? 120_000);

    try {
      for (const event of opts.clientEvents) opts.send(event);
    } catch {
      setTimeout(finish, 0);
    }
  });
}

async function driveOpenedRealtime(args: {
  opened: Awaited<ReturnType<typeof openRealtimeSession>>;
  clientEvents: Record<string, unknown>[];
  model: string;
  timeoutMs?: number;
}): Promise<RealtimeTurnResult> {
  const { opened } = args;
  if (!opened.ok) {
    let code = "realtime_error";
    let message = opened.body;
    try {
      const parsed = JSON.parse(opened.body) as { error?: { code?: string; message?: string } };
      if (parsed.error?.code) code = parsed.error.code;
      if (parsed.error?.message) message = parsed.error.message;
    } catch {
      /* non-JSON failure body */
    }
    return { ok: false, status: opened.status, error: { code, message } };
  }

  const parser = new FrameParser({ requireMask: false });
  let listener: ((event: RealtimeEvent) => void) | null = null;
  const onData = (chunk: Buffer) => {
    for (const frame of parser.push(chunk)) {
      if (frame.opcode !== OPCODE.TEXT) continue;
      const event = parseRealtimeEvent(frame.payload.toString("utf8"));
      if (event) listener?.(event);
    }
  };
  opened.frames.on("data", onData);

  const outcome = await driveRealtimeTurn({
    clientEvents: args.clientEvents,
    send: (event) => {
      opened.frames.write(
        encodeClientFrame(OPCODE.TEXT, Buffer.from(JSON.stringify(event), "utf8")),
      );
    },
    subscribe: (fn) => {
      listener = fn;
      return () => {
        listener = null;
        opened.frames.off("data", onData);
      };
    },
    ...(args.timeoutMs ? { timeoutMs: args.timeoutMs } : {}),
  });

  try {
    opened.frames.end();
    opened.frames.destroy();
  } catch {
    /* already closed */
  }

  return { ok: true, data: { ...outcome, model: args.model } };
}

export async function runAccountRealtimeTurn(args: {
  credential: { apiKey: ApiKey; user: User };
  input: RealtimeTestTurnInput;
  createAudioIo?: typeof import("./pipeline").createMediaAudioIo;
  timeoutMs?: number;
  /** Internal configured services (the AI assistant) bypass the gateway switch. */
  allowWhenGatewayDisabled?: boolean;
}): Promise<RealtimeTurnResult> {
  const built = buildTurnClientEvents(args.input);
  if (!built.ok) {
    return { ok: false, status: 400, error: { code: "bad_request", message: built.message } };
  }
  const opened = await openRealtimeSession(
    {
      headers: { "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" },
      url: `/v1/realtime?model=${encodeURIComponent(args.input.model)}`,
    },
    {
      credential: args.credential,
      ...(args.createAudioIo ? { createAudioIo: args.createAudioIo } : {}),
      ...(args.allowWhenGatewayDisabled ? { allowWhenGatewayDisabled: true } : {}),
    },
  );
  return driveOpenedRealtime({
    opened,
    clientEvents: built.events,
    model: args.input.model,
    ...(args.timeoutMs ? { timeoutMs: args.timeoutMs } : {}),
  });
}

export async function runGatewayKeyRealtimeTurn(args: {
  relayKey: string;
  input: RealtimeTestTurnInput;
  timeoutMs?: number;
  /** Internal configured services (the AI assistant) bypass the gateway switch. */
  allowWhenGatewayDisabled?: boolean;
}): Promise<RealtimeTurnResult> {
  const built = buildTurnClientEvents(args.input);
  if (!built.ok) {
    return { ok: false, status: 400, error: { code: "bad_request", message: built.message } };
  }
  const opened = await openRealtimeSession(
    {
      headers: {
        authorization: `Bearer ${args.relayKey}`,
        "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
      },
      url: `/v1/realtime?model=${encodeURIComponent(args.input.model)}`,
    },
    args.allowWhenGatewayDisabled ? { allowWhenGatewayDisabled: true } : undefined,
  );
  return driveOpenedRealtime({
    opened,
    clientEvents: built.events,
    model: args.input.model,
    ...(args.timeoutMs ? { timeoutMs: args.timeoutMs } : {}),
  });
}

export async function runUpstreamRealtimeTurn(args: {
  url: string;
  apiKey?: string | null;
  headers?: Record<string, string>;
  input: RealtimeTestTurnInput;
  timeoutMs?: number;
}): Promise<RealtimeTurnResult> {
  const base = normalizeRealtimeUrl(args.url);
  if (!base) {
    return {
      ok: false,
      status: 400,
      error: {
        code: "bad_endpoint",
        message: "WebSocket URL must be ws://, wss://, http:// or https://",
      },
    };
  }
  const built = buildTurnClientEvents(args.input);
  if (!built.ok) {
    return { ok: false, status: 400, error: { code: "bad_request", message: built.message } };
  }

  const target = new URL(base);
  target.searchParams.set("model", args.input.model);
  const headers: Record<string, string> = { ...(args.headers ?? {}) };
  const hasAuth = Object.keys(headers).some((name) => name.toLowerCase() === "authorization");
  if (args.apiKey?.trim() && !hasAuth) {
    headers.Authorization = `Bearer ${args.apiKey.trim()}`;
  }

  let listener: ((event: RealtimeEvent) => void) | null = null;
  let closeListener: (() => void) | null = null;
  let socket: Awaited<ReturnType<typeof defaultUpstreamConnector>>;
  try {
    socket = await defaultUpstreamConnector(
      target.toString(),
      { headers, protocols: [] },
      {
        onMessage: (data) => {
          const text = typeof data === "string" ? data : data.toString("utf8");
          const event = parseRealtimeEvent(text);
          if (event) listener?.(event);
        },
        onClose: () => closeListener?.(),
        onError: () => closeListener?.(),
      },
    );
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: {
        code: "upstream_error",
        message: err instanceof Error ? err.message : String(err),
      },
    };
  }

  const outcome = await driveRealtimeTurn({
    clientEvents: built.events,
    send: (event) => socket.sendText(JSON.stringify(event)),
    subscribe: (fn) => {
      listener = fn;
      return () => {
        listener = null;
      };
    },
    subscribeClose: (fn) => {
      closeListener = fn;
      return () => {
        closeListener = null;
      };
    },
    ...(args.timeoutMs ? { timeoutMs: args.timeoutMs } : {}),
  });
  try {
    socket.close();
  } catch {
    /* already closed */
  }
  return { ok: true, data: { ...outcome, model: args.input.model } };
}
