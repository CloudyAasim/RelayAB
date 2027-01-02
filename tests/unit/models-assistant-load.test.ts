/**
 * tests/unit/models-assistant-load.test.ts
 *
 * Phase-2 load reduction: the test bench keeps text/media/search with real
 * protocol params but compact empty notices and collapsed advanced fields; the
 * assistant empty session focuses the main task with fewer suggestion chips,
 * the composer respects the keyboard safe area, and the chat fits the 56px
 * desktop worktop bar. Streaming/cancellation and drawer access are untouched.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
const workspace = read("src", "app", "(user)", "dashboard", "models", "ModelsWorkspace.tsx");
const model = read("src", "app", "(user)", "dashboard", "models", "ModelTester.tsx");
const media = read("src", "app", "(user)", "dashboard", "models", "MediaTester.tsx");
const search = read("src", "app", "(user)", "dashboard", "models", "SearchTester.tsx");
const chat = read("src", "app", "(user)", "dashboard", "assistant", "AssistantChat.tsx");
const shellSource = readFileSync(join(process.cwd(), "src", "components", "layouts", "AuthenticatedLayout.tsx"), "utf8");
const composer = read("src", "features", "assistant", "components", "Composer.tsx");
const conversation = read("src", "features", "assistant", "components", "Conversation.tsx");

describe("test bench: three functions, less noise", () => {
  it("keeps text/media/search tabs and real protocol testers", () => {
    expect(workspace).toContain("<ModelTester");
    expect(workspace).toContain("<MediaTester");
    expect(workspace).toContain("<SearchTester");
    expect(workspace).toContain('role="tablist"');
  });
  it("advanced parameters stay collapsed behind details", () => {
    expect(model).toContain("<details");
    expect(media).toContain("<details");
  });
  it("empty notices are compact, not huge repeated blocks", () => {
    expect(model).toContain("bg-muted/30 px-3 py-2 text-xs");
    expect(search).toContain('<p className="text-xs text-muted-foreground">{labels.empty}</p>');
    expect(media).toContain("bg-muted/30 px-3 py-2 text-xs");
  });
});

describe("assistant: focus, safe area, reachable controls", () => {
  it("empty session offers at most three suggestion chips", () => {
    expect(conversation).toContain("suggestions.slice(0, 3)");
  });
  it("composer pads for the on-screen keyboard / safe area", () => {
    expect(composer).toContain("pb-[calc(0.5rem+env(safe-area-inset-bottom))]");
  });
  it("chat fits the 48px mobile and 56px desktop worktop bar", () => {
    expect(chat).toContain("flex h-full min-h-0 w-full flex-col");
    expect(shellSource).toContain('"min-h-0 flex-1 overflow-hidden p-0"');
  });
  it("history / settings / pending / stop remain reachable", () => {
    expect(chat).toContain("setHistoryOpen");
    expect(chat).toContain("setSettingsOpen");
    expect(chat).toContain("setPendingOpen");
    expect(composer).toContain("stopTurn");
  });
});

describe("final review: real split, merged guidance, light contrast", () => {
  const model = read("src", "app", "(user)", "dashboard", "models", "ModelTester.tsx");
  const composer = read("src", "features", "assistant", "components", "Composer.tsx");
  const badge = read("src", "components", "ui", "Badge.tsx");
  const usage = read("src", "components", "usage", "UsageAccountSummary.tsx");
  const media = read("src", "features", "admin", "providers", "media", "MediaProvidersPage.tsx");

  it("text tester splits form | results on wide screens, linear on phones", () => {
    expect(model).toContain("lg:grid lg:grid-cols-2 lg:items-start lg:gap-6");
    expect(model).toContain("<CallInspector");
    expect(model).toContain("<details");
  });
  it("composer shows a single compact guidance, buttons/links preserved", () => {
    expect(composer).toContain("{(accountCredentialBlocked || missingUpstream) && (");
    expect(composer).toContain("activateCredential()");
    expect(composer).toContain("setSettingsOpen(true)");
    expect(composer).not.toContain("assistant.credential.chatBannerMissing");
  });
  it("pale warning backgrounds use readable foreground in light, keep dark", () => {
    for (const src of [badge, usage, composer]) {
      expect(src).not.toContain("text-warning-foreground");
    }
    expect(badge).toContain("bg-warning/10 text-foreground dark:text-warning");
    expect(usage).toContain("bg-warning/15 text-foreground dark:text-warning");
  });
  it("media uses the workspace; names truncate, capabilities live in the detail", () => {
    expect(media).toContain("<ProviderWorkspace");
    expect(media).toContain("servedCapabilities");
    const ws = read("src", "components", "shared", "ProviderWorkspace.tsx");
    expect(ws).toContain("min-w-0 flex-1 truncate");
    const frame = read("src", "components", "shared", "ProviderDetailFrame.tsx");
    expect(frame).toContain("flex flex-wrap items-center gap-2");
  });
});
