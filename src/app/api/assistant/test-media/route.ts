/**
 * app/api/assistant/test-media/route.ts
 *
 *   POST /api/assistant/test-media → { capability, model, prompt?, size?,
 *                                      duration?, ratio?, voice? }
 *   POST /api/assistant/test-media → multipart, for audio.stt only
 *                                      (model, file, language?)
 *
 * The media test page's account path. Same shape as the key path, which the
 * browser takes by calling the public route with a pasted bearer token; there
 * is no such token here by design, so the call has to happen server-side
 * against the caller's own credential.
 *
 * **Two content types, one endpoint.** Speech recognition is the one capability
 * that carries a file, so it arrives as multipart — which is also what the
 * public route takes, so the same `fileToDataUrl` → spec mapping decides what
 * it means. The other three are pure JSON.
 *
 * Speech recognition used to be refused here outright, with the panel telling
 * the user so. That was honest but it left the only capability that most needs
 * testing unable to spend the credential the user had just switched on.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { resolveToolCredential, type ResolvedCredential } from "@/lib/assistant/credentials";
import { consumeAssistantTurn } from "@/lib/assistant/rate-limit";
import {
  executeMediaRequest,
  audioDelivery,
  fileToDataUrl,
  resultItems,
  type MediaExecutionOutcome,
  type MediaExecutionSuccess,
  type MediaRequestInput,
} from "@/lib/media/handler";
import type { MediaCapability } from "@/lib/media/spec";
import { buildMediaTestPayload } from "@/lib/media/test-result";
import { MAX_AUDIO_UPLOAD_BYTES } from "@/lib/protocol/limits";
import { respondWithHeartbeat } from "@/lib/http/heartbeat";

export const dynamic = "force-dynamic";

/** Matches the public transcriptions route, so one file works on both paths. */
const MAX_AUDIO_BYTES = MAX_AUDIO_UPLOAD_BYTES;

const BodySchema = z.object({
  // `audio.stt` is in the enum because the multipart branch has to describe
  // itself the same way, and a second shape for one capability is a second set
  // of rules to keep in step. It is refused below unless a file actually came
  // with it — a JSON transcription has nothing to transcribe.
  capability: z.enum(["image.generate", "video.generate", "audio.tts", "audio.stt", "audio.translate", "music.generate"]),
  model: z.string().min(1).max(200),
  prompt: z.string().max(8000).optional(),
  size: z.string().max(32).optional(),
  duration: z.number().positive().max(60).optional(),
  ratio: z.string().max(32).optional(),
  voice: z.string().max(200).optional(),
  // The rate multiplier the vendor applies. Bounded by the widest range among
  // the shipped TTS specs (OpenAI 0.25–4); MiniMax narrows to 0.5–2 itself.
  // A string here would be silently dropped by the spec's `$.speed` lookup, so
  // it is refused up front rather than synthesised at the wrong rate.
  speed: z.number().min(0.25).max(4).optional(),
  /** Free-form fields merged into the spec's `extra` slot (negative_prompt, seed, …). */
  extra: z.record(z.string(), z.unknown()).optional(),
});

/** The fields a multipart transcription carries, read the way the public route reads them. */
interface SttUpload {
  model: string;
  audio: string;
  filename: string;
  language?: string;
  prompt?: string;
  capability: "audio.stt" | "audio.translate";
}

function badRequest(message: string, code = "bad_request"): NextResponse {
  return NextResponse.json({ ok: false, error: { code, message } }, { status: 400 });
}

/**
 * Read a transcription upload.
 *
 * Returns the refusal as a value rather than throwing, so the caller has one
 * place to turn it into a response and cannot forget the empty-file case.
 */
async function readSttUpload(req: Request): Promise<
  { ok: true; upload: SttUpload } | { ok: false; response: NextResponse }
