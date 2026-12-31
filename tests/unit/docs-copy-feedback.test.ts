/**
 * Regression coverage for the docs/plans/protocol copy controls.
 *
 * The old controls either used a native alert on rejection or swallowed the
 * failure. The shared controller now owns the state machine so retries, stale
 * timers, unavailable clipboards and focused/manual-copy fallbacks behave the
 * same everywhere.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  CopyFeedbackController,
  type CopyStatus,
} from "@/components/docs/use-copy-feedback";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

const HOOK = read("src", "components", "docs", "use-copy-feedback.ts");
const FEEDBACK = read("src", "components", "docs", "CopyFeedback.tsx");
const COPY_BUTTON = read("src", "components", "docs", "CopyButton.tsx");
const COPY_BUTTONS = read("src", "components", "docs", "CopyButtons.tsx");
const USER_DOCS = read("src", "components", "docs", "UserDocsApp.tsx");
const DOCS = read("src", "app", "(user)", "dashboard", "docs", "DocsContent.tsx");
const CONCISE = read("src", "app", "(user)", "dashboard", "docs", "DocsContentConcise.tsx");
const PLAN = read("src", "app", "(user)", "dashboard", "plans", "PlanCard.tsx");
const TERMINAL = read("src", "app", "ProtocolTerminal.tsx");
const SPEC = read("src", "components", "docs", "SpecCheckReference.tsx");
const PROTOCOL = read("src", "components", "docs", "ProtocolReference.tsx");
const PARAMETERS = read("src", "app", "(user)", "dashboard", "docs", "DocsParameters.tsx");

function harness() {
  const statuses: CopyStatus[] = [];
  const controller = new CopyFeedbackController((status) => statuses.push(status), 1500);
  return { statuses, controller };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("copy feedback state machine", () => {
  it("does not claim success when the clipboard is unavailable", async () => {
    vi.stubGlobal("navigator", {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { statuses, controller } = harness();

    await expect(controller.copy("not a real secret")).resolves.toBe(false);
    expect(statuses).toEqual(["copying", "failed"]);
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    controller.dispose();
  });

  it("does not claim success when the clipboard rejects", async () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn(async () => { throw new Error("denied"); }) },
    });
    const { statuses, controller } = harness();

    await expect(controller.copy("value")).resolves.toBe(false);
    expect(statuses).toEqual(["copying", "failed"]);
    controller.dispose();
  });

  it("allows a retry after failure and resets only after the successful timer", async () => {
    vi.useFakeTimers();
    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error("denied"))
      .mockResolvedValueOnce(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { statuses, controller } = harness();

    await controller.copy("value");
    expect(statuses).toEqual(["copying", "failed"]);
    await controller.copy("value");
    expect(statuses.slice(-2)).toEqual(["copying", "copied"]);
    vi.advanceTimersByTime(1499);
    expect(statuses.at(-1)).toBe("copied");
    vi.advanceTimersByTime(1);
    expect(statuses.at(-1)).toBe("idle");
    controller.dispose();
  });

  it("clears the previous timer so an older copy cannot reset newer feedback", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => {}) } });
    const { statuses, controller } = harness();

    await controller.copy("first");
    vi.advanceTimersByTime(1000);
    await controller.copy("second");

    // The first timer would fire at t=1500. It must not clear the second copy.
    vi.advanceTimersByTime(1000);
    expect(statuses.at(-1)).toBe("copied");
    vi.advanceTimersByTime(499);
    expect(statuses.at(-1)).toBe("copied");
    vi.advanceTimersByTime(1);
    expect(statuses.at(-1)).toBe("idle");
    controller.dispose();
  });

  it("ignores an older promise that settles after a newer failure", async () => {
    let resolveFirst!: () => void;
    const first = new Promise<void>((resolve) => {
      resolveFirst = resolve;
    });
    const writeText = vi
      .fn()
      .mockImplementationOnce(() => first)
      .mockImplementationOnce(async () => { throw new Error("denied"); });
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { statuses, controller } = harness();

    const older = controller.copy("first");
    await expect(controller.copy("second")).resolves.toBe(false);
    expect(statuses.at(-1)).toBe("failed");
    resolveFirst();
    await expect(older).resolves.toBe(false);
    expect(statuses.at(-1)).toBe("failed");
    controller.dispose();
  });
});

describe("every scoped copy surface shares one feedback path", () => {
  it("has no native alert or hand-written clipboard call left", () => {
    for (const [name, source] of [
      ["CopyButtons", COPY_BUTTONS],
      ["UserDocsApp", USER_DOCS],
      ["DocsContent", DOCS],
      ["DocsContentConcise", CONCISE],
      ["PlanCard", PLAN],
      ["ProtocolTerminal", TERMINAL],
    ] as const) {
      expect(source, `${name} still uses alert()`).not.toMatch(/\balert\(/);
      expect(source, `${name} still calls navigator.clipboard directly`).not.toContain(
        "navigator.clipboard",
      );
    }
    expect(HOOK).not.toMatch(/console\./);
    expect(HOOK).not.toMatch(/\balert\(/);
  });

  it("renders a readable, focusable, retryable failure state in place", () => {
    expect(FEEDBACK).toContain('role="alert"');
    expect(FEEDBACK).toContain("break-words");
    expect(COPY_BUTTON).toContain("useCopyFeedback");
    expect(COPY_BUTTON).toContain("CopyFeedback");
    expect(COPY_BUTTON).toContain("aria-busy");
    expect(COPY_BUTTONS).toContain("<CopyButton");

    for (const [name, source] of [
      ["UserDocsApp", USER_DOCS],
      ["DocsContent", DOCS],
      ["DocsContentConcise", CONCISE],
      ["PlanCard", PLAN],
      ["ProtocolTerminal", TERMINAL],
    ] as const) {
      expect(source, `${name} lost its injected failure feedback`).toMatch(
        /CopyFeedback|useCopyFeedback|SharedCopyButton|CopyButton/,
      );
    }
    expect(USER_DOCS).toContain("onClick={copyPage}");
    expect(USER_DOCS).toContain("CopyFeedback");
    expect(USER_DOCS).not.toContain("setCopied");
    expect(DOCS).not.toContain("setCopied");
    expect(CONCISE).not.toContain("setCopied");
    expect(PLAN).toContain("onClick={() => void copy(endpoint.url)}");
    expect(TERMINAL).toContain("onClick={() => void copy(active.code)}");
  });

  it("keeps long URLs and code blocks inside the mobile column", () => {
    expect(PLAN).toContain("select-all break-all");
    expect(TERMINAL).toContain("min-w-0 break-all");
    expect(TERMINAL).toContain("max-w-full overflow-x-auto");
    expect(DOCS).toContain("max-w-full overflow-x-auto");
    expect(CONCISE).toContain("max-w-full overflow-x-auto");
    expect(SPEC).toContain("max-w-full overflow-auto");
    expect(PROTOCOL).toContain("prose-pre:max-w-full");
    expect(PROTOCOL).toContain("prose-pre:overflow-x-auto");
    expect(PARAMETERS).toContain("prose-pre:max-w-full");
    expect(PARAMETERS).toContain("prose-pre:overflow-x-auto");
    expect(USER_DOCS).toContain("min-w-0");
  });
});
