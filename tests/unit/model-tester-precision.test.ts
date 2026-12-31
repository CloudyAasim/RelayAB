/**
 * tests/unit/model-tester-precision.test.ts
 *
 * The testing page's precision controls: exact request/response inspection,
 * streaming on both credential paths, advanced parameters, message-array
 * override, model listing and reasoning/tool-call visibility.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildCurl, redactHeaders } from "@/app/(user)/dashboard/models/CallInspector";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

const CHAT = read("src", "app", "(user)", "dashboard", "models", "ModelTester.tsx");
const MEDIA = read("src", "app", "(user)", "dashboard", "models", "MediaTester.tsx");
const SEARCH = read("src", "app", "(user)", "dashboard", "models", "SearchTester.tsx");
const INSPECTOR = read("src", "app", "(user)", "dashboard", "models", "CallInspector.tsx");
const TEST_MODEL = read("src", "app", "api", "assistant", "test-model", "route.ts");
const TEST_MEDIA = read("src", "app", "api", "assistant", "test-media", "route.ts");
const CONTRACTS = read("src", "lib", "api", "contracts", "assistant.ts");
const DICT = read("src", "lib", "i18n", "dict.ts");

describe("call inspector", () => {
  it("redacts credentials on screen and in copied cURL", () => {
    const headers = {
      Authorization: "Bearer sk-relay-secret",
      "X-Org": "acme",
    };
    expect(redactHeaders(headers)).toEqual({
      Authorization: "Bearer ••••••",
      "X-Org": "acme",
    });
    const curl = buildCurl({
      method: "POST",
      url: "https://api.example.com/v1/chat/completions",
      headers,
      body: { model: "m" },
    });
    expect(curl).toContain("Authorization: Bearer $API_KEY");
    expect(curl).not.toContain("sk-relay-secret");
    expect(curl).toContain("--data-raw");
  });

  it("renders request, response, status, latency and copy actions", () => {
    expect(INSPECTOR).toContain("dashboard.models.inspector.copyCurl");
    expect(INSPECTOR).toContain("dashboard.models.inspector.responseBody");
    expect(INSPECTOR).toContain("dashboard.models.inspector.responseHeaders");
    // Copy now goes through the shared feedback hook instead of a hand-written promise chain.
    expect(INSPECTOR).toContain("useCopyFeedback");
    expect(INSPECTOR).toContain("CopyFeedback");
  });
});

describe("text tester precision", () => {
  it("streams and exposes response metadata", () => {
    expect(CHAT).toContain("dashboard.models.tester.stream");
    expect(CHAT).toContain("setTtft");
    expect(CHAT).toContain("setUsage");
    expect(CHAT).toContain("setFinishReason");
    expect(CHAT).toContain("reasoning_content");
    expect(CHAT).toContain("tool_calls");
    expect(CHAT).toContain("dashboard.models.tester.toolCalls");
  });

  it("supports a raw message-array override with validation", () => {
    expect(CHAT).toContain("dashboard.models.tester.messagesJson");
    expect(CHAT).toContain("dashboard.models.tester.messagesJsonInvalid");
    expect(CHAT).toMatch(/overrideMessages\s*\?/);
  });

  it("supports response format, stop parsing and model listing", () => {
    expect(CHAT).toContain("dashboard.models.tester.responseFormat");
    expect(CHAT).toContain("value.response_format = { type: responseFormat }");
    expect(CHAT).toContain("dashboard.models.tester.stopParseError");
    expect(CHAT).toContain("/v1/models");
    expect(CHAT).toContain("dashboard.models.tester.fetchModels");
  });

  it("separates send from stop", () => {
    expect(CHAT).toContain("onClick={stop}");
    expect(CHAT).toMatch(/<Button onClick=\{send\} disabled=\{!canSend \|\| busy\}>/);
  });

  it("shows the exact exchange in the inspector", () => {
    expect(CHAT).toContain("<CallInspector call={call} />");
    expect(CHAT).toContain("setCall(");
  });
});

describe("account test route", () => {
  it("accepts a stream flag and forwards it to the proxy", () => {
    expect(CONTRACTS).toContain("stream: z.boolean().optional()");
    expect(TEST_MODEL).toContain("const wantsStream = parsed.stream === true");
    expect(TEST_MODEL).toMatch(/stream: wantsStream/);
    expect(TEST_MODEL).toContain("text/event-stream");
    expect(TEST_MODEL).toContain('event: meta');
  });

  it("does not overwrite an explicit output cap", () => {
    expect(TEST_MODEL).toContain("function withDefaultMaxTokens");
    expect(TEST_MODEL).toContain("parameters.max_tokens !== undefined");
  });
});

describe("media and search testers", () => {
  it("media sends free-form extra fields on both paths and inspects the call", () => {
    expect(MEDIA).toContain("dashboard.models.media.extraParameters");
    expect(MEDIA).toContain("...extra");
    expect(MEDIA).toContain("extra }");
    expect(MEDIA).toContain("<CallInspector call={call} />");
    expect(CONTRACTS).toContain("extra: z.record(z.string(), z.unknown()).optional()");
    expect(TEST_MEDIA).toContain("...(data.extra ?? {})");
  });

  it("media and search can stop a running request and record the exchange", () => {
    expect(MEDIA).toContain("stopRun");
    expect(MEDIA).toContain("AbortController");
    expect(SEARCH).toContain("<CallInspector call={call} />");
    expect(SEARCH).toContain("responseHeaders");
  });
});

describe("labels exist in both languages", () => {
  it("has every new inspector and tester key in zh and en", () => {
    for (const key of [
      "dashboard.models.inspector.title",
      "dashboard.models.tester.stream",
      "dashboard.models.tester.messagesJson",
      "dashboard.models.tester.responseFormat",
      "dashboard.models.tester.usage",
      "dashboard.models.media.extraParameters",
    ]) {
      const occurrences = DICT.split(`"${key}":`).length - 1;
      expect(occurrences, `${key} must be translated in zh and en`).toBe(2);
    }
  });
});
