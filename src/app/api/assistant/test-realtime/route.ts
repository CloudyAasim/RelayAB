/**
 * app/api/assistant/test-realtime/route.ts
 *
 *   POST /api/assistant/test-realtime
 *
 * The Realtime test tab's account path. There is no plaintext key for the
 * account credential by design, so the turn runs in-process through the same
 * bridge and session the WebSocket endpoint uses.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { resolveToolCredential } from "@/lib/assistant/credentials";
import { consumeAssistantTurn } from "@/lib/assistant/rate-limit";
import { runAccountRealtimeTurn } from "@/lib/realtime/test-turn";
import { RealtimeVoiceTurnSchema } from "@/lib/assistant/schema";

export const dynamic = "force-dynamic";

const TurnDetectionSchema = z
  .object({
    type: z.literal("server_vad"),
    threshold: z.number().min(0).max(1).optional(),
    prefixPaddingMs: z.number().int().min(0).max(10_000).optional(),
    silenceDurationMs: z.number().int().min(0).max(10_000).optional(),
    createResponse: z.boolean().optional(),
    interruptResponse: z.boolean().optional(),
  })
  .strict();

const BodySchema = z.object({
  model: z.string().min(1).max(200),
  prompt: z.string().max(20_000).optional(),
  instructions: z.string().max(20_000).optional(),
  modalities: z.array(z.enum(["text", "audio"])).min(1).max(2).optional(),
  voice: z.string().max(200).nullable().optional(),
  inputAudio: z.string().max(40_000_000).nullable().optional(),
  turnDetection: TurnDetectionSchema.nullable().optional(),
  inputAudioTranscription: z
    .object({
      model: z.string().max(200).optional(),
      language: z.string().max(32).optional(),
    })
    .nullable()
    .optional(),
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

  const credential = await resolveToolCredential({ userId: me.id, mode: "account" });
  if (credential.kind !== "account") {
    const reason = credential.kind === "none" ? credential.reason : "no_credential";
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "no_credential",
          message:
            reason === "switch_off"
              ? "助手凭据已创建但没有开启。请在助手设置里打开开关，或改用「服务密钥」。"
              : "还没有开启助手凭据。请先在助手设置里创建并开启，或改用「服务密钥」。",
        },
      },
      { status: 409 },
    );
  }

  const result = await runAccountRealtimeTurn({
    credential: credential.account,
    input: parsed.data,
  });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, data: result.data });
}