> {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return { ok: false, response: badRequest("Invalid multipart body", "bad_json") };
  }

  const model = form.get("model");
  if (typeof model !== "string" || !model.trim() || model.length > 200) {
    return { ok: false, response: badRequest("model 不合法") };
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, response: badRequest("需要一个音频文件", "invalid_request") };
  }
  if (file.size > MAX_AUDIO_BYTES) {
    return { ok: false, response: badRequest("音频文件超过 25MB 上限", "invalid_request") };
  }

  const language = form.get("language");
  const prompt = form.get("prompt");
  const capabilityField = form.get("capability");
  return {
    ok: true,
    upload: {
      model: model.trim(),
      audio: await fileToDataUrl(file),
      filename: file.name,
      ...(typeof language === "string" && language ? { language } : {}),
      ...(typeof prompt === "string" && prompt ? { prompt } : {}),
      capability:
        capabilityField === "audio.translate" ? "audio.translate" : "audio.stt",
    },
  };
}

function mediaErrorResponse(outcome: { error: { status: number; code: string; message: string } }): NextResponse {
  return NextResponse.json(
    { ok: false, error: { code: outcome.error.code, message: outcome.error.message } },
    { status: outcome.error.status },
  );
}

export async function POST(req: Request): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }

  // A media test is a real, charged call, so it shares the chat budget rather
  // than being a way around it.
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

  const isMultipart = (req.headers.get("content-type") ?? "").includes("multipart/form-data");

  let body: unknown;
  let stt: SttUpload | null = null;
  if (isMultipart) {
    const read = await readSttUpload(req);
    if (!read.ok) return read.response;
    stt = read.upload;
    body = { capability: stt.capability, model: stt.model };
  } else {
    try {
      body = await req.json();
    } catch {
      return badRequest("Invalid JSON body", "bad_json");
    }
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return badRequest("参数不合法");
  }

  const { capability, model } = parsed.data;
  // A transcription that arrived as JSON has no file with it, so there is
  // nothing to transcribe. Said plainly, rather than forwarded upstream as a
  // request that is certain to fail.
  if ((capability === "audio.stt" || capability === "audio.translate") && !stt) {
    return badRequest("语音转写/翻译需要上传音频文件，请用 multipart 提交。", "invalid_request");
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
              ? "助手凭据已创建但没有开启。请在设置里打开开关，或改用「自己配置的密钥」。"
              : "还没有开启助手凭据。请先创建并开启，或改用「自己配置的密钥」。",
        },
      },
      { status: 409 },
    );
  }

  // Reaching here without a file means the capability is one of the JSON
  // ones — the audio.stt/audio.translate-without-a-file case was refused above.
  const jsonCapability = capability as
    | "image.generate"
    | "video.generate"
    | "audio.tts"
    | "music.generate";

  const started = Date.now();
  /**
   * No route-level deadline.
   *
   * The spec's own `limits.timeoutMs` is the deadline (enforced in
   * `executeMediaRequest`), and the client hanging up is the other end of it.
   * A fixed number here would be the same mistake this file had on 2026-11-13:
   * a route that aborts at 240s while the spec it is running was allowed 300s.
   */
  const work = (async () => {
    const outcome = stt
      ? await executeMediaRequest({
          capability: "audio.stt",
          input: {
            model,
            // The same slot and the same data URL the public route uses, so a
            // spec resolves this identically whether it was reached with a
            // bearer token or with the account credential.
            image: stt.audio,
            extra: { audio: stt.audio, filename: stt.filename, ...(stt.language ? { language: stt.language } : {}) },
          },
          apiKey: credential.account.apiKey,
          user: credential.account.user,
          signal: req.signal,
        })
      : await runJsonMedia(jsonCapability, parsed.data, credential, req.signal);
    const ms = Date.now() - started;

    if (!outcome.ok) return mediaErrorResponse(outcome);
    if (stt) {
      return NextResponse.json({
        ok: true,
        data: buildMediaTestPayload(outcome.value.result.items, {
          ms,
          text: outcome.value.result.text ?? "",
          ...(outcome.value.result.taskId ? { id: outcome.value.result.taskId } : {}),
        }),
      });
    }
    return respondToMedia(jsonCapability, outcome, ms);
  })();

  // Text-to-speech answers with bytes; whitespace in front of an MP3 would be
  // corruption, not a keep-alive. It is also the fastest capability here.
  return jsonCapability === "audio.tts" ? work : respondWithHeartbeat(work);
}

