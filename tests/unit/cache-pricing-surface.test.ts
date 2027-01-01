/**
 * tests/unit/cache-pricing-surface.test.ts
 *
 * The cache prices are stored in one place and typed in three.
 *
 * `modelConfigs` is a JSON blob, so there was no migration to forget — which is
 * exactly why a field can be added to the type and reach only one of the three
 * doors onto it. The provider editor, the model-notes editor and the assistant's
 * `propose_model_config_update` each spell out their own field list, and they
 * already disagreed about this before: one of them grew a field the other two
 * never heard of, and the disagreement was invisible until somebody edited a
 * price in the page that could not see it.
 *
 * So all three are asserted against the same list. Adding a fourth rate means
 * touching four files, and the test is what makes that visible.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { PostSchema } from "@/app/api/admin/providers/route";
import { ModelEntrySchema } from "@/app/api/admin/model-config/route";

/**
 * The two API doors onto a model row, as the schemas their handlers parse with.
 *
 * The providers route keys a model by the record it sits in, so its entry
 * schema is one level down; everything else is the entry shape itself.
 */
const DOORS: Record<string, z.ZodType<Record<string, unknown>>> = {
  "providers API": PostSchema.shape.modelConfigs.unwrap()._def.valueType,
  "model-config API": ModelEntrySchema,
};

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf-8");

const PROVIDER_EDITOR = read(
  "src",
  "app",
  "(admin)",
  "admin",
  "providers",
  "ProviderModelsEditor.tsx",
);
const MODEL_ROWS = read("src", "app", "(admin)", "admin", "providers", "model-rows.ts");
const MODEL_CONFIG = read("src", "lib", "admin", "model-config.ts");
const MODEL_CONFIG_ROUTE = read("src", "app", "api", "admin", "model-config", "route.ts");
const ADMIN_SCHEMAS = read("src", "lib", "api", "contracts", "admin.ts");
const TOOLS = read("src", "lib", "assistant", "tools.ts");
const OVERVIEW_PAGE = read("src", "app", "(admin)", "admin", "page.tsx");
const USAGE_PAGE = read("src", "app", "(user)", "dashboard", "usage", "page.tsx");
const USAGE_HERO = read("src", "components", "usage", "UsageHeroPanel.tsx");
const USAGE_REPORT = read("src", "components", "usage", "UsageReportView.tsx");

/** Every rate a model row can carry. The three editors must agree on this list. */
const RATES = ["inputCost", "outputCost", "cachedInputCost", "cacheWriteCost"] as const;

describe("cache pricing: one rate list, typed in three places", () => {
  it("the provider editor offers both cache prices", () => {
    for (const field of RATES) {
      expect(PROVIDER_EDITOR, `the provider editor cannot edit ${field}`).toContain(field);
    }
    expect(PROVIDER_EDITOR).toContain("admin.providers.create.cachedInputCost");
    expect(PROVIDER_EDITOR).toContain("admin.providers.create.cacheWriteCost");
  });

  it("the model-notes editor offers both, and its row model carries both", () => {
    for (const field of RATES) {
      expect(MODEL_CONFIG, `the row model has no ${field}`).toContain(field);
    }
    // The form reads the labels, and the notes form is a separate component
    // from the provider one — which is the whole reason for this file.
    expect(read("src", "app", "(admin)", "admin", "model-notes", "ModelConfigForm.tsx")).toContain(
      "cachedInputCost",
    );
  });

  it("the assistant's tool can set both, and shows both in its diff", () => {
    for (const field of RATES) {
      expect(TOOLS, `propose_model_config_update cannot set ${field}`).toContain(field);
    }
    // A reprice that renders as an empty diff is a price change nobody approved.
    expect(TOOLS, "the diff does not read the stored cache prices").toMatch(
      /existing\.cachedInputCost !== undefined/,
    );
  });

  it("every door accepts them, and none of them defaults them away", () => {
    // Parsed, not grepped. The doors used to spell out their own field list, so
    // this could only check that a name appeared somewhere in the file — which
    // a comment satisfies, and which said nothing about whether a rate handed to
    // the endpoint would survive the trip. They share one schema now; the check
    // that matters is what that schema does to a value.
    for (const [name, schema] of Object.entries(DOORS)) {
      const parsed = schema.safeParse({
        // The model-config page addresses a row by provider; the providers route
        // keys it by the record it sits in. Extra keys are dropped by the doors
        // that do not declare them.
        providerId: "provider-1",
        upstreamId: "u",
        clientId: "c",
        inputCost: 0,
        outputCost: 0,
        // 0 is the value at risk: a schema default of 0 here would make every
        // cache read free the moment anybody saved an unrelated field.
        cachedInputCost: 0,
        cacheWriteCost: 0,
      });
      expect(parsed.success, `${name} rejects the rates`).toBe(true);
      if (!parsed.success) continue;
      for (const field of RATES) {
        expect(parsed.data, `${name} does not carry ${field}`).toHaveProperty(field);
        expect(
          (parsed.data as Record<string, unknown>)[field],
          `${name} defaults ${field} away`,
        ).toBe(0);
      }
    }
  });

  it("and the cache figure sits on the dashboard, over the trend it explains", () => {
    // The overview used to carry a lifetime hit rate beside the totals it was
    // computed from — a seventh reading on a page that now has six figures and
    // two tables. The dashboard prints the rate over the prompt tokens the
    // upstream actually reported, next to the trend the cache explains.
    expect(OVERVIEW_PAGE).not.toContain("admin.overview.usageCache");
    expect(OVERVIEW_PAGE).not.toContain("lifetime.cachedPromptTokens");
    expect(OVERVIEW_PAGE).not.toContain("lifetime.cacheReportedPromptTokens");
    expect(USAGE_PAGE).toContain("<UsageReportView");
    expect(USAGE_REPORT).toContain("<UsageHeroPanel");
    expect(USAGE_HERO).toContain("cacheHitRate(summary)");
    expect(USAGE_HERO).toContain("usage.stat.cacheHit");
    expect(USAGE_HERO).toContain("usage.stat.cacheUnreported");
  });
});

