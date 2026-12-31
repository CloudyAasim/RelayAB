/**
 * tests/unit/me-client-api-calls.test.ts
 *
 * The user's own key actions and the search tester used to hand-write their
 * `/api/me/...` requests and read `data.ok` off the response themselves. Both
 * now go through `meApi` -> `apiFetch`, so what is pinned here is the pair of
 * things that migration is allowed to change and the one thing it is not.
 *
 * Allowed: the internal calls are made by the client that owns the route, and
 * a failure arrives as an `ApiClientError` whose code is localized and whose
 * `fieldErrors` reach the fields they belong to.
 *
 * Not allowed: the gateway path. `POST /v1/search` with a pasted `sk-relay-…`
 * key is an external protocol, so it keeps its own request and keeps recording
 * the exact status, response headers and body the inspector prints.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ApiClientError, type ApiResponseSnapshot } from "@/lib/client/api";
import { meApi } from "@/features/me/api";

const SRC = join(process.cwd(), "src");
const read = (...parts: string[]): string => readFileSync(join(SRC, ...parts), "utf-8");

const KEY_ACTIONS = read("app", "(user)", "dashboard", "UserKeyActions.tsx");
const SEARCH_TESTER = read("app", "(user)", "dashboard", "models", "SearchTester.tsx");

describe("the user's key actions call the internal API through meApi", () => {
  it("imports the client instead of fetching", () => {
    expect(KEY_ACTIONS).toContain('import { meApi } from "@/features/me/api"');
    expect(KEY_ACTIONS).toContain("meApi.updateKey(");
    expect(KEY_ACTIONS).toContain("meApi.deleteKey(");
    // No hand-written request and no hand-read envelope left in the component.
    expect(KEY_ACTIONS).not.toMatch(/await fetch\(/);
    expect(KEY_ACTIONS).not.toContain("data.ok");
  });

  it("still asks the server again, so the server-rendered status column catches up", () => {
    expect(KEY_ACTIONS).toMatch(/router\.refresh\(\)/);
  });

  it("keeps the per-key model narrowing on the wire", () => {
    expect(KEY_ACTIONS).toContain("allowedModels: allowedModels");
  });

  it("resolves the error code and keeps the field sentences", () => {
    expect(KEY_ACTIONS).toContain("ApiClientError");
    expect(KEY_ACTIONS).toContain("apiErrorMessage(t, err.code, err.message)");
    expect(KEY_ACTIONS).toContain("setFieldErrors(err.fieldErrors ?? null)");
    expect(KEY_ACTIONS).toContain('fieldError("label")');
    expect(KEY_ACTIONS).toContain('fieldError("expiresAt")');
    expect(KEY_ACTIONS).toContain('fieldError("allowedModels")');
    // A network failure is not an API answer, so it says so instead of "failed".
    expect(KEY_ACTIONS).toContain('t("common.networkError")');
  });
});

describe("the search tester", () => {
  it("sends the account path through meApi", () => {
    expect(SEARCH_TESTER).toContain("meApi.searchTest(");
    expect(SEARCH_TESTER).not.toMatch(/fetch\(\s*"\/api\/me\/search-test"/);
  });

  it("still shows which internal URL the inspector is describing", () => {
    // Display only — the request itself is made by `meApi`.
    expect(SEARCH_TESTER).toContain('url: "/api/me/search-test"');
  });

  it("leaves the gateway path alone: status, headers and body are still recorded", () => {
    expect(SEARCH_TESTER).toContain('fetch("/v1/search"');
    expect(SEARCH_TESTER).toContain("Authorization: `Bearer ${relayKey.trim()}`");
    expect(SEARCH_TESTER).toContain("status: res.status");
    expect(SEARCH_TESTER).toContain("responseHeaders");
    expect(SEARCH_TESTER).toContain("responseBody");
    expect(SEARCH_TESTER).toContain("<CallInspector call={call} />");
  });

  it("records the real account-path response instead of forging a 200", () => {
    expect(SEARCH_TESTER).toContain("onResponse:");
    expect(SEARCH_TESTER).toContain("responseHeaders: response?.headers");
    expect(SEARCH_TESTER).toContain("responseBody: response?.body");
    expect(SEARCH_TESTER).not.toContain("status: 200");
  });

  it("resolves the error code and keeps the field sentences", () => {
    expect(SEARCH_TESTER).toContain("ApiClientError");
    expect(SEARCH_TESTER).toContain("apiErrorMessage(t, err.code, err.message)");
    expect(SEARCH_TESTER).toContain("setFieldErrors(err.fieldErrors ?? null)");
    expect(SEARCH_TESTER).toContain('fieldError("query")');
    expect(SEARCH_TESTER).toContain('fieldError("limit")');
  });
});

describe("meApi on the wire", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("PATCHes one key and returns the envelope's data", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ ok: true, data: { key: { id: "k1" } } }), { status: 200 });
      }),
    );

    await expect(meApi.updateKey("k1", { label: "x", enabled: false })).resolves.toEqual({
      key: { id: "k1" },
    });
    expect(calls[0].url).toBe("/api/me/keys/k1");
    expect(calls[0].init.method).toBe("PATCH");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ label: "x", enabled: false });
    expect((calls[0].init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
  });

  it("DELETEs one key", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ ok: true, data: { deletedId: "k1" } }), { status: 200 });
      }),
    );

    await expect(meApi.deleteKey("k1")).resolves.toEqual({ deletedId: "k1" });
    expect(calls[0].url).toBe("/api/me/keys/k1");
    expect(calls[0].init.method).toBe("DELETE");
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
                fieldErrors: { label: ["too long"] },
              },
            }),
            { status: 400 },
          ),
      ),
    );

    const err = await meApi.updateKey("k1", { label: "" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect((err as ApiClientError).code).toBe("validation_failed");
    expect((err as ApiClientError).status).toBe(400);
    expect((err as ApiClientError).fieldErrors).toEqual({ label: ["too long"] });
  });

  it("posts the search test and returns the whole record the tester renders", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const data = {
      provider: "brave",
      backend: "brave",
      query: "relay",
      results: [{ title: "t", url: "https://example.com", snippet: "s" }],
      latencyMs: 12,
      credits: 3,
      remaining: 97,
      billed: true,
    };
    const snapshots: ApiResponseSnapshot[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ ok: true, data }), {
          status: 201,
          headers: { "x-search": "real", "content-type": "application/json" },
        });
      }),
    );

    await expect(
      meApi.searchTest(
        { query: "relay", limit: 6, service: "brave" },
        { onResponse: (response) => snapshots.push(response) },
      ),
    ).resolves.toEqual(data);
    expect(calls[0].url).toBe("/api/me/search-test");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      query: "relay",
      limit: 6,
      service: "brave",
    });
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({
      status: 201,
      headers: expect.objectContaining({ "x-search": "real" }),
      body: { ok: true, data },
    });
  });

  it("exposes a real failure response to onResponse before throwing", async () => {
    const snapshots: ApiResponseSnapshot[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: false,
            error: { code: "bad_request", message: "Bad", fieldErrors: { query: ["empty"] } },
          }),
          { status: 422, headers: { "x-search": "failed", "content-type": "application/json" } },
        ),
      ),
    );

    const err = await meApi
      .searchTest(
        { query: "" },
        { onResponse: (response) => snapshots.push(response) },
      )
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({
      status: 422,
      headers: expect.objectContaining({ "x-search": "failed" }),
      body: {
        ok: false,
        error: { code: "bad_request", message: "Bad", fieldErrors: { query: ["empty"] } },
      },
    });
  });
});
