/**
 * app/api/assistant/test-model/route.ts
 *
 *   POST /api/assistant/test-model  → { model, prompt? }
 *
 * The model test page's account path. On the key path the browser calls the
 * gateway itself with a pasted bearer token; there is no such token on the
 * account path — by design there is no plaintext to paste — so the call has to
 * happen here, on the server, against the caller's own credential.
 *
 * The work itself is `proxyChatCompletion`, the same function
 * `/v1/chat/completions` calls, so the result really does answer "does this
 * model work" rather than "did a different code path work".
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { resolveToolCredential } from "@/lib/assistant/credentials";
import { consumeAssistantTurn } from "@/lib/assistant/rate-limit";
import { proxyChatCompletion } from "@/lib/proxy/chat";
import { findOpenAIProvidersForModel, findProvidersForModel } from "@/lib/db/providers";
import { findAccessibleLocalPlanForModel } from "@/lib/plans/access";
import { applyParameterPolicy } from "@/lib/protocol/parameter-policy";
import { readTextSpecs, specForSurface } from "@/lib/protocol/text-specs";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  model: z.string().min(1).max(200),
  prompt: z.string().max(2000).optional(),
  /**
   * The request parameters to try, verbatim.
   *
   * Free-form rather than a fixed list, for the reason the proxy is: a tester
   * that only offers the parameters this build knows about cannot answer "does
   * this vendor accept `reasoning_effort`", which is the question a tester
   * exists to ask. Anything here is put in the body and the vendor decides.
   */
  parameters: z.record(z.string(), z.unknown()).optional(),
  maxTokens: z.number().int().positive().max(100_000).optional(),
  /** Read the answer as an SSE stream instead of one buffered JSON response. */
  stream: z.boolean().optional(),
  /**
   * The conversation to send, when the page is testing a multi-turn chat.
   *
   * `prompt` stays as the single-turn shorthand; `messages` wins when both are
   * present. Roles are the OpenAI ones, and the array is capped so one test
   * cannot become an unbounded payload.
   */
  messages: z
    .array(
      z.object({
        role: z.enum(["system", "user", "assistant", "tool"]),
        content: z.string().max(20_000),
        name: z.string().max(200).optional(),
        tool_call_id: z.string().max(200).optional(),
      }),
    )
    .max(50)
    .optional(),
});

/**
 * What the provider's protocol did to the parameters, before the call.
 *
 * Returned so the page can say "you asked for low, the operator forces high"
 * rather than leaving the operator to wonder why the answer is wrong. It is
 * computed from the same helper the proxy uses, so it cannot disagree with it.
 */
/**
 * Which rule governs this test, and what it did to the parameters.
 *
 * The test goes out through `proxyChatCompletion`, so the surface is
 * `openai-chat` and only that surface's rule applies. This used to call
 * `readTextSpec`, the single-document reader, which folds a list down to one
 * entry — whichever came first. On a provider configured for both Chat
 * Completions and Responses, the tester explained the answer with the *other*
 * interface's rule, reporting drops and clamps that had not happened.
 */

/**
 * Add the tester's default output cap only when the request did not already
 * choose one. Overwriting an explicit `max_tokens` / `max_completion_tokens`
 * with the default made the panel report a value the caller never asked for.
 */
function withDefaultMaxTokens(
  parameters: Record<string, unknown>,
  maxTokens: number,
): Record<string, unknown> {
  if (parameters.max_tokens !== undefined || parameters.max_completion_tokens !== undefined) {
    return { ...parameters };
  }
  return { ...parameters, max_tokens: maxTokens };
}

async function explainParameters(
  model: string,
  parameters: Record<string, unknown>,
  maxTokens: number,
  owner: Parameters<typeof findAccessibleLocalPlanForModel>[0],
): Promise<{
  applied: Record<string, unknown>;
  decisions: Array<{ name: string; action: string; note?: string }>;
  governedBy: string | null;
  /** Why there is no rule to report, when there is no provider to report on. */
  unavailable?: { reason: "no_provider" | "anthropic_only"; providers: string[] };
}> {
  // The test goes out through `proxyChatCompletion`, so it is the OpenAI-facing
  // providers that can serve it — not any provider that happens to map the
  // model. A row that only has its Anthropic side on maps the model too, and
  // this used to pick that one: the panel then explained the request with the
  // `openai-chat` rule of a provider that cannot answer it, and the call failed
  // for a reason the panel had just contradicted.
  const openai = await findOpenAIProvidersForModel(model);
  if (openai.length === 0) {
    // A local plan's public model name has no provider mapping of its own:
    // the plan pool picks one per request, and its parameter policy is
    // applied inside the proxy. There is no single provider rule to explain
    // before the call, which is not the same as the model being unavailable.
    if (await findAccessibleLocalPlanForModel(owner, model)) {
      return {
        applied: withDefaultMaxTokens(parameters, maxTokens),
        decisions: [],
        governedBy: null,
      };
    }
    const all = await findProvidersForModel(model);
    return {
      applied: withDefaultMaxTokens(parameters, maxTokens),
      decisions: [],
      governedBy: null,
      unavailable: {
        reason: all.length > 0 ? "anthropic_only" : "no_provider",
        providers: all.map((p) => p.name),
      },
    };
  }

  const provider = openai[0];
  const spec = specForSurface(readTextSpecs(provider), "openai-chat");
  const { body, decisions } = applyParameterPolicy(
    withDefaultMaxTokens(parameters, maxTokens),
    spec ?? undefined,
  );
  return {
    applied: body,
    decisions: decisions.map((d) => ({ name: d.name, action: d.action, note: d.note })),
    governedBy: spec ? spec.protocol : null,
  };
}