describe("cache pricing: blank is not zero", () => {
  it("the provider editor keeps them apart", () => {
    // `Number("")` is 0, and 0 here means "this cache is free". A field nobody
    // touched would then silently reprice every cached request.
    expect(MODEL_ROWS).toMatch(/cachedInputCost\?: number/);
    expect(MODEL_ROWS).toMatch(/row\.cachedInputCost !== undefined/);
    expect(MODEL_ROWS).not.toMatch(/if \(row\.cachedInputCost > 0\)/);
    // The input side of the editor too: the two cache boxes are the only
    // fields that pass `allowBlank`, so an empty box reaches the row as
    // `undefined` rather than collapsing to the free-cache value 0.
    expect(PROVIDER_EDITOR).toMatch(/allowBlank[\s\S]{0,180}?cachedInputCost|cachedInputCost[\s\S]{0,180}?allowBlank/);
  });

  it("the model-notes route can clear a price, which replacing cannot mean", () => {
    // That page merges, so absent means "keep". `null` is the only way to say
    // "clear it", and without it an operator who typed a price and then emptied
    // the box had no way to undo it.
    expect(ADMIN_SCHEMAS).toMatch(
      /cachedInputCost: z\.number\(\)\.nonnegative\(\)[\s\S]{0,40}?\.nullable\(\)/,
    );
    expect(MODEL_CONFIG_ROUTE).toMatch(/delete configs\[entry\.clientId\]\.cachedInputCost/);
    expect(MODEL_CONFIG).toMatch(/cachedInputCost: r\.cachedInputCost \?\? null/);
  });
});

describe("cache pricing: the parsers read what the vendors send", () => {
  const OPENAI = [
    read("src", "lib", "proxy", "dialects", "chat.ts"),
    read("src", "lib", "proxy", "dialects", "responses.ts"),
    read("src", "lib", "proxy", "dialects", "gemini.ts"),
    read("src", "lib", "proxy", "dialects", "shared.ts"),
  ].join("\n");
  const ANTHROPIC = read("src", "lib", "proxy", "anthropic.ts");
  const BILLING = read("src", "lib", "proxy", "billing.ts");

  it("both surfaces of the OpenAI proxy pass the buckets on", () => {
    // The stream and the buffered response are separate code paths, and the
    // omission in this feature was in both of them. The stream assertion is on
    // the *extractor*, not just on the call site: a stream usage frame that
    // stopped carrying the cache would still satisfy `cache: sawUsage ? …`.
    expect(OPENAI).toMatch(/cache: extractCacheBuckets\(usage\)/);
    expect(OPENAI).toMatch(/cache: sawUsage \? usage\.cache :/);
    expect(OPENAI, "the SSE usage frame no longer carries the cache").toMatch(
      /return \{ promptTokens, completionTokens, totalTokens, cache: extractCacheBuckets\(source\) \};/,
    );
  });

  it("and both paths of the Anthropic one", () => {
    expect(ANTHROPIC).toMatch(/cache: extractCacheBuckets\(usage\)/);
    expect(ANTHROPIC).toMatch(/cache = extractCacheBuckets\(usage\)/);
    // Declared on the response type as well, or the fields parse and go unread
    // again — which is how this whole feature was missing for so long.
    expect(ANTHROPIC).toMatch(/usage: \{[\s\S]{0,200}cache_read_input_tokens\?: number/);
  });

  it("settlement records a cache only when one was reported", () => {
    expect(BILLING).toMatch(/\(cache\.reported[\s\S]{0,120}cachedPromptTokens: cache\.read/);
  });
});
