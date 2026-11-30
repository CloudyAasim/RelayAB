/**
 * tests/unit/plans-proxy.test.ts
 *
 * The header and URL policy of the plan passthrough, as written down in
 * `docs/套餐透传协议/README.md`.
 *
 * These are not style assertions: each case here is a request the vendor
 * actually rejects when it is wrong. `x-api-key` on the Mavis gateway is a 401
 * even with a correct bearer token, and a `User-Agent` that is not
 * `MiniMaxAgent` reaches a different routing rule than MiniMax Code itself.
 */
import { describe, it, expect } from "vitest";
import { encryptSecret } from "@/lib/crypto/secrets";
import { planRequestHeaders, resolvePlanTarget } from "@/lib/plans/proxy";
import type { Plan } from "@/lib/plans/types";

const KEY = "sk-upstream-plan-credential";

function makePlan(baseUrl: string): Plan {
  return {
    id: "minimax",
    name: "MiniMax Token Plan",
    kind: "minimax",
    baseUrl,
    encryptedApiKey: encryptSecret(KEY),
    enabled: true,
    priority: 0,
    probePath: "/v1/token_plan/remains",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function resolve(baseUrl: string, suffix: string) {
  const plan = makePlan(baseUrl);
  return resolvePlanTarget({ plan, suffix, search: new URLSearchParams() }).url;
}

function headersFor(baseUrl: string, suffix: string, incoming: Record<string, string> = {}) {
  const plan = makePlan(baseUrl);
  const target = resolvePlanTarget({ plan, suffix, search: new URLSearchParams() }).url;
  return planRequestHeaders({ plan, incoming: new Headers(incoming), target });
}

describe("resolvePlanTarget", () => {
  it("appends the vendor path to the plan's own path", () => {
    expect(resolve("https://api.minimax.io", "/anthropic/v1/messages").toString()).toBe(
      "https://api.minimax.io/anthropic/v1/messages",
    );
    // A base that already carries a prefix keeps it — this is how the Mavis
    // gateway is configured (`https://agent.minimaxi.com/mavis/api/v1/llm`),
    // with no version segment of its own. A base that also carried `/v1` would
    // produce `…/v1/v1/messages`, which is why the protocol says not to.
    expect(resolve("https://agent.minimaxi.com/mavis/api/v1/llm", "/v1/messages").toString()).toBe(
      "https://agent.minimaxi.com/mavis/api/v1/llm/v1/messages",
    );
  });

  it("keeps the vendor's exact path spelling", () => {
    // `:generateContent` and dotted model ids must not be re-encoded; the
    // suffix is appended as it arrived rather than built from params.
    expect(resolve("https://api.example.com", "/v1beta/models/gemini-2.5:generateContent").pathname).toBe(
      "/v1beta/models/gemini-2.5:generateContent",
    );
  });

  it("forwards the client's query string but never a credential in it", () => {
    const plan = makePlan("https://api.minimax.io");
    const url = resolvePlanTarget({
      plan,
      suffix: "/anthropic/v1/messages",
      search: new URLSearchParams("beta=true&api_key=sk-relay&key=sk-relay"),
    }).url;
    expect(url.searchParams.get("beta")).toBe("true");
    expect(url.searchParams.has("api_key")).toBe(false);
    expect(url.searchParams.has("key")).toBe(false);
  });

  it("refuses a path that could leave the plan origin", () => {
    const plan = makePlan("https://api.minimax.io");
    const call = (suffix: string) =>
      resolvePlanTarget({ plan, suffix, search: new URLSearchParams() });
    expect(() => call("/../secrets")).toThrow(/traversal/);
    expect(() => call("/%2e%2e/secrets")).toThrow(/traversal/);
    expect(() => call("//evil.example.com/v1/messages")).toThrow(/empty segment/);
    expect(() => call("/v1//messages")).toThrow(/empty segment/);
    expect(() => call("v1/messages")).toThrow(/must start with/);
  });
});

describe("planRequestHeaders", () => {
  it("sends the plan credential as a bearer on the direct Anthropic surface", () => {
    const headers = headersFor("https://api.minimax.io", "/anthropic/v1/messages");
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    // The direct surface accepts the other shape, and clients built for it
    // expect it to be there.
    expect(headers.get("x-api-key")).toBe(KEY);
  });

  it("removes x-api-key on the Mavis gateway instead of rewriting it", () => {
    const headers = headersFor(
      "https://agent.minimax.io/mavis/api/v1/llm/v1",
      "/v1/messages",
      { "X-Mavis-Agent-Id": "main", "User-Agent": "MiniMaxAgent" },
    );
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    // Present alongside a valid bearer is exactly the shape that 401s.
    expect(headers.has("x-api-key")).toBe(false);
  });

  it("never forwards the relay key the client authenticated with", () => {
    const headers = headersFor("https://api.minimax.io", "/anthropic/v1/messages", {
      Authorization: "Bearer sk-relay-key",
      "x-api-key": "sk-relay-key",
      "x-goog-api-key": "sk-relay-key",
    });
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(headers.get("x-api-key")).toBe(KEY);
    expect(headers.has("x-goog-api-key")).toBe(false);
    expect([...headers.values()].some((v) => v.includes("sk-relay-key"))).toBe(false);
  });

  it("fills Code's identity headers for MiniMax when the client sent none", () => {
    const headers = headersFor("https://api.minimax.io", "/anthropic/v1/messages");
    expect(headers.get("user-agent")).toBe("MiniMaxAgent");
    expect(headers.get("x-mavis-agent-id")).toBe("main");
  });

  it("keeps the client's own identity headers rather than overwriting them", () => {
    const headers = headersFor("https://api.minimax.io", "/anthropic/v1/messages", {
      "User-Agent": "anthropic-sdk-typescript/0.30.0",
      "X-Mavis-Agent-Id": "worker",
      "X-Mavis-Session-Id": "sess-123",
    });
    expect(headers.get("user-agent")).toBe("anthropic-sdk-typescript/0.30.0");
    expect(headers.get("x-mavis-agent-id")).toBe("worker");
    expect(headers.get("x-mavis-session-id")).toBe("sess-123");
  });

  it("consumes x-forwarded-* rather than relaying them to the vendor", () => {
    const headers = headersFor("https://api.minimax.io", "/anthropic/v1/messages", {
      "X-Forwarded-Host": "api.minimax.io",
      "X-Forwarded-For": "203.0.113.7",
      "X-Forwarded-Proto": "https",
    });
    expect(headers.has("x-forwarded-host")).toBe(false);
    expect(headers.has("x-forwarded-for")).toBe(false);
    expect(headers.has("x-forwarded-proto")).toBe(false);
  });

  it("leaves non-MiniMax vendors alone", () => {
    const headers = headersFor("https://api.example.com", "/v1/chat/completions");
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(headers.get("x-api-key")).toBe(KEY);
    expect(headers.has("user-agent")).toBe(false);
    expect(headers.has("x-mavis-agent-id")).toBe(false);
  });

  it("carries the vendor's own protocol headers through untouched", () => {
    const headers = headersFor("https://api.minimax.io", "/anthropic/v1/messages", {
      "content-type": "application/json",
      "anthropic-version": "2023-06-01",
      "anthropic-beta": "prompt-caching-2024-07-31",
    });
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("anthropic-version")).toBe("2023-06-01");
    expect(headers.get("anthropic-beta")).toBe("prompt-caching-2024-07-31");
  });
});
