/**
 * app/api/assistant/voice/speak/route.ts
 *
 *   POST /api/assistant/voice/speak
 *
 * Text-to-speech for one assistant answer. Returns 24 kHz mono PCM16 as
 * base64 so the browser can play it on the AudioContext unlocked when the
 * microphone button was pressed (iOS refuses playback on a context created
 * after an awaited response).
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { getAssistantSettings } from "@/lib/db/assistant";
import { consumeAssistantTurn } from "@/lib/assistant/rate-limit";
import { synthesizeVoice } from "@/lib/assistant/voice";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  text: z.string().trim().min(1).max(20_000),
  voice: z.string().max(200).nullable().optional(),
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

  const settings = await getAssistantSettings(me.id);
  const outcome = await synthesizeVoice({
    ctx: {
      userId: me.id,
      settings,
      ...(parsed.data.relayKey?.trim() ? { relayKey: parsed.data.relayKey.trim() } : {}),
      signal: req.signal,
    },
    text: parsed.data.text,
    ...(parsed.data.voice !== undefined ? { voice: parsed.data.voice } : {}),
  });
  if (!outcome.ok) {
    return NextResponse.json({ ok: false, error: outcome.error }, { status: outcome.error.status });
  }
  return NextResponse.json({
    ok: true,
    data: { audioBase64: outcome.audioBase64, contentType: outcome.contentType },
  });
}
