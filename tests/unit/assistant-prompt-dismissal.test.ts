/**
 * Dismissing the dashboard's "enable the AI assistant key" prompt.
 *
 * Two different intents:
 *  - "不再提示" (mute): the account never sees the prompt again.
 *  - the close button: hides it until the key is next enabled and switched off
 *    again, so an enable → disable cycle brings the reminder back once.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import {
  createAssistantCredential,
  getAssistantPromptPrefs,
  setAssistantCredentialEnabled,
  setAssistantPromptClosed,
  setAssistantPromptMuted,
} from "@/lib/db/assistant-keys";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

beforeEach(() => {
  __resetDbForTest();
});

async function seedUser() {
  return (await createUser({
    username: "promptuser",
    password: "correct horse battery",
    displayName: "Prompt User",
  }))!;
}

describe("assistant prompt dismissal preferences", () => {
  it("starts undismissed", async () => {
    const user = await seedUser();
    expect(await getAssistantPromptPrefs(user.id)).toEqual({ muted: false, closed: false });
  });

  it("mute is account-level and survives enable/disable cycles", async () => {
    const user = await seedUser();
    await setAssistantPromptMuted(user.id);
    expect((await getAssistantPromptPrefs(user.id)).muted).toBe(true);
    await createAssistantCredential(user.id);
    await setAssistantCredentialEnabled(user.id, false);
    await setAssistantCredentialEnabled(user.id, true);
    await setAssistantCredentialEnabled(user.id, false);
    const prefs = await getAssistantPromptPrefs(user.id);
    expect(prefs.muted).toBe(true);
  });

  it("the close button lasts until the credential is next enabled", async () => {
    const user = await seedUser();
    await setAssistantPromptClosed(user.id);
    expect((await getAssistantPromptPrefs(user.id)).closed).toBe(true);

    // Enabling clears the temporary close, so the later switch-off prompts again.
    await createAssistantCredential(user.id);
    expect((await getAssistantPromptPrefs(user.id)).closed).toBe(false);
    await setAssistantCredentialEnabled(user.id, false);
    expect((await getAssistantPromptPrefs(user.id)).closed).toBe(false);

    // Closing again then enabling explicitly clears it too.
    await setAssistantPromptClosed(user.id);
    await setAssistantCredentialEnabled(user.id, true);
    expect((await getAssistantPromptPrefs(user.id)).closed).toBe(false);
  });
});

describe("the prompt surfaces both dismiss actions", () => {
  const prompt = read("src", "app", "(user)", "dashboard", "AssistantCredentialPrompt.tsx");
  const keysPage = read("src", "app", "(user)", "dashboard", "keys", "page.tsx");
  const route = read("src", "app", "api", "assistant", "credentials", "route.ts");
  const store = read("src", "lib", "assistant", "credential-store.ts");
  const dict = read("src", "lib", "i18n", "dict.ts");
  const actions = read("src", "app", "(user)", "dashboard", "AssistantKeyActions.tsx");

  it("offers a close button and a don't-show-again action", () => {
    expect(prompt).toContain('dismissPrompt("close_prompt")');
    expect(prompt).toContain('dismissPrompt("mute_prompt")');
    expect(prompt).toContain("dashboard.assistantKey.promptClose");
    expect(prompt).toContain("dashboard.assistantKey.promptNever");
    expect(prompt).toContain("if (!needs || muted || closed) return null;");
    expect(prompt).toContain("state.promptMuted");
    expect(prompt).toContain("state.promptClosed");
  });

  it("persists both actions through the credentials route", () => {
    expect(route).toContain('"mute_prompt"');
    expect(route).toContain('"close_prompt"');
    expect(route).toContain("setAssistantPromptMuted");
    expect(route).toContain("setAssistantPromptClosed");
    expect(store).toContain('"mute_prompt"');
    expect(store).toContain('"close_prompt"');
  });

  it("the dashboard keeps the saved dismissal state for the row hint", () => {
    expect(keysPage).toContain("getAssistantPromptPrefs(sessionUser.id)");
    expect(keysPage).toContain("assistantPromptSuppressed");
    expect(keysPage).toContain("!assistantCredentialUsable && !assistantPromptSuppressed");
  });

  it("keeps a single row action even when the hint is suppressed", () => {
    // Dismissal quietens the hint, never the one create/enable entry in the row.
    expect(actions).toContain("needsCredential && (");
    expect(actions).not.toContain("needsCredential && !promptSuppressed");
    expect(keysPage).not.toContain("<AssistantCredentialPrompt");
  });

  it("has labels in both languages", () => {
    expect(dict).toContain('"dashboard.assistantKey.promptClose": "关闭"');
    expect(dict).toContain('"dashboard.assistantKey.promptNever": "不再提示"');
    expect(dict).toContain('"dashboard.assistantKey.promptClose": "Close"');
    expect(dict).toContain('"dashboard.assistantKey.promptNever": "Don');
  });
});
