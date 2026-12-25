/**
 * tests/unit/provider-form-single-source.test.ts
 *
 * One provider form, not two.
 *
 * The create modal and the edit modal were each a hand-written form: the same
 * ten fields, the same validation guard, the same `JSON.stringify({...})`. They
 * drifted, and every entry in this file is a bug that drift produced:
 *
 *  - the edit modal branched on the mode and took the name, base URL, API key
 *    and the model table off the screen in advanced mode;
 *  - `headers` existed only in create, so a request header set at creation could
 *    not be changed afterwards by any UI at all;
 *  - the create path once dropped `textSpecs` from its body, so a protocol
 *    configured in the UI was never written.
 *
 * The payload builder is a pure function precisely so it can be compared: call
 * it the way create calls it and the way edit calls it, and the two must agree
 * on every field except the three that are genuinely different.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildProviderPayload,
  headersToText,
  parseHeaders,
  routesFromProvider,
  upstreamDialectsFromProvider,
  type ProviderFormValues,
  type ProviderRecord,
} from "@/lib/admin/provider-payload";
import { newModelRow } from "@/app/(admin)/admin/providers/model-rows";
import { presetRoutes, serializeRoutes } from "@/lib/protocol/surface-routes";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf-8");

const EDIT = read("src", "app", "(admin)", "admin", "providers", "ProviderActions.tsx");
const CREATE = read("src", "app", "(admin)", "admin", "providers", "CreateProviderButton.tsx");
const FORM = read("src", "app", "(admin)", "admin", "providers", "form", "ProviderForm.tsx");
const HOOK = read("src", "app", "(admin)", "admin", "providers", "form", "use-provider-form.ts");
const PAYLOAD = read("src", "lib", "admin", "provider-payload.ts");

const MODALS = [
  ["edit", EDIT],
  ["create", CREATE],
] as const;

const values: ProviderFormValues = {
  name: "MiniMax",
  kind: "openai",
  baseUrl: "https://api.minimaxi.com/v1",
  apiKey: "sk-test",
  priority: "2",
  enabled: true,
  headers: "api-version: 2024-08-01-preview",
  anthropicBaseUrl: "https://api.minimaxi.com/anthropic",
  modelRows: [newModelRow({ clientId: "abab", upstreamId: "abab-6" })],
  textSpecs: ['{"protocol":"openai-chat"}'],
  protocolMode: "custom",
  upstreamDialects: ["chat", "anthropic"],
  routes: {
    "openai-chat": { kind: "passthrough" },
    "openai-responses": { kind: "route", dialect: "chat" },
    "anthropic-messages": { kind: "passthrough" },
    "gemini-generate": { kind: "unsupported" },
  },
  realtimeUrl: "wss://api.example.test/v1/realtime",
};

/** How the two call sites actually invoke the builder. */
const asCreate = (v: ProviderFormValues) =>
  buildProviderPayload(v, { nameFallback: "openai" });
const asEdit = (v: ProviderFormValues) => buildProviderPayload(v, { apiKey: v.apiKey || undefined });

describe("the request body is built in one place", () => {
  it("create and edit agree on every field they both send", () => {
    // The drift this file exists for was always a missing or extra key. Compare
    // the two bodies the same way the old bug appeared: one had `headers`, the
    // other did not.
    expect(Object.keys(asCreate(values)).sort()).toEqual(Object.keys(asEdit(values)).sort());
  });

  it("headers reach the body from either form", () => {
    // Create-only, and not sent at all by edit, used to mean "set once, never
    // changeable".
    expect(asCreate(values).headers).toEqual({ "api-version": "2024-08-01-preview" });
    expect(asEdit(values).headers).toEqual({ "api-version": "2024-08-01-preview" });
  });

  it("an empty headers box sends no field rather than an empty object", () => {
    const blank = { ...values, headers: "  \n  " };
    expect(asCreate(blank)).not.toHaveProperty("headers");
    expect(asEdit(blank)).not.toHaveProperty("headers");
  });

  it("the protocol mode, dialects, routes and model tables are always in the body", () => {
    const body = asEdit(values);
    expect(body.protocolMode).toBe("custom");
    expect(body.upstreamDialects).toEqual(["chat", "anthropic"]);
    expect(body.surfaceRoutes).toEqual(serializeRoutes(values.routes));
    expect(body.anthropicBaseUrl).toBe("https://api.minimaxi.com/anthropic");
    expect(body.textSpecs).toEqual(values.textSpecs);
    expect(body.modelMapping).toEqual({ abab: "abab-6" });
    // The retired face summary columns are never sent by the editor.
    expect(body).not.toHaveProperty("openaiEnabled");
    expect(body).not.toHaveProperty("anthropicEnabled");
    expect(body).not.toHaveProperty("upstreamFormat");
    expect(body).not.toHaveProperty("activeMode");
  });
});

