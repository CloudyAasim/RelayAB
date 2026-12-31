/**
 * Copy feedback for the search tester, request inspector and license page.
 *
 * These three surfaces previously either swallowed a rejected clipboard write
 * or showed success before the write resolved. They now share the docs copy
 * controller, while the inspector's redaction and each surface's original
 * clipboard payload are kept intact.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CopyFeedbackController, type CopyStatus } from "@/components/docs/use-copy-feedback";
import { buildCurl, redactHeaders, type CallRecord } from "@/app/(user)/dashboard/models/CallInspector";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

const LICENSE = read("src", "app", "license", "LicenseText.tsx");
const INSPECTOR = read("src", "app", "(user)", "dashboard", "models", "CallInspector.tsx");
const SEARCH = read("src", "app", "(user)", "dashboard", "models", "SearchTester.tsx");

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("search, inspector and license copy feedback", () => {
  it("license copies its exact text through the shared CopyButton", () => {
    expect(LICENSE).toContain('import { CopyButton } from "@/components/docs/CopyButton"');
    expect(LICENSE).toContain("value={text}");
    expect(LICENSE).toContain('label={t("license.copy")}');
    expect(LICENSE).toContain('copiedLabel={t("license.copied")}');
    expect(LICENSE).toContain('failedLabel={t("docs.copy.failed")}');
    expect(LICENSE).not.toMatch(/\balert\(/);
    expect(LICENSE).not.toContain("navigator.clipboard");
  });

  it("search tester copies the same Markdown payload and renders a retryable failure", () => {
    expect(SEARCH).toContain("useCopyFeedback");
    expect(SEARCH).toContain("CopyFeedback");
    expect(SEARCH).toContain('copyResults(\n                        searchResultsToMarkdown(query, test.results, { provider: test.provider }),');
    expect(SEARCH).toContain('aria-busy={copyStatus === "copying" || undefined}');
    expect(SEARCH).toContain('message={t("docs.copy.failed")}');
    expect(SEARCH).toContain("resetCopy();");
    expect(SEARCH).not.toMatch(/\balert\(/);
    expect(SEARCH).not.toContain("navigator.clipboard");
    expect(SEARCH).not.toContain("setCopied");
  });

  it("request inspector keeps its redacted copy payload and failure feedback", () => {
    expect(INSPECTOR).toContain("useCopyFeedback");
    expect(INSPECTOR).toContain("CopyFeedback");
    expect(INSPECTOR).toContain("text={buildCurl(call)}");
    expect(INSPECTOR).toContain("text={responseText}");
    expect(INSPECTOR).toContain("aria-busy={status === \"copying\" || undefined}");
    expect(INSPECTOR).toContain('failedLabel={t("docs.copy.failed")}');
    expect(INSPECTOR).not.toMatch(/\balert\(/);
    expect(INSPECTOR).not.toContain("navigator.clipboard");
    expect(INSPECTOR).not.toContain("setCopied");

    const call: CallRecord = {
      method: "POST",
      url: "https://example.test/v1/chat/completions",
      headers: {
        Authorization: "Bearer sk-raw-secret",
        "X-API-Key": "raw-api-key",
        "Content-Type": "application/json",
      },
      body: { model: "test", messages: [] },
    };
    expect(redactHeaders(call.headers)).toMatchObject({
      "Content-Type": "application/json",
    });
    expect(JSON.stringify(redactHeaders(call.headers))).not.toContain("sk-raw-secret");
    expect(JSON.stringify(redactHeaders(call.headers))).not.toContain("raw-api-key");
    const curl = buildCurl(call);
    expect(curl).toContain("Authorization: Bearer $API_KEY");
    expect(curl).toContain("X-API-Key: $API_KEY");
    expect(curl).not.toContain("sk-raw-secret");
    expect(curl).not.toContain("raw-api-key");
  });

  it("reports a rejected or unavailable clipboard as failed and allows retry", async () => {
    vi.useFakeTimers();
    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error("denied"))
      .mockResolvedValueOnce(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const statuses: CopyStatus[] = [];
    const controller = new CopyFeedbackController((status) => statuses.push(status));

    await expect(controller.copy("original payload")).resolves.toBe(false);
    expect(statuses).toEqual(["copying", "failed"]);

    await expect(controller.copy("original payload")).resolves.toBe(true);
    expect(statuses.slice(-2)).toEqual(["copying", "copied"]);
    vi.advanceTimersByTime(1500);
    expect(statuses.at(-1)).toBe("idle");
    controller.dispose();

    vi.stubGlobal("navigator", {});
    const missingStatuses: CopyStatus[] = [];
    const missing = new CopyFeedbackController((status) => missingStatuses.push(status));
    await expect(missing.copy("original payload")).resolves.toBe(false);
    expect(missingStatuses).toEqual(["copying", "failed"]);
    missing.dispose();
  });
});