export async function POST(req: Request): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }

  // Shares the assistant's budget on purpose: a test is a real call against a
  // real quota, and leaving it unmetered would be a hole straight past the
  // limiter that protects the chat endpoint.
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
      { ok: false, error: { code: "bad_request", message: "model 不能为空" } },
      { status: 400 },
    );
  }

  // Key mode is deliberately not accepted here. The page sends the browser-side
  // request itself in that mode, so answering it here would be a second way to
  // spend a credential with different rules.
  const credential = await resolveToolCredential({ userId: me.id, mode: "account" });
  if (credential.kind !== "account") {
    // `mode: "account"` with no pasted key can only come back as `none`, but
    // the union is checked rather than assumed so a future change cannot turn
    // a wrong-credential case into a crash here.
    const reason = credential.kind === "none" ? credential.reason : "no_credential";
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "no_credential",
          message:
            reason === "switch_off"
              ? "助手凭据已创建但没有开启。请在助手设置里打开开关，或改用「自己配置的密钥」。"
              : "还没有开启助手凭据。请先在助手设置里创建并开启，或改用「自己配置的密钥」。",
        },
      },
      { status: 409 },
    );
  }

  const started = Date.now();
  const maxTokens = parsed.data.maxTokens ?? 200;
  const asked = parsed.data.parameters ?? {};

  // What the operator's protocol does to the parameters, shown before the call
  // and independent of it: a tester that silently gets a different answer from
  // the one it asked for is the exact failure this panel exists to prevent.
  const explained = await explainParameters(
    parsed.data.model,
    asked,
    maxTokens,
    credential.account.user,
  );

  // Nothing on the OpenAI side can serve this model, so the call would fail for
  // a reason the panel had just described. Say which providers do map it and
  // where they do serve it, instead.
  if (explained.unavailable) {
    const { reason, providers } = explained.unavailable;
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "no_openai_provider",
          message:
            reason === "anthropic_only"
              ? `模型 ${parsed.data.model} 只被 Anthropic 侧的服务商映射（${providers.join("、")}），本测试走的是 /v1/chat/completions。要测它，请在接口路由里让 Chat 那一行也被服务。`
              : `没有任何已启用的服务商映射这个模型（${parsed.data.model}）。`,
        },
        data: { reason, providers },
      },
      { status: 409 },
    );
  }

  const wantsStream = parsed.data.stream === true;
  const messages =
    parsed.data.messages && parsed.data.messages.length > 0
      ? parsed.data.messages
      : [
          {
            role: "user" as const,
            content:
              parsed.data.prompt && parsed.data.prompt.trim()
                ? parsed.data.prompt
                : "用一句话介绍你自己。",
          },
        ];
  const result = await proxyChatCompletion({
    req: {
      ...explained.applied,
      model: parsed.data.model,
      messages,
      stream: wantsStream,
    } as never,
    apiKey: credential.account.apiKey,
    user: credential.account.user,
    signal: AbortSignal.timeout(90_000),
  });
  const latencyMs = Date.now() - started;

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: { code: result.error?.code ?? "upstream_error", message: result.error?.message ?? "上游调用失败" },
        data: { httpStatus: result.status, latencyMs },
      },
      { status: result.status >= 400 ? result.status : 502 },
    );
  }

  const meta = {
    type: "meta" as const,
    via: "account" as const,
    httpStatus: result.status,
    // The parameters, before and after, so a tester can see the difference
    // the operator's protocol made rather than inferring it from the answer.
    // `governedBy` names the rule that decided: a provider can carry one per
    // interface, and without this the panel cannot say which one it is showing.
    parametersAsked: asked,
    parametersSent: explained.applied,
    parameterDecisions: explained.decisions,
    governedBy: explained.governedBy,
  };

  if (wantsStream && result.body) {
    const upstream = result.body;
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode(`event: meta\ndata: ${JSON.stringify(meta)}\n\n`));
        const reader = upstream.getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) {
              controller.close();
              return;
            }
            if (value) controller.enqueue(value);
          }
        } catch (err) {
          controller.error(err);
        }
      },
    });
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  }

  const data = result.data as {
    choices?: Array<{
      message?: {
        content?: string;
        reasoning_content?: string;
        reasoning?: string;
        tool_calls?: unknown[];
      };
      finish_reason?: string;
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
  };
  return NextResponse.json({
    ok: true,
    data: {
      ...meta,
      latencyMs,
      finishReason: data.choices?.[0]?.finish_reason ?? null,
      totalTokens: data.usage?.total_tokens ?? null,
      usage: data.usage ?? null,
      answer: (data.choices?.[0]?.message?.content ?? "").slice(0, 20_000),
      reasoning:
        data.choices?.[0]?.message?.reasoning_content ??
        data.choices?.[0]?.message?.reasoning ??
        null,
      toolCalls: data.choices?.[0]?.message?.tool_calls ?? null,
      parametersAsked: asked,
      parametersSent: explained.applied,
      parameterDecisions: explained.decisions,
      governedBy: explained.governedBy,
    },
  });
}
