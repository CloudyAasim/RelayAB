/**
 * app/api/assistant/realtime/route.ts
 *
 *   POST /api/assistant/realtime
 *
 * One Realtime voice turn for the AI assistant. The browser records (or types)
 * an input, this route runs it against the user's configured Realtime target
 * (account credential, gateway relay key, or a custom upstream WebSocket) and
 * returns the transcript, answer text and PCM audio to play.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { getAssistantSettings } from "@/lib/db/assistant";
import { resolveToolCredential } from "@/lib/assistant/credentials";
import { consumeAssistantTurn } from "@/lib/assistant/rate-limit";
import { decryptSecret } from "@/lib/crypto/secrets";
import { RealtimeVoiceTurnSchema } from "@/lib/assistant/schema";
import {
  runAccountRealtimeTurn,
  runGatewayKeyRealtimeTurn,
  runUpstreamRealtimeTurn,
} from "@/lib/realtime/test-turn";

export const dynamic = "force-dynamic";

function safeDecrypt(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const plain = decryptSecret(value);
    return plain || null;
  } catch {
    return null;
  }
}

const BodySchema = z.object({
  text: z.string().max(20_000).optional(),
  /** Base64 pcm16 (24 kHz mono). */
  audio: z.string().max(40_000_000).optional(),
  instructions: z.string().max(20_000).optional(),
  model: z.string().max(200).optional(),
  voice: z.string().max(200).optional(),
  /** Prior turns, replayed so each stateless HTTP turn keeps context. */
  history: z.array(RealtimeVoiceTurnSchema).max(100).optional(),
});

export async function POST(req: Request): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }

  const rate = consumeAssistantTurn(me.id);
  if (rate.limited) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "rate_limited",
          message: `助手请求太频繁了，${rate.retryAfterSeconds} 秒后再试。`,
        },
      },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "bad_json", message: "Invalid JSON body" } },
      { status: 400 },
    );
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "bad_request", message: parsed.error.issues[0]?.message ?? "参数不合法" } },
      { status: 400 },
    );
  }
  const text = parsed.data.text?.trim() ?? "";
  const audio = parsed.data.audio?.trim() ?? "";
  if (!text && !audio) {
    return NextResponse.json(
      { ok: false, error: { code: "bad_request", message: "需要语音或文字输入" } },
      { status: 400 },
    );
  }

  const stored = await getAssistantSettings(me.id);
  const config = stored?.realtime ?? null;
  const customSystemPrompt = stored?.systemPrompt?.trim() ?? "";
  if (config && config.enabled === false) {
    return NextResponse.json(
      { ok: false, error: { code: "realtime_disabled", message: "实时语音已关闭，请在助手设置中开启。" } },
      { status: 409 },
    );
  }
  if (!config || !config.model.trim()) {
    return NextResponse.json(
      { ok: false, error: { code: "realtime_not_configured", message: "还没有配置 Realtime，请在助手设置中填写。" } },
      { status: 409 },
    );
  }

  const instructions = parsed.data.instructions?.trim() || customSystemPrompt || undefined;
  const history = (parsed.data.history ?? [])
    .map((turn) => ({
      role: turn.role,
      text: (turn.text || turn.transcript || "").trim(),
    }))
    .filter((turn) => turn.text.length > 0)
    .slice(-20);
  const input = {
    model: (parsed.data.model ?? config.model).trim(),
    ...(text ? { prompt: text } : {}),
    ...(audio ? { inputAudio: audio } : {}),
    modalities: ["audio", "text"] as Array<"audio" | "text">,
    ...(config.voice || parsed.data.voice ? { voice: parsed.data.voice ?? config.voice } : {}),
    ...(instructions ? { instructions } : {}),
    ...(history.length > 0 ? { history } : {}),
  };

  let result;
  if (config.mode === "account") {
    const credential = await resolveToolCredential({ userId: me.id, mode: "account" });
    if (credential.kind !== "account") {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "no_credential",
            message:
              credential.kind === "none" && credential.reason === "switch_off"
                ? "助手凭据已创建但没有开启，请先在助手设置里开启，或改用服务密钥模式。"
                : "还没有开启助手凭据，请先在助手设置里创建并开启，或改用服务密钥模式。",
          },
        },
        { status: 409 },
      );
    }
    result = await runAccountRealtimeTurn({
      credential: credential.account,
      input,
      allowWhenGatewayDisabled: true,
    });
  } else if (config.mode === "gateway") {
    const relayKey = safeDecrypt(config.encryptedApiKey);
    if (!relayKey) {
      return NextResponse.json(
        { ok: false, error: { code: "realtime_no_key", message: "服务密钥模式需要填写网关密钥。" } },
        { status: 409 },
      );
    }
    result = await runGatewayKeyRealtimeTurn({
      relayKey,
      input,
      allowWhenGatewayDisabled: true,
    });
  } else {
    if (!config.baseUrl) {
      return NextResponse.json(
        { ok: false, error: { code: "realtime_no_url", message: "其他服务商模式需要填写 Realtime WebSocket 地址。" } },
        { status: 409 },
      );
    }
    const apiKey = config.encryptedApiKey ? safeDecrypt(config.encryptedApiKey) : null;
    if (config.encryptedApiKey && !apiKey) {
      return NextResponse.json(
        { ok: false, error: { code: "realtime_no_key", message: "Realtime 密钥无法读取，请在助手设置中重新填写。" } },
        { status: 409 },
      );
    }
    result = await runUpstreamRealtimeTurn({
      url: config.baseUrl,
      apiKey,
      input,
    });
  }

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }

  const { summary, latencyMs, ttftMs, events } = result.data;
  return NextResponse.json({
    ok: true,
    data: {
      answer: summary.transcript || summary.outputText,
      transcript: summary.transcript,
      outputText: summary.outputText,
      inputTranscript: summary.inputTranscript,
      audioBase64: summary.audioBase64,
      audioBytes: summary.audioBytes,
      usage: summary.usage,
      status: summary.status,
      error: summary.error,
      latencyMs,
      ttftMs,
      events,
    },
  });
}
