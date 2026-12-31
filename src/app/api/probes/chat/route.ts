/**
 * app/api/probes/chat/route.ts
 *
 *   POST /api/probes/chat
 *   Body: { baseUrl, apiKey, model, prompt?, parameters?, path?, stream?, extraHeaders? }
 *
 * Test an arbitrary OpenAI-compatible chat endpoint with the shape a real call
 * has, including streaming. The key is never stored: it lives in the request
 * body, goes into the outbound fetch, and is dropped when the handler returns.
 */
import { ChatProbeInputSchema } from "@/lib/api/contracts/probes";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";

export const dynamic = "force-dynamic";

function endpointFor(baseUrl: string, path?: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  const suffix = path?.trim() || "/chat/completions";
  return `${base}${suffix.startsWith("/") ? "" : "/"}${suffix}`;
}

function protocolProblem(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? null : "只支持 http / https";
  } catch {
    return "API 地址不是合法 URL";
  }
}

export const POST = defineRoute({
  auth: "user",
  handler: async ({ req }) => {
    const parsed = await readBody(req, ChatProbeInputSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "参数不合法",
    });

    const { baseUrl, apiKey, model, prompt, path, stream, parameters, extraHeaders } = parsed;
    const endpoint = endpointFor(baseUrl, path);
    const problem = protocolProblem(endpoint);
    if (problem) {
      return fail("bad_endpoint", problem, 400);
    }

    const started = Date.now();
    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          ...(extraHeaders ?? {}),
        },
        body: JSON.stringify({
          model,
          messages:
            parsed.messages && parsed.messages.length > 0
              ? parsed.messages
              : [{ role: "user", content: prompt?.trim() || "Say PONG" }],
          ...(parameters ?? {}),
          stream: Boolean(stream),
        }),
        signal: AbortSignal.timeout(120_000),
      });
    } catch (err) {
      return ok({
        endpoint,
        ok: false,
        status: 0,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return ok({
        endpoint,
        ok: false,
        status: res.status,
        latencyMs: Date.now() - started,
        error: text.slice(0, 4000),
      });
    }

    if (!stream) {
      const text = await res.text().catch(() => "");
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        /* not JSON — the caller shows the text */
      }
      return ok({
        endpoint,
        ok: true,
        status: res.status,
        latencyMs: Date.now() - started,
        json,
        text: json ? undefined : text.slice(0, 4000),
      });
    }

    if (!res.body) {
      return ok({
        endpoint,
        ok: false,
        status: res.status,
        latencyMs: Date.now() - started,
        error: "上游没有返回流",
      });
    }

    // Pass the event stream through unchanged: what the page reads is what the
    // client would read, framing and keep-alives included.
    return new Response(res.body, {
      status: 200,
      headers: {
        "Content-Type": res.headers.get("content-type") ?? "text/event-stream",
        "Cache-Control": "no-store, no-transform",
        "X-Probe-Endpoint": encodeURIComponent(endpoint),
      },
    });
  },
});