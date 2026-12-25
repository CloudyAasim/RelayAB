/**
 * tests/unit/provider-templates.test.ts
 *
 * The vendor templates: what a vendor is, and how each surface reaches it.
 *
 * A template declares the **upstream dialects** its vendor speaks. Preset mode
 * derives every client surface from that declaration: matching surfaces pass
 * through, the rest are translated to the first declared dialect. These tests
 * pin that claim for every template, and the values a template puts on the
 * create form.
 */
import { describe, it, expect } from "vitest";
import {
  PROVIDER_TEMPLATES,
  getTemplateById,
  templateValues,
} from "@/lib/providers/templates";
import { extractModelEntries } from "@/lib/providers/upstream";
import {
  ROUTE_SURFACES,
  isDialect,
  keyCarrierOfRoutes,
  modelListPathOf,
  presetRoutes,
} from "@/lib/protocol/surface-routes";

describe("every template says what its vendor speaks", () => {
  it("declares at least one valid upstream dialect", () => {
    for (const tpl of PROVIDER_TEMPLATES) {
      expect(tpl.upstreamDialects.length, `${tpl.id} declares no dialect`).toBeGreaterThan(0);
      for (const dialect of tpl.upstreamDialects) {
        expect(isDialect(dialect), `${tpl.id} declares ${dialect}`).toBe(true);
      }
    }
  });

  it("routes all four surfaces once its dialects are declared", () => {
    for (const tpl of PROVIDER_TEMPLATES) {
      const routes = presetRoutes(tpl.upstreamDialects);
      for (const surface of ROUTE_SURFACES) {
        const route = routes[surface];
        expect(route, `${tpl.id} has no route for ${surface}`).toBeTruthy();
        expect(["unsupported", "passthrough", "route"]).toContain(route.kind);
      }
    }
  });

  it("has a unique id", () => {
    const ids = PROVIDER_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the Google Gemini template", () => {
  const tpl = getTemplateById("google-gemini");

  it("exists", () => {
    expect(tpl, "there is no Google Gemini template").toBeTruthy();
  });

  it("points at Google's own API", () => {
    expect(tpl!.defaultBaseUrl).toBe("https://generativelanguage.googleapis.com/v1beta");
  });

  it("declares Gemini as its upstream dialect", () => {
    expect(tpl!.upstreamDialects).toEqual(["gemini"]);
  });

  it("answers the Gemini surface the way the client asked", () => {
    // Google's own endpoint: the request goes out as it arrived and the answer
    // comes back as it arrived.
    expect(presetRoutes(tpl!.upstreamDialects)["gemini-generate"]).toEqual({
      kind: "passthrough",
    });
  });

  it("serves the OpenAI and Anthropic surfaces by translating them", () => {
    // Google publishes no Chat Completions, Responses or Anthropic endpoint, so
    // those surfaces are reached by the gateway rewriting the request.
    const routes = presetRoutes(tpl!.upstreamDialects);
    expect(routes["openai-chat"]).toEqual({ kind: "route", dialect: "gemini" });
    expect(routes["openai-responses"]).toEqual({ kind: "route", dialect: "gemini" });
    expect(routes["anthropic-messages"]).toEqual({ kind: "route", dialect: "gemini" });
  });

  it("says how the key travels", () => {
    // Google's own API takes the key in `x-goog-api-key`, raw. A request that
    // carries only `Authorization: Bearer` is refused.
    expect(tpl!.keyCarrier).toBe("x-goog-api-key");
  });

  it("is a Gemini row, not an OpenAI-compatible one", () => {
    expect(templateValues(tpl!).kind).toBe("gemini");
  });
});

describe("the templates that were wrong before", () => {
  it("routes the Anthropic template's OpenAI surfaces to Anthropic", () => {
    // Anthropic publishes `/v1/messages` and nothing else. The Chat surface
    // used to be a passthrough, which sent a Chat Completions body to
    // `api.anthropic.com/chat/completions` — a 404.
    const routes = presetRoutes(getTemplateById("anthropic")!.upstreamDialects);
    expect(routes["anthropic-messages"]).toEqual({ kind: "passthrough" });
    expect(routes["openai-chat"]).toEqual({ kind: "route", dialect: "anthropic" });
    expect(routes["openai-responses"]).toEqual({ kind: "route", dialect: "anthropic" });
  });

  it("routes a Chat-only vendor's Responses surface to Chat", () => {
    // These vendors publish `/chat/completions` and no `/v1/responses`, so a
    // passthrough there is a 404. Translating into Chat always works.
    for (const id of ["deepseek", "minimax", "groq", "openrouter", "siliconflow", "custom"]) {
      const routes = presetRoutes(getTemplateById(id)!.upstreamDialects);
      expect(routes["openai-chat"], id).toEqual({ kind: "passthrough" });
      expect(routes["openai-responses"], id).toEqual({ kind: "route", dialect: "chat" });
    }
  });

  it("leaves the OpenAI template alone", () => {
    // OpenAI publishes both, so both are native — the one template that was
    // already right, and the one that must stay right.
    const routes = presetRoutes(getTemplateById("openai")!.upstreamDialects);
    expect(routes["openai-chat"]).toEqual({ kind: "passthrough" });
    expect(routes["openai-responses"]).toEqual({ kind: "passthrough" });
  });
});

describe("picking a template", () => {
  it("puts the vendor's dialects and passthrough mode on the form", () => {
    const picked = templateValues(getTemplateById("google-gemini")!);
    expect(picked.baseUrl).toBe("https://generativelanguage.googleapis.com/v1beta");
    expect(picked.kind).toBe("gemini");
    expect(picked.protocolMode).toBe("passthrough");
    expect(picked.upstreamDialects).toEqual(["gemini"]);
  });

  it("hands the form a copy, so one template cannot change another", () => {
    const first = templateValues(getTemplateById("openai")!);
    const second = templateValues(getTemplateById("openai")!);
    first.upstreamDialects.push("gemini");
    expect(second.upstreamDialects).toEqual(["chat", "responses"]);
  });

  it("calls Azure's own kind the one the form offers", () => {
    expect(templateValues(getTemplateById("azure-openai")!).kind).toBe("custom-openai");
  });
});

describe("how a row's key travels", () => {
  it("is Google's carrier for a Gemini row", () => {
    const routes = presetRoutes(getTemplateById("google-gemini")!.upstreamDialects);
    expect(keyCarrierOfRoutes(routes)).toBe("x-goog-api-key");
  });

  it("is Bearer for everyone else", () => {
    for (const id of ["openai", "anthropic", "deepseek", "minimax", "custom"]) {
      const routes = presetRoutes(getTemplateById(id)!.upstreamDialects);
      expect(keyCarrierOfRoutes(routes), id).toBe("bearer");
    }
  });

  it("puts Google's model list at /models", () => {
    // Its base URL already carries the version, so `/v1/models` there is a 404
    // that reads as "this vendor has no model list".
    expect(
      modelListPathOf(presetRoutes(getTemplateById("google-gemini")!.upstreamDialects)),
    ).toBe("/models");
    expect(modelListPathOf(presetRoutes(getTemplateById("openai")!.upstreamDialects))).toBe(
      "/v1/models",
    );
  });
});

describe("Google's model list", () => {
  it("is read, names and all", () => {
    // Google's list has no `id`: each model is named `models/<name>`, and the
    // bare name is the one that goes in the URL.
    const entries = extractModelEntries({
      models: [
        {
          name: "models/gemini-2.5-flash",
          displayName: "Gemini 2.5 Flash",
          inputTokenLimit: 1048576,
          outputTokenLimit: 65536,
          supportedGenerationMethods: ["generateContent"],
        },
      ],
    });
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe("gemini-2.5-flash");
    expect(entries[0].contextLength).toBe(1048576);
    expect(entries[0].maxOutputTokens).toBe(65536);
  });

  it("still reads the OpenAI shape", () => {
    const entries = extractModelEntries({
      data: [{ id: "gpt-5.4", context_length: 1050000, max_output_tokens: 128000 }],
    });
    expect(entries[0].id).toBe("gpt-5.4");
    expect(entries[0].contextLength).toBe(1050000);
    expect(entries[0].maxOutputTokens).toBe(128000);
  });

  it("does not mistake a bare name for a path", () => {
    const entries = extractModelEntries({ models: [{ name: "gemini-2.5-flash" }] });
    expect(entries[0].id).toBe("gemini-2.5-flash");
  });
});
