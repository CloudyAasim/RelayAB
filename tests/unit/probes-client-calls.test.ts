/**
 * tests/unit/probes-client-calls.test.ts
 *
 * The raw escape hatch and the other-provider text probe used to hand-write
 * their `/api/probes/*` requests and read the envelope themselves. Both now go
 * through `probesApi` -> `apiFetch`, including the streaming probe.
 *
 * The streaming probe uses `probesApi.chatStream`, which returns the untouched
 * Response; the component still reads the event stream, status, headers and
 * body itself. That is the whole point of the panel.
 *
 * What is pinned here:
 *  - the envelope calls are made by the feature client that owns the routes;
 *  - a failure arrives as an `ApiClientError`, its code is localized and its
 *    `fieldErrors` are shown;
 *  - the probe diagnostics (status, latency, content type, body text) survive;
 *  - the vendor key still lives in the component for the one call and is
 *    dropped afterwards.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ApiClientError } from "@/lib/client/api";
import { probesApi } from "@/features/probes/api";

const SRC = join(process.cwd(), "src");
const read = (...parts: string[]): string => readFileSync(join(SRC, ...parts), "utf-8");

const RAW = read("app", "(user)", "dashboard", "models", "RawRequestPanel.tsx");
const PROBE = read("app", "(user)", "dashboard", "models", "CustomModelProbe.tsx");
const OTHER_MEDIA = read("app", "(user)", "dashboard", "models", "OtherMediaProbe.tsx");
const OTHER_SEARCH = read("app", "(user)", "dashboard", "models", "OtherSearchProbe.tsx");
const CLIENT = read("features", "probes", "api.ts");

describe("the raw request panel calls the internal API through probesApi", () => {
  it("imports the client instead of fetching", () => {
    expect(RAW).toContain('import { probesApi, type RawProbeResult } from "@/features/probes/api"');
    expect(RAW).toContain("probesApi.rawRequest(");
    expect(RAW).not.toMatch(/await fetch\(/);
    expect(RAW).not.toContain("json?.ok");
  });

  it("still shows the exchange it was built to show", () => {
    expect(RAW).toContain("result.status");
    expect(RAW).toContain("result.latencyMs");
    expect(RAW).toContain("result.contentType");
    expect(RAW).toContain("result.text");
    expect(RAW).toContain("result.error");
  });

  it("resolves the error code and keeps the field sentences", () => {
    expect(RAW).toContain("ApiClientError");
    expect(RAW).toContain("apiErrorMessage(t, err.code, err.message)");
    expect(RAW).toContain("setFieldErrors(err.fieldErrors ?? null)");
    expect(RAW).toContain('t("common.networkError")');
  });
});

describe("the other-provider text probe calls the internal API through probesApi", () => {
  it("lists models and runs a non-streaming chat through the client", () => {
    expect(PROBE).toContain('import { probesApi, type ProbeResult as ProbeResultDto } from "@/features/probes/api"');
    expect(PROBE).toContain("probesApi.upstreamProbe(");
    expect(PROBE).toContain("probesApi.chatProbe(");
    expect(PROBE).not.toContain('fetch("/api/probes/upstream"');
  });

  it("keeps the streaming probe on probesApi, with its diagnostics", () => {
    // The streaming helper returns the untouched Response; the component still
    // reads the SSE frames and reports status/headers/body.
    expect(PROBE).toContain("probesApi.chatStream(");
    expect(PROBE).not.toContain('fetch("/api/probes/chat"');
    expect(PROBE).toContain("res.body.getReader()");
    expect(PROBE).toContain("httpStatus: res.status");
    expect(PROBE).toContain("labels.noStream");
  });

  it("routes the other media and search probes through probesApi", () => {
    expect(OTHER_MEDIA).toContain('import { probesApi, type MediaProbeResult } from "@/features/probes/api"');
    expect(OTHER_MEDIA).toContain("probesApi.media(");
    expect(OTHER_MEDIA).toContain("ApiClientError");
    expect(OTHER_MEDIA).toContain("setFieldErrors(err.fieldErrors ?? null)");
    expect(OTHER_MEDIA).not.toMatch(/await fetch\(/);
    expect(OTHER_SEARCH).toContain('import { probesApi, type SearchProbeResult } from "@/features/probes/api"');
    expect(OTHER_SEARCH).toContain("probesApi.search(");
    expect(OTHER_SEARCH).toContain("ApiClientError");
    expect(OTHER_SEARCH).toContain("setFieldErrors(err.fieldErrors ?? null)");
    expect(OTHER_SEARCH).not.toMatch(/await fetch\(/);
  });

  it("keeps the form it is", () => {
    expect(PROBE).toContain("out.reasoning_effort = effort");
    expect(PROBE).toContain("out.thinking = { type: thinking }");
    expect(PROBE).toContain("<EndpointLine");
    expect(PROBE).toContain("RawRequestPanel");
    expect(PROBE).toContain("labels.raw");
    // The key lives here for the one call and is dropped afterwards.
    expect(PROBE).toContain('setApiKey("")');
  });

  it("resolves the error code and keeps the field sentences", () => {
    expect(PROBE).toContain("ApiClientError");
    expect(PROBE).toContain("apiErrorMessage(t, err.code, err.message)");
    expect(PROBE).toContain("setFieldErrors(err.fieldErrors ?? null)");
    expect(PROBE).toContain('t("common.emptyResponse")');
    expect(PROBE).toContain('t("common.networkError")');
  });
});

describe("probesApi on the wire", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("declares the typed probes", () => {
    expect(CLIENT).toContain("export interface RawProbeResult");
    expect(CLIENT).toContain("export interface ProbeResult");
    expect(CLIENT).toContain("export interface MediaProbeResult");
    expect(CLIENT).toContain("export interface SearchProbeResult");
    expect(CLIENT).toContain("rawRequest:");
    expect(CLIENT).toContain("upstreamProbe:");
    expect(CLIENT).toContain("chatProbe:");
    expect(CLIENT).toContain("chatStream:");
    // A typed chat probe is non-streaming by construction.
    expect(CLIENT).toContain("stream: false");
    expect(CLIENT).toContain("rawResponse: true");
  });

  it("posts the raw request and returns the upstream exchange", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const data = {
      url: "https://api.example.com/v1/x",
      method: "POST",
      status: 200,
      ok: true,
      latencyMs: 12,
      contentType: "application/json",
      text: "{}",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ ok: true, data }), { status: 200 });
      }),
    );

    await expect(
      probesApi.rawRequest({
        method: "POST",
        url: "https://api.example.com/v1/x",
        headers: { Authorization: "Bearer sk-x" },
        body: "{}",
      }),
    ).resolves.toEqual(data);
    expect(calls[0].url).toBe("/api/probes/raw");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      method: "POST",
      url: "https://api.example.com/v1/x",
      headers: { Authorization: "Bearer sk-x" },
      body: "{}",
    });
  });

  it("posts the model listing", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(
          JSON.stringify({ ok: true, data: { mode: "list", ok: true, latencyMs: 3, models: ["m"] } }),
          { status: 200 },
        );
      }),
    );

    await expect(
      probesApi.upstreamProbe({ baseUrl: "https://x/v1", apiKey: "sk-x", mode: "list" }),
    ).resolves.toEqual({ mode: "list", ok: true, latencyMs: 3, models: ["m"] });
    expect(calls[0].url).toBe("/api/probes/upstream");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      baseUrl: "https://x/v1",
      apiKey: "sk-x",
      mode: "list",
    });
  });

  it("posts a chat probe with stream turned off", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(
          JSON.stringify({ ok: true, data: { endpoint: "https://x/v1/chat/completions", ok: true, status: 200, latencyMs: 5 } }),
          { status: 200 },
        );
      }),
    );

    await expect(
      probesApi.chatProbe({ baseUrl: "https://x/v1", apiKey: "sk-x", model: "m", prompt: "PONG" }),
    ).resolves.toEqual({ endpoint: "https://x/v1/chat/completions", ok: true, status: 200, latencyMs: 5 });
    expect(calls[0].url).toBe("/api/probes/chat");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      baseUrl: "https://x/v1",
      apiKey: "sk-x",
      model: "m",
      prompt: "PONG",
      stream: false,
    });
  });

  it("turns a failure envelope into an ApiClientError that keeps fieldErrors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: false,
              error: {
                code: "validation_failed",
                message: "Bad input",
                fieldErrors: { url: ["请填写 URL"] },
              },
            }),
            { status: 400 },
          ),
      ),
    );

    const err = await probesApi.rawRequest({ method: "POST", url: "" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect((err as ApiClientError).code).toBe("validation_failed");
    expect((err as ApiClientError).status).toBe(400);
    expect((err as ApiClientError).fieldErrors).toEqual({ url: ["请填写 URL"] });
  });
});

describe("probesApi streaming and diagnostics", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("passes the real failure status, headers and parsed body to onResponse", async () => {
    const snapshots: Array<{ status: number; headers: Record<string, string>; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ ok: false, error: { code: "bad_request", message: "Bad", fieldErrors: { url: ["invalid"] } } }),
          { status: 400, headers: { "x-probe": "real", "content-type": "application/json" } },
        ),
      ),
    );

    const err = await probesApi
      .rawRequest(
        { method: "POST", url: "" },
        { onResponse: (response) => snapshots.push(response) },
      )
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({
      status: 400,
      headers: expect.objectContaining({ "x-probe": "real" }),
      body: { ok: false, error: { code: "bad_request", message: "Bad" } },
    });
  });

  it("returns the untouched Response for chatStream so SSE stays streamable", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response("data: hello\n\n", {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }),
    );

    const response = await probesApi.chatStream({
      baseUrl: "https://x/v1",
      apiKey: "sk-x",
      model: "m",
      prompt: "PONG",
    });
    expect(response).toBeInstanceOf(Response);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    await expect(response.text()).resolves.toBe("data: hello\n\n");
    expect(calls[0].url).toBe("/api/probes/chat");
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({
      baseUrl: "https://x/v1",
      model: "m",
      prompt: "PONG",
      stream: true,
    });
  });

  it("leaves a non-OK streaming response untouched for the caller", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: false, error: { code: "bad_request", message: "Bad" } }), {
          status: 400,
          headers: { "content-type": "application/json", "x-stream": "failed" },
        }),
      ),
    );

    const response = await probesApi.chatStream({
      baseUrl: "https://x/v1",
      apiKey: "sk-x",
      model: "m",
      prompt: "PONG",
    });
    expect(response.ok).toBe(false);
    expect(response.status).toBe(400);
    expect(response.headers.get("x-stream")).toBe("failed");
    await expect(response.json()).resolves.toEqual({
      ok: false,
      error: { code: "bad_request", message: "Bad" },
    });
  });
});