describe("creating and editing differ only where they must", () => {
  it("an unnamed provider falls back to its template; editing has no fallback", () => {
    const blank = { ...values, name: "" };
    expect(asCreate(blank).name).toBe("openai");
    expect(asEdit(blank).name).toBe("");
  });

  it("a blank key is omitted, so a saved key survives an edit", () => {
    const blank = { ...values, apiKey: "" };
    expect(asCreate(blank)).not.toHaveProperty("apiKey");
    expect(asEdit(blank)).not.toHaveProperty("apiKey");
    expect(asCreate(values).apiKey).toBe("sk-test");
    expect(asEdit(values).apiKey).toBe("sk-test");
  });

  it("both forms send an empty protocol list so rules can be cleared", () => {
    const none = { ...values, textSpecs: [] };
    expect(asCreate(none).textSpecs).toEqual([]);
    expect(asEdit(none).textSpecs).toEqual([]);
  });

  it("a preset row keeps its declared upstream dialects", () => {
    const preset: ProviderRecord = {
      name: "x",
      kind: "anthropic",
      baseUrl: null,
      modelMapping: {},
      modelConfigs: {},
      enabled: true,
      protocolMode: "preset",
      upstreamDialects: ["anthropic"],
    };
    expect(upstreamDialectsFromProvider(preset)).toEqual(["anthropic"]);
    const routes = routesFromProvider(preset);
    expect(routes).toEqual(presetRoutes(["anthropic"]));
    const body = buildProviderPayload({
      ...values,
      kind: "anthropic",
      protocolMode: "preset",
      upstreamDialects: ["anthropic"],
      routes,
    });
    expect(body.protocolMode).toBe("preset");
    expect(body.upstreamDialects).toEqual(["anthropic"]);
    expect(body.surfaceRoutes).toEqual(serializeRoutes(presetRoutes(["anthropic"])));
    expect(body.kind).toBe("anthropic");
  });

  it("reports the effective routes for a stored row", () => {
    const stored: ProviderRecord = {
      name: "x",
      kind: "openai",
      baseUrl: null,
      modelMapping: {},
      modelConfigs: {},
      enabled: true,
      protocolMode: "custom",
      surfaceRoutes: serializeRoutes({
        ...presetRoutes(["chat"]),
        "anthropic-messages": { kind: "route", dialect: "chat" },
      }),
    };
    expect(routesFromProvider(stored)["anthropic-messages"]).toEqual({
      kind: "route",
      dialect: "chat",
    });
  });

  it("keeps the Anthropic surface native when the OpenAI side is routed to it", () => {
    // The whole point of the round trip: an operator routes the OpenAI surfaces
    // to an Anthropic vendor while the Anthropic surface stays native, saves,
    // and the row still says "native" instead of becoming translated.
    const routes = {
      "openai-chat": { kind: "route", dialect: "anthropic" } as const,
      "openai-responses": { kind: "route", dialect: "anthropic" } as const,
      "anthropic-messages": { kind: "passthrough" } as const,
      "gemini-generate": { kind: "route", dialect: "anthropic" } as const,
    };
    const body = buildProviderPayload({
      ...values,
      kind: "anthropic",
      protocolMode: "custom",
      upstreamDialects: ["anthropic"],
      routes,
    });
    expect(body.protocolMode).toBe("custom");
    expect(body.surfaceRoutes).toEqual(serializeRoutes(routes));
    expect(body.kind).toBe("anthropic");
  });

  it("headers round-trip through the form's text representation", () => {
    const headers = { "api-version": "2024-08-01-preview", "x-trace": "on" };
    expect(parseHeaders(headersToText(headers))).toEqual(headers);
    expect(parseHeaders("")).toBeUndefined();
    expect(parseHeaders("no-colon-here")).toBeUndefined();
  });
});

