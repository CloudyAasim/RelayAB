/**
 * app/api/assistant/voice/speak/route.ts
 *
 *   POST /api/assistant/voice/speak
 *
 * Text-to-speech for one assistant answer. Returns 24 kHz mono PCM16 as base64.
 */
import { AssistantVoiceSpeakInputSchema } from "@/lib/api/contracts/assistant";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { getAssistantSettings } from "@/lib/db/assistant";
import { consumeAssistantTurn } from "@/lib/assistant/rate-limit";
import { synthesizeVoice } from "@/lib/assistant/voice";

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

    const parsed = await readBody(req, AssistantVoiceSpeakInputSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "参数不合法",
    });

    const settings = await getAssistantSettings(me.id);
    const outcome = await synthesizeVoice({
      ctx: {
        userId: me.id,
        settings,
        ...(parsed.relayKey?.trim() ? { relayKey: parsed.relayKey.trim() } : {}),
        signal: req.signal,
      },
      text: parsed.text,
      ...(parsed.voice !== undefined ? { voice: parsed.voice } : {}),
    });
    if (!outcome.ok) {
      return fail(outcome.error.code, outcome.error.message, outcome.error.status);
    }
    return ok({
      audioBase64: outcome.audioBase64,
      contentType: outcome.contentType,
    });
  },
});