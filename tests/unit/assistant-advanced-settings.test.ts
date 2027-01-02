/**
 * tests/unit/assistant-advanced-settings.test.ts
 *
 * Advanced assistant configuration: a custom system prompt, extra request
 * headers and free-form request fields, persisted and actually sent.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import {
  getAssistantSettings,
  saveAssistantSettings,
} from "@/lib/db/assistant";
import { resolveAssistantConfig } from "@/lib/assistant/config";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

const SQLITE = read("src", "lib", "db", "sqlite.ts");
const SCHEMA = read("src", "lib", "assistant", "schema.ts");
const DB = read("src", "lib", "db", "assistant.ts");
const ROUTE = read("src", "app", "api", "assistant", "settings", "route.ts");
const CONTRACTS = read("src", "lib", "api", "contracts", "assistant.ts");
const CONFIG = read("src", "lib", "assistant", "config.ts");
const CLIENT = read("src", "lib", "assistant", "client.ts");
const CHAT = read("src", "lib", "assistant", "chat.ts");
const CHAT_ROUTE = read("src", "app", "api", "assistant", "chat", "route.ts");
const PANEL = read("src", "app", "(user)", "dashboard", "assistant", "AssistantSettingsPanel.tsx");
const UI = [
  read("src", "features", "assistant", "hooks", "useAssistantSession.ts"),
  read("src", "features", "assistant", "components", "Conversation.tsx"),
  read("src", "features", "assistant", "components", "AssistantDrawers.tsx"),
  read("src", "features", "assistant", "components", "AssistantHistoryPane.tsx"),
].join("\n");
const DICT = read("src", "lib", "i18n", "dict.ts");

beforeEach(() => {
  __resetDbForTest();
});

async function seedUser() {
  return (await createUser({
    username: "advanceduser",
    password: "correct horse battery",
    displayName: "Advanced User",
  }))!;
}

describe("advanced request settings persist", () => {
  it("stores system prompt, extra headers and extra params", async () => {
    const user = await seedUser();
    await saveAssistantSettings(user.id, {
      baseUrl: "",
      model: "",
      credentialMode: "account",
      accountModel: "gpt-4o",
      systemPrompt: "  Be concise.  ",
      extraHeaders: { "X-Org": "acme" },
      extraParams: { seed: 42, top_k: 20 },
    });
    const stored = await getAssistantSettings(user.id);
    expect(stored?.systemPrompt).toBe("Be concise.");
    expect(stored?.extraHeaders).toEqual({ "X-Org": "acme" });
    expect(stored?.extraParams).toEqual({ seed: 42, top_k: 20 });

    const config = resolveAssistantConfig(stored);
    expect(config.request).toEqual({
      systemPrompt: "Be concise.",
      extraHeaders: { "X-Org": "acme" },
      extraParams: { seed: 42, top_k: 20 },
    });
  });

  it("blank clears the prompt and null resets the params", async () => {
    const user = await seedUser();
    await saveAssistantSettings(user.id, {
      baseUrl: "",
      model: "",
      credentialMode: "account",
      accountModel: "gpt-4o",
      systemPrompt: "Hello",
      extraParams: { seed: 1 },
    });
    await saveAssistantSettings(user.id, {
      baseUrl: "",
      model: "",
      credentialMode: "account",
      accountModel: "gpt-4o",
      systemPrompt: "   ",
      extraParams: null,
    });
    const stored = await getAssistantSettings(user.id);
    expect(stored?.systemPrompt).toBeNull();
    expect(stored?.extraParams).toEqual({});
  });

  it("has schema columns", () => {
    expect(SQLITE).toContain("system_prompt");
    expect(SQLITE).toContain("extra_params");
    expect(SCHEMA).toContain("systemPrompt: z.string().max(8000)");
    expect(SCHEMA).toContain("extraParams: z.record(z.string(), z.unknown())");
    expect(DB).toContain("system_prompt");
    expect(DB).toContain("extra_params");
  });
});

describe("advanced settings reach the upstream request", () => {
  it("the route validates headers and size", () => {
    expect(CONTRACTS).toContain("systemPrompt: z.string().max(8000).nullable().optional()");
    expect(CONTRACTS).toContain("extraParams: z.record(z.string(), z.unknown()).nullable().optional()");
    expect(ROUTE).toContain("bad_headers");
    expect(ROUTE).toContain("bad_params");
    expect(ROUTE).toContain("16_000");
  });

  it("extra params merge into the request body before typed fields win", () => {
    expect(CLIENT).toContain("...(opts.extraParams ?? {})");
    expect(CLIENT.indexOf("...(opts.extraParams ?? {})")).toBeLessThan(CLIENT.indexOf("model: opts.model"));
    expect(CLIENT).toContain("extraParams?: Record<string, unknown>");
  });

  it("the chat passes both settings paths", () => {
    expect(CHAT).toContain("settings.systemPrompt");
    expect(CHAT).toContain("settings.extraParams");
    expect(CHAT).toContain("upstream.systemPrompt");
    expect(CHAT).toContain("upstream.extraParams");
    expect(CHAT).toContain("opts.requestConfig?.systemPrompt");
    expect(CHAT).toContain("opts.requestConfig?.extraParams");
    expect(CONFIG).toContain("request: AssistantRequestConfig");
    expect(CHAT_ROUTE).toContain("requestConfig: config.request");
  });

  it("the panel edits, validates and sends all three fields", () => {
    expect(PANEL).toContain("assistant.settings.requestAdvanced");
    expect(PANEL).toContain("useState(false)");
    expect(PANEL).toContain("open={advancedOpen}");
    expect(PANEL).toContain("<summary className=\"cursor-pointer text-sm font-medium text-foreground\">");
    expect(PANEL).toContain("assistant-system-prompt");
    expect(PANEL).toContain("assistant-extra-headers");
    expect(PANEL).toContain("assistant-extra-params");
    expect(PANEL).toContain("function parseAdvancedJson");
    expect(PANEL).toContain("systemPrompt: systemPrompt.trim() || null");
    expect(PANEL).toContain("extraHeaders:");
    expect(PANEL).toContain("extraParams:");
  });

  for (const key of [
    "assistant.settings.requestAdvanced",
    "assistant.settings.systemPrompt",
    "assistant.settings.extraHeaders",
    "assistant.settings.extraParams",
    "assistant.settings.jsonObjectInvalid",
    "assistant.settings.jsonHeadersInvalid",
  ]) {
    it(`labels ${key} in both languages`, () => {
      const occurrences = DICT.split(`"${key}":`).length - 1;
      expect(occurrences).toBe(2);
    });
  }
});

describe("chat transcript tools", () => {
  it("copies messages and filters history, without the Markdown export button", () => {
    expect(UI).toContain("assistant.copyMessage");
    expect(UI).not.toContain("assistant.exportMarkdown");
    expect(UI).not.toContain("exportConversation");
    expect(UI).toContain("assistant.searchThreadsPlaceholder");
    expect(UI).toContain("threadQuery");
  });
});