describe("neither modal keeps its own copy of the form", () => {
  it.each(MODALS)("%s renders the shared form", (_name, src) => {
    expect(src, "this modal does not render ProviderForm").toMatch(/<ProviderForm\b/);
  });

  it.each(MODALS)("%s holds no provider field state of its own", (_name, src) => {
    // The edit modal declared `name`, `baseUrl`, `apiKey`, `priority`, `enabled`,
    // `modelRows` and `textSpecs` as its own useState calls — the same set the
    // create modal declared. Now they live in the hook.
    for (const field of ["name", "baseUrl", "apiKey", "priority", "modelRows", "textSpecs", "enabled"]) {
      expect(src, `${_name} declares its own ${field} state`).not.toMatch(
        new RegExp(`\\[\\s*${field}\\s*,\\s*set[A-Z]\\w*\\s*\\]\\s*=\\s*useState`),
      );
    }
    expect(src, `${_name} does not use the shared hook`).toMatch(/useProviderForm\(/);
  });

  it.each(MODALS)("%s builds its body with the shared builder", (_name, src) => {
    expect(src, `${_name} hand-builds the full request body`).not.toMatch(
      /\banthropicBaseUrl:\s*faces\./,
    );
    expect(src, `${_name} does not call the shared builder`).toMatch(/buildPayload\(/);
  });

  it("the fields and the mode live in the shared form, once", () => {
    expect(FORM, "the shared form lost the mode switch").toMatch(/<ProviderModeSwitch\b/);
    expect(FORM, "the shared form lost the headers field").toMatch(/patch\(\{ headers:/);
    expect(HOOK, "the hook no longer validates the protocol list").toMatch(/validateTextSpecs/);
  });

  it("the modes are alternatives: one block each, never both", () => {
    // Preset shows the dialect declaration and derived route preview; custom
    // shows the explicit route table and the parameter rules. Rendering them
    // together is what made them contradict each other. A branch makes one
    // impossible.
    expect(FORM).toMatch(
      /protocolMode === "preset"[\s\S]{0,600}<ProviderUpstreamDialects[\s\S]{0,400}<ProviderPresetPreview/,
    );
    expect(FORM).toMatch(
      /protocolMode === "custom"[\s\S]{0,600}<ProviderSurfaceRoutes[\s\S]{0,500}<ProviderInterfacesList/,
    );
    // Both passthrough and preset show the dialect picker and its preview;
    // the explicit table and rule list belong to custom only.
    for (const name of ["ProviderUpstreamDialects", "ProviderPresetPreview"]) {
      expect((FORM.match(new RegExp(`<${name}[\\s>]`, "g")) ?? []).length, name).toBe(2);
    }
    for (const name of ["ProviderSurfaceRoutes", "ProviderInterfacesList"]) {
      expect((FORM.match(new RegExp(`<${name}[\\s>]`, "g")) ?? []).length, name).toBe(1);
    }
    const custom = FORM.slice(
      FORM.indexOf('{protocolMode === "custom" && ('),
      FORM.indexOf('{protocolMode === "passthrough"'),
    );
    expect(custom).toContain("ProviderSurfaceRoutes");
    expect(custom).toContain("ProviderInterfacesList");
    expect(custom, "the custom branch renders the dialect picker too").not.toContain(
      "ProviderUpstreamDialects",
    );
  });

  it("the protocol fields are written from the form values, not a second source", () => {
    expect(FORM).toMatch(/anthropicBaseUrl=\{values\.anthropicBaseUrl\}/);
    expect(PAYLOAD).toMatch(/protocolMode: values\.protocolMode/);
    expect(PAYLOAD).toMatch(/upstreamDialects: values\.upstreamDialects/);
    expect(PAYLOAD).toMatch(/surfaceRoutes: serializeRoutes\(values\.routes\)/);
    expect(PAYLOAD).not.toMatch(/openaiEnabled/);
    expect(PAYLOAD).not.toMatch(/anthropicEnabled/);
  });
});

describe("the mode is a saved value, not a view", () => {
  it("whichever mode is open, the body carries it", () => {
    for (const mode of ["preset", "custom", "passthrough"] as const) {
      expect(asEdit({ ...values, protocolMode: mode }).protocolMode).toBe(mode);
      expect(asCreate({ ...values, protocolMode: mode }).protocolMode).toBe(mode);
    }
  });

  it("the inactive configuration still goes with it", () => {
    // Switching to preset must park the rules, not drop them: a payload that
    // omitted the list would lose the configuration on save.
    const preset = { ...values, protocolMode: "preset" as const };
    expect(asEdit(preset).textSpecs).toEqual(values.textSpecs);
  });

  it("the hook keeps no second mode state to fall out of step with", () => {
    expect(HOOK, "the hook holds the mode beside the values").not.toMatch(
      /\[\s*mode\s*,\s*setMode\s*\]\s*=\s*useState/,
    );
    expect(HOOK, "the hook no longer reads the mode off the values").toMatch(
      /const protocolMode = values\.protocolMode/,
    );
    expect(HOOK, "setProtocolMode does not write to the values").toMatch(
      /return \{ \.\.\.prev, protocolMode: next, routes \}/,
    );
  });
});

describe("each mode's block says what it is for", () => {
  it("the route table is about which endpoints answer, and how", () => {
    const routes = read(
      "src", "app", "(admin)", "admin", "providers", "ProviderSurfaceRoutes.tsx",
    );
    // One row per surface, and three answers each.
    expect(routes).toMatch(/SURFACES\.map\(/);
    expect(routes).toContain("admin.providers.routes.unsupported");
    expect(routes).toContain("admin.providers.routes.passthrough");
    expect(routes).toContain("admin.providers.routes.route");
    // It is the only place the Anthropic base URL is set for custom routes.
    expect(routes).toMatch(/anthropicBaseUrl/);
    // No rules here — that is the rules list's job.
    expect(routes).not.toMatch(/textSpec/);
  });

  it("the rules list is one flat row per interface, and always all of them", () => {
    const list = read(
      "src", "app", "(admin)", "admin", "providers", "ProviderInterfacesList.tsx",
    );
    expect(list).toMatch(/SURFACES\.map\(/);
    // No grouping by face: with no switch beside it, a heading that says "these
    // answer" is one more thing that reads as a control.
    expect(list).not.toMatch(/s\.face ===/);
    // And no filtering against the face flags — the list cannot be narrowed by
    // a switch the user cannot see in this mode.
    expect(list).not.toMatch(/faceOn/);
  });

  it("neither block carries the other's job", () => {
    const routes = read(
      "src", "app", "(admin)", "admin", "providers", "ProviderSurfaceRoutes.tsx",
    );
    const list = read(
      "src", "app", "(admin)", "admin", "providers", "ProviderInterfacesList.tsx",
    );
    expect(routes, "the route block is editing rules").not.toMatch(/textSpecs/);
    expect(list, "the rules list is switching interfaces").not.toMatch(/openaiEnabled/);
  });

  it("the count of configured rules is computed, not written", () => {
    const list = read(
      "src", "app", "(admin)", "admin", "providers", "ProviderInterfacesList.tsx",
    );
    expect(list).toMatch(/SURFACES\.filter\(\(s\) => ruleFor\(textSpecs, s\.id\) !== undefined\)\.length/);
    expect(list).toMatch(/allConfigured", \{ n: SURFACES\.length \}/);
  });
});
