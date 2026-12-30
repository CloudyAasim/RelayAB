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
const CARD = read("src", "app", "(user)", "dashboard", "assistant", "SecureKeyCard.tsx");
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
    // The approval body carries only the decision.
    expect(code).toMatch(/body: JSON\.stringify\(\{ decision \}\)/);
    expect(code).not.toMatch(/body: JSON\.stringify\(\{ decision, \.\.\.\(apiKey/);
  });

  it("explains that the secure input box supplied the key instead", () => {
    expect(PANEL).toContain("actions.secureKeyNote");
    expect(PANEL).toContain("CREATE_KINDS.has(a.kind)");
  });

  it("the apply route refuses a plaintext apiKey on the decision body", () => {
    expect(ROUTE).toContain("unexpected_api_key");
    expect(ROUTE).toContain("apiKey: z.string().max(400).optional()");
    expect(ROUTE).not.toContain("parsed.data.apiKey!");
  });
});

describe("the secure key input is a separate encrypted path", () => {
  it("the card posts the secret only to the secure-keys endpoint", () => {
    expect(CARD).toContain("/api/assistant/secure-keys/");
    expect(CARD).toContain('type="password"');
    expect(CARD).toMatch(/JSON\.stringify\(\{ secret: value \}\)/);
    // The secret never enters the chat send body.
    const chat = read(
      "src",
      "app",
      "(user)",
      "dashboard",
      "assistant",
      "AssistantChat.tsx",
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
