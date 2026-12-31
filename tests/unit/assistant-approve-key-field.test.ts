/**
 * tests/unit/assistant-approve-key-field.test.ts
 *
 * The pending-change panel must never ask for, hold, or send a plaintext API
 * key. Keys are entered through the assistant's secure input box (SecureKeyCard
 * → /api/assistant/secure-keys/[id]), encrypted server-side, and referenced by
 * an opaque `apiKeyRef`; this file pins that separation.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), "utf-8");
const PANEL = read("src", "app", "(user)", "dashboard", "assistant", "PendingActions.tsx");
const ROUTE = read("src", "app", "api", "assistant", "actions", "[id]", "route.ts");
const CONTRACTS = read("src", "lib", "api", "contracts", "assistant.ts");
const CARD = read("src", "app", "(user)", "dashboard", "assistant", "SecureKeyCard.tsx");
const API = read("src", "features", "assistant", "api.ts");
const SECURE_ROUTE = read(
  "src",
  "app",
  "api",
  "assistant",
  "secure-keys",
  "[id]",
  "route.ts",
);

describe("the pending-change panel never handles the key", () => {
  it("has no key input, no key draft state, and sends only the decision", () => {
    const code = PANEL.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toContain('type="password"');
    expect(code).not.toContain("actions.apiKeyLabel");
    expect(code).not.toContain("keys[id]");
    expect(code).not.toMatch(/localStorage\.|sessionStorage\./);
    // The approval body carries only the decision; the transport lives in the domain client.
    expect(code).toContain("assistantApi.actions.decide(id, decision)");
    const decide = API.slice(API.indexOf("decide:"), API.indexOf("secureKeys:"));
    expect(decide).toContain("body: { decision }");
    expect(decide).not.toMatch(/apiKey/);
  });

  it("explains that the secure input box supplied the key instead", () => {
    expect(PANEL).toContain("actions.secureKeyNote");
    expect(PANEL).toContain("CREATE_KINDS.has(a.kind)");
  });

  it("the apply route refuses a plaintext apiKey on the decision body", () => {
    expect(ROUTE).toContain("unexpected_api_key");
    expect(ROUTE).toContain("AssistantActionDecisionSchema");
    expect(CONTRACTS).toContain("apiKey: z.string().max(400).optional()");
    expect(ROUTE).not.toContain("parsed.data.apiKey!");
  });
});

describe("the secure key input is a separate encrypted path", () => {
  it("the card posts the secret only to the secure-keys endpoint", () => {
    expect(CARD).toContain("assistantApi.secureKeys.submit(");
    expect(CARD).toContain('type="password"');
    expect(API).toContain("/api/assistant/secure-keys/");
    expect(API).toMatch(/submit:[\s\S]{0,260}?body: \{ secret \}/);
    // The secret never enters the chat send body.
    const chat = read(
      "src",
      "features",
      "assistant",
      "components",
      "Conversation.tsx",
    );
    expect(chat).toContain("SecureKeyCard");
    expect(chat).toContain("assistant.secureKey.continueMessage");
    expect(chat).not.toMatch(/value=\{secret\}/);
  });

  it("the secure-key route stores and returns metadata only, never the secret", () => {
    expect(SECURE_ROUTE).toContain("storeSecureKeySecret");
    expect(SECURE_ROUTE).toContain("toPublicSecureKey");
    expect(SECURE_ROUTE).not.toMatch(/return .*secret/i);
  });

  it("the assistant tool returns only a keyId", () => {
    const tools = read("src", "lib", "assistant", "tools.ts");
    expect(tools).toContain("request_secure_key");
    expect(tools).toContain("SECURE_KEY_MARKER");
    expect(tools).not.toContain("encryptedSecret");
    expect(tools).not.toMatch(/readSecureKeySecret|assistant_secure_keys/);
  });
});
