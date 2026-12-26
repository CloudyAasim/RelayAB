/**
 * app/api/assistant/voice/transcribe/route.ts
 *
 *   POST /api/assistant/voice/transcribe
 *
 * Converts one recorded utterance into text for the assistant composer. The
 * browser sends base64 PCM16 (24 kHz mono); the server wraps it in a WAV
 * container and calls the configured speech-to-text media model.
 *
 * This is plain HTTP on purpose: the former Realtime WebSocket carried the
 * same STT call behind an event protocol, which bought nothing for the
 * assistant's one-utterance-at-a-time panel.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { getAssistantSettings } from "@/lib/db/assistant";
import { consumeAssistantTurn } from "@/lib/assistant/rate-limit";
import { transcribeVoice } from "@/lib/assistant/voice";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  /** Base64 PCM16, mono 24 kHz. */
  audio: z.string().min(1).max(34_000_000),
  language: z.string().max(32).optional(),
  relayKey: z.string().max(500).optional(),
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
      {
        ok: false,
        error: { code: "bad_request", message: parsed.error.issues[0]?.message ?? "参数不合法" },
      },
      { status: 400 },
    );
  }

  const audio = parsed.data.audio.trim();
  if (!/^[A-Za-z0-9+/=\s]+$/.test(audio)) {
    return NextResponse.json(
      { ok: false, error: { code: "bad_audio", message: "音频必须是 base64 编码的 PCM16" } },
      { status: 400 },
    );
  }
  const bytes = Buffer.from(audio, "base64");
  if (bytes.length === 0) {
    return NextResponse.json(
      { ok: false, error: { code: "empty_audio", message: "录音内容为空" } },
      { status: 400 },
    );
  }
  if (bytes.length > 25 * 1024 * 1024) {
    return NextResponse.json(
      { ok: false, error: { code: "audio_too_large", message: "录音过长（上限 25MB）" } },
      { status: 413 },
    );
  }

  const settings = await getAssistantSettings(me.id);
  const outcome = await transcribeVoice({
    ctx: {
      userId: me.id,
      settings,
      ...(parsed.data.relayKey?.trim() ? { relayKey: parsed.data.relayKey.trim() } : {}),
      signal: req.signal,
    },
    audioBase64: audio,
    ...(parsed.data.language ? { language: parsed.data.language } : {}),
  });
  if (!outcome.ok) {
    return NextResponse.json({ ok: false, error: outcome.error }, { status: outcome.error.status });
  }
  return NextResponse.json({ ok: true, data: { text: outcome.text } });
}
