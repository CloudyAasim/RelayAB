/**
 * app/api/probes/search/route.ts
 *
 *   POST /api/probes/search
 *   Body: { kind, baseUrl, apiKey?, query, limit? } plus the kind's own options.
 *
 * Ask one search backend of an arbitrary vendor the way its documented API is
 * asked. The key is never stored; it goes only into the outbound request.
 */
import { SearchProbeInputSchema, type SearchProbeInput, type SearchProbeKind } from "@/lib/api/contracts/probes";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";

export const dynamic = "force-dynamic";

function endpointFor(kind: SearchProbeKind, baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  return kind === "searxng" ? `${base}/search` : base;
}

function protocolProblem(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? null : "只支持 http / https";
  } catch {
    return "搜索地址不是合法 URL";
  }
}

function build(input: SearchProbeInput): { url: string; init: RequestInit } {
  const { kind, query } = input;
  const key = input.apiKey?.trim() || "";
  const max = input.limit ?? 5;
  const headers: Record<string, string> = {};

  if (kind === "searxng") {
    if (key) headers.Authorization = `Bearer ${key}`;
    const url = new URL(endpointFor(kind, input.baseUrl));
    url.searchParams.set("q", query);
    url.searchParams.set("format", "json");
    if (input.language) url.searchParams.set("language", input.language);
    if (input.safesearch) url.searchParams.set("safesearch", input.safesearch);
    if (input.timeRange) url.searchParams.set("time_range", input.timeRange);
    if (input.categories) url.searchParams.set("categories", input.categories);
    if (input.pageno) url.searchParams.set("pageno", String(input.pageno));
    return { url: url.toString(), init: { method: "GET", headers } };
  }

  if (kind === "tavily") {
    if (key) headers.Authorization = `Bearer ${key}`;
    return {
      url: endpointFor(kind, input.baseUrl),
      init: {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: key,
          query,
          max_results: max,
          ...(input.searchDepth ? { search_depth: input.searchDepth } : {}),
          ...(input.topic ? { topic: input.topic } : {}),
          ...(input.includeAnswer ? { include_answer: true } : {}),
          ...(input.includeRawContent ? { include_raw_content: true } : {}),
          ...(input.days ? { days: input.days } : {}),
          ...(input.country ? { country: input.country } : {}),
        }),
      },
    };
  }

  if (kind === "brave") {
    if (key) headers["X-Subscription-Token"] = key;
    const url = new URL(endpointFor(kind, input.baseUrl));
    url.searchParams.set("q", query);
    url.searchParams.set("count", String(max));
    if (input.country) url.searchParams.set("country", input.country);
    if (input.language) url.searchParams.set("search_lang", input.language);
    if (input.safesearch) url.searchParams.set("safesearch", input.safesearch);
    if (input.freshness) url.searchParams.set("freshness", input.freshness);
    if (input.extraSnippets) url.searchParams.set("extra_snippets", "true");
    if (input.offset) url.searchParams.set("offset", String(input.offset));
    return { url: url.toString(), init: { method: "GET", headers } };
  }

  if (key) headers.Authorization = `Bearer ${key}`;
  return {
    url: endpointFor(kind, input.baseUrl),
    init: {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ query, limit: max }),
    },
  };
}

export const POST = defineRoute({
  auth: "user",
  handler: async ({ req }) => {
    const input = await readBody(req, SearchProbeInputSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "参数不合法",
    });

    const endpoint = endpointFor(input.kind, input.baseUrl);
    const problem = protocolProblem(endpoint);
    if (problem) {
      return fail("bad_endpoint", problem, 400);
    }

    const { url, init } = build(input);
    const started = Date.now();
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
      const latencyMs = Date.now() - started;
      const text = await res.text().catch(() => "");
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        /* text below */
      }
      // SearXNG has no count parameter; its page size is the engine's. The
      // tester asks for N results, so trim the page to N instead of silently
      // ignoring the field.
      if (
        input.kind === "searxng" &&
        input.limit &&
        json &&
        typeof json === "object" &&
        Array.isArray((json as { results?: unknown }).results)
      ) {
        json = {
          ...(json as Record<string, unknown>),
          results: (json as { results: unknown[] }).results.slice(0, input.limit),
        };
      }
      return ok({
        endpoint: url,
        ok: res.ok,
        status: res.status,
        latencyMs,
        json,
        text: json ? undefined : text.slice(0, 8000),
      });
    } catch (err) {
      return ok({
        endpoint: url,
        ok: false,
        status: 0,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },
});