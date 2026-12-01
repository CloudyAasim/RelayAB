/**
 * tests/unit/plans-usage.test.ts
 *
 * Reading the vendor's own usage out of a plan response.
 *
 * These counts are the only numbers the plan page shows. A parser that reads
 * the wrong field reports a plan as busier or quieter than it is, and nothing
 * downstream can tell — the response itself was forwarded untouched.
 */
import { describe, it, expect } from "vitest";
import { createSseUsageCollector, usageFromJson } from "@/lib/plans/usage";

describe("usageFromJson", () => {
  it("reads Anthropic's shape, cache buckets included", () => {
    expect(
      usageFromJson({
        usage: {
          input_tokens: 120,
          output_tokens: 30,
          cache_read_input_tokens: 100,
          cache_creation_input_tokens: 20,
        },
      }),
    ).toEqual({
      promptTokens: 120,
      completionTokens: 30,
      cachedPromptTokens: 100,
      cacheWriteTokens: 20,
    });
  });

  it("reads OpenAI's shape", () => {
    expect(usageFromJson({ usage: { prompt_tokens: 7, completion_tokens: 3 } })).toEqual({
      promptTokens: 7,
      completionTokens: 3,
    });
  });

  it("records nothing when the vendor reported nothing", () => {
    // An estimate here would be this relay guessing about someone else's bill.
    expect(usageFromJson({})).toBeNull();
    expect(usageFromJson({ usage: {} })).toBeNull();
    expect(usageFromJson(null)).toBeNull();
  });
});

describe("createSseUsageCollector", () => {
  function feed(collector: ReturnType<typeof createSseUsageCollector>, lines: string[]) {
    for (const line of lines) collector.consumeLine(line);
    collector.end();
    return collector.result();
  }

  it("combines message_start's input with message_delta's output", () => {
    const tokens = feed(createSseUsageCollector(), [
      "event: message_start",
      'data: {"type":"message_start","message":{"usage":{"input_tokens":50,"cache_read_input_tokens":10}}}',
      "",
      "event: message_delta",
      'data: {"type":"message_delta","usage":{"output_tokens":12}}',
      "",
    ]);
    expect(tokens).toEqual({
      promptTokens: 50,
      completionTokens: 12,
      cachedPromptTokens: 10,
      cacheWriteTokens: 0,
    });
  });

  it("reads a trailing event whose blank line never arrived", () => {
    const collector = createSseUsageCollector();
    collector.consumeLine("event: message_delta");
    collector.consumeLine('data: {"usage":{"output_tokens":4}}');
    collector.end(); // no blank line
    expect(collector.result()).toEqual({ promptTokens: 0, completionTokens: 4 });
  });

  it("reads OpenAI-compatible final chunks", () => {
    const tokens = feed(createSseUsageCollector(), [
      "data: {\"choices\":[{\"delta\":{\"content\":\"hi\"}}]}",
      "",
      'data: {"usage":{"prompt_tokens":9,"completion_tokens":2}}',
      "",
      "data: [DONE]",
      "",
    ]);
    expect(tokens).toEqual({ promptTokens: 9, completionTokens: 2 });
  });

  it("ignores frames it cannot parse, and reports null without numbers", () => {
    expect(feed(createSseUsageCollector(), ["data: not json", "", "data: [DONE]", ""])).toBeNull();
  });
});
