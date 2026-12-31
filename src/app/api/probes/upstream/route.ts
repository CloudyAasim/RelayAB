/**
 * app/api/probes/upstream/route.ts
 *
 *   POST /api/probes/upstream
 *   Body: { baseUrl, apiKey, model?, prompt?, mode?: "list" | "chat" }
 *
 * Test an arbitrary OpenAI-compatible endpoint with a key the browser supplies
 * for this one call.
 *
 * **The key is never written anywhere.** It is not stored in the database, not
 * logged, and not echoed back — it lives in the request body and in the
 * outbound fetch, and is dropped when the handler returns.
 */
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { ProbeTargetSchema } from "@/lib/api/contracts/probes";
import { probeUpstream } from "@/lib/assistant/client";

export const dynamic = "force-dynamic";

function normalizeBase(base: string): string {
  return base.trim().replace(/\/+$/, "");
}

export const POST = defineRoute({
  auth: "user",
  handler: async ({ req }) => {
    const parsed = await readBody(req, ProbeTargetSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "参数不合法",
    });

    const { baseUrl, apiKey, model, prompt, mode, extraHeaders } = parsed;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      ...(extraHeaders ?? {}),
    };

    if (mode === "chat") {
      if (!model) {
        return fail("bad_request", "要测试对话，请先填写模型名", 400);
      }
      const started = Date.now();
      try {
        const res = await fetch(`${normalizeBase(baseUrl)}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model,
            messages: [
              {
                role: "user",
                content: prompt?.trim() || "用一句话介绍你自己。",
              },
            ],
            max_tokens: 256,
            stream: false,
          }),
          signal: AbortSignal.timeout(90_000),
        });
        const latencyMs = Date.now() - started;
        const text = await res.text();

        if (!res.ok) {
          return ok({
            mode,
            ok: false,
            httpStatus: res.status,
            latencyMs,
            response: text.slice(0, 2000),
          });
        }

        let answer = "";
        let finishReason: string | null = null;
        let totalTokens: number | null = null;
        try {
          const parsedBody = JSON.parse(text) as {
            choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
            usage?: { total_tokens?: number };
          };
          answer = parsedBody.choices?.[0]?.message?.content ?? "";
          finishReason = parsedBody.choices?.[0]?.finish_reason ?? null;
          totalTokens = parsedBody.usage?.total_tokens ?? null;
        } catch {
          answer = text.slice(0, 2000);
        }

        return ok({
          mode,
          ok: true,
          httpStatus: res.status,
          latencyMs,
          finishReason,
          totalTokens,
          answer,
        });
      } catch (err) {
        return ok({
          mode,
          ok: false,
          httpStatus: 0,
          latencyMs: Date.now() - started,
          response: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const probe = await probeUpstream({
      baseUrl,
      apiKey,
      ...(extraHeaders ? { extraHeaders } : {}),
    });
    return ok({ mode, ...probe });
  },
});