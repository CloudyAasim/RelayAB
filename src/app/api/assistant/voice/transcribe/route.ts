/**
 * app/api/assistant/voice/transcribe/route.ts
 *
 *   POST /api/assistant/voice/transcribe
 *
 * Converts one recorded utterance into text. The browser sends base64 PCM16
 * (24 kHz mono); the server wraps it in WAV and calls the configured STT model.
 */
import { AssistantVoiceTranscribeInputSchema } from "@/lib/api/contracts/assistant";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { getAssistantSettings } from "@/lib/db/assistant";
import { consumeAssistantTurn } from "@/lib/assistant/rate-limit";
import { transcribeVoice } from "@/lib/assistant/voice";

export const dynamic = "force-dynamic";

export const POST = defineRoute({
  auth: "user",
  handler: async ({ req, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);

    const rate = consumeAssistantTurn(me.id);
    if (rate.limited) {
      const limited = fail(
        "rate_limited",
        `助手请求太频繁了，${rate.retryAfterSeconds} 秒后再试。`,
        429,
      );
      limited.headers.set("Retry-After", String(rate.retryAfterSeconds));
      return limited;
    }

    const parsed = await readBody(req, AssistantVoiceTranscribeInputSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "参数不合法",
    });

    const audio = parsed.audio.trim();
    if (!/^[A-Za-z0-9+/=\s]+$/.test(audio)) {
      return fail("bad_audio", "音频必须是 base64 编码的 PCM16", 400);
    }
    const bytes = Buffer.from(audio, "base64");
    if (bytes.length === 0) {
      return fail("empty_audio", "录音内容为空", 400);
    }
    if (bytes.length > 25 * 1024 * 1024) {
      return fail("audio_too_large", "录音过长（上限 25MB）", 413);
    }

    const settings = await getAssistantSettings(me.id);
    const outcome = await transcribeVoice({
      ctx: {
        userId: me.id,
        settings,
        ...(parsed.relayKey?.trim() ? { relayKey: parsed.relayKey.trim() } : {}),
        signal: req.signal,
      },
      audioBase64: audio,
      ...(parsed.language ? { language: parsed.language } : {}),
    });
    if (!outcome.ok) {
      return fail(outcome.error.code, outcome.error.message, outcome.error.status);
    }
    return ok({ text: outcome.text });
  },
});