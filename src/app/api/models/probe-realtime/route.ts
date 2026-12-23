/**
 * app/api/models/probe-realtime/route.ts
 *
 *   POST /api/models/probe-realtime
 *   Body: { url, apiKey?, headers?, model, prompt?, instructions?, modalities?,
 *           voice?, inputAudio?, turnDetection?, inputAudioTranscription? }
 *
 * The Realtime test tab's "other provider" path: connect to an arbitrary
 * OpenAI-compatible Realtime WebSocket from the server (browsers cannot set
 * the Authorization header on a WebSocket) and run one turn. The key is used
 * for this request only and never stored.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { normalizeRealtimeUrl } from "@/lib/realtime/url";
import { runUpstreamRealtimeTurn } from "@/lib/realtime/test-turn";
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
  url: z.string().min(1).max(1000),
  apiKey: z.string().max(500).optional(),
  headers: z.record(z.string(), z.string()).optional(),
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

function cleanHeaders(raw: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  let count = 0;
  for (const [name, value] of Object.entries(raw)) {
    if (count >= 30) break;
    if (!name.trim() || /[\r\n]/.test(name) || /[\r\n]/.test(value)) continue;
    out[name.trim()] = value;
    count++;
  }
  return out;
}

export async function POST(req: Request): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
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

  if (!normalizeRealtimeUrl(parsed.data.url)) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "bad_endpoint",
          message: "WebSocket URL must be ws://, wss://, http:// or https://",
        },
      },
      { status: 400 },
    );
  }

  const { url, apiKey, headers, ...input } = parsed.data;
  const result = await runUpstreamRealtimeTurn({
    url,
    apiKey,
    headers: cleanHeaders(headers),
    input,
  });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true, data: result.data });
}