/** The three JSON capabilities, which differ only in what they are asked for. */
async function runJsonMedia(
  capability: "image.generate" | "video.generate" | "audio.tts" | "music.generate",
  data: z.infer<typeof BodySchema>,
  credential: Extract<ResolvedCredential, { kind: "account" }>,
  signal: AbortSignal,
): Promise<MediaExecutionOutcome> {  const prompt = data.prompt?.trim() ?? "";
  if (!prompt) {
    return {
      ok: false,
      error: { status: 400, code: "invalid_request", message: "prompt 不能为空" },
    };
  }

  const input: MediaRequestInput = {
    model: data.model,
    prompt,
    /**
     * One artifact, exactly like the key path.
     *
     * The tester's key path sends `n: 1` to the public routes, and those forward
     * it; this path did not, so a spec whose request maps `n` read nothing. The
     * two credentials must ask the vendor the same question or the comparison
     * they exist for is between two different requests.
     */
    n: 1,
    // **And** the capability's own text field, where it has one. Text-to-speech
    // is that capability: `MINIMAX_TTS_SPEC` reads `$.input`, the public
    // `/v1/audio/speech` route sends `input`, and this route sent only `prompt`
    // — so a TTS test through the assistant account went upstream with no `text`
    // at all and came back `invalid params, binding: expr_path=text, cause=
    // missing required parameter`. The two paths were calling the same engine
    // with the same spec and disagreeing about the name of the field holding
    // the sentence.
    ...(capability === "audio.tts" ? { input: prompt } : {}),
    ...(capability === "audio.tts" && data.speed !== undefined ? { speed: data.speed } : {}),
    ...(data.size ? { size: data.size } : {}),
    // The vendor-mandated extras are carried through as the routes do, so the
    // same spec decides what they mean rather than this route guessing.
    extra: { ...(data.extra ?? {}), ...data },
  };
  return executeMediaRequest({
    capability: capability as MediaCapability,
    input,
    apiKey: credential.account.apiKey,
    user: credential.account.user,
    signal,
  });
}

/** The three JSON capabilities, which differ only in how the result is shaped. */
async function respondToMedia(
  capability: "image.generate" | "video.generate" | "audio.tts" | "music.generate",
  outcome: { value: MediaExecutionSuccess },
  ms: number,
): Promise<Response> {
  if (capability === "audio.tts") {
    /**
     * The same helper `/v1/audio/speech` uses, and for the same reason.
     *
     * This used to read `outcome.value.result.binary` directly, which is only
     * set when a spec declares `responseMode: "binary"`. `MINIMAX_TTS_SPEC` has
     * no such mode — it maps the audio to a base64 item — so the engine ran,
     * the upstream answered, and this route reported `no_audio` over a result
     * that carried the audio the whole time. Two paths into the same engine,
     * disagreeing about where audio lives.
     */
    const delivery = audioDelivery(outcome.value.result);
    if (!delivery || delivery.kind !== "bytes") {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "no_audio",
            message: "上游没有返回音频（该协议的响应映射里没取到可用的音频）",
          },
        },
        { status: 502 },
      );
    }
    const bytes = delivery.bytes;
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": delivery.contentType,
        "Content-Length": String(bytes.byteLength),
        "X-Relay-Ms": String(ms),
        "X-Relay-Via": "account",
      },
    });
  }

  const items = await resultItems(outcome.value.result);
  return NextResponse.json({
    ok: true,
    // The same payload builder the speech path uses, so the page reads one shape
    // whichever capability asked. It used to answer `{ urls, b64 }` — a count of
    // the base64 artifacts instead of the artifacts — and the page, which reads
    // the public OpenAI shape, found neither.
    data: buildMediaTestPayload(items, { ms }),
  });
}
