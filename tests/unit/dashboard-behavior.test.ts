/**
 * tests/unit/dashboard-behavior.test.ts
 *
 * Functional guards for the dashboard's operation hierarchy (round-3 redesign):
 *  - a disabled / just-expired key shows ONE real status and ONE action entry;
 *  - an uncreated assistant credential is not counted as a key, draws no blank
 *    status, and offers a single create/enable entry (no duplicate top callout);
 *  - a zero (or exhausted) balance states the situation and a next step in the
 *    same area;
 *  - a failed submit keeps the typed draft, and usage filters survive navigation.
 *
 * These are behavior guards, not pixel guards: they assert what the reader can
 * do and see, so a restyle cannot quietly remove an action or duplicate a state.
 */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AllocationSummary } from "@/app/(user)/dashboard/AllocationSummary";
import { DICTS } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
const keysPage = read("src", "app", "(user)", "dashboard", "keys", "page.tsx");
const usagePage = read("src", "app", "(user)", "dashboard", "usage", "page.tsx");
const assistantActions = read("src", "app", "(user)", "dashboard", "AssistantKeyActions.tsx");
const userActions = read("src", "app", "(user)", "dashboard", "UserKeyActions.tsx");
const createKey = read("src", "app", "(user)", "dashboard", "CreateKeyButton.tsx");

describe("one status, one action per key row", () => {
  it("a user row draws exactly one status badge and one actions component", () => {
    const row = keysPage.match(/<TR key=\{k\.id\}>[\s\S]*?<\/TR>/)?.[0] ?? "";
    expect(row).toBeTruthy();
    expect((row.match(/<KeyStatusBadge/g) ?? []).length).toBe(1);
    expect((row.match(/<UserKeyActions/g) ?? []).length).toBe(1);
  });

  it("the status is not repeated inside the actions cell", () => {
    // UserKeyActions renders only the menu + dialogs, never a second badge.
    expect(userActions).not.toContain("<KeyStatusBadge");
  });

  it("keeps the row actions reachable on a phone without a sticky cover", () => {
    // Phones get a vertical list: the action sits at the row's edge and the
    // status inline; nothing scrolls sideways or covers the status.
    expect(keysPage).toContain("md:hidden");
    expect(keysPage).not.toContain("sticky right-0");
    const list = keysPage.match(/<ul className="divide-y[\s\S]*?<\/ul>/)?.[0] ?? "";
    expect(list).toContain("<UserKeyActions");
  });
});

describe("uncreated assistant credential is not a key yet", () => {
  it("is excluded from the key count until it exists", () => {
    expect(keysPage).toContain("keys.length + (assistantCredential ? 1 : 0)");
    expect(keysPage).not.toContain("keys.length + 1");
  });

  it("draws no blank status when the credential is absent", () => {
    expect(keysPage).toContain("{assistantCredential && (");
    expect(keysPage).not.toContain("assistant.credential.status.none");
  });

  it("offers a single create/enable entry in the row, not a duplicate top callout", () => {
    expect(keysPage).not.toContain("<AssistantCredentialPrompt");
    // The row button is gated only on need, not on the old prompt dismissal.
    expect(assistantActions).toContain("{needsCredential && (");
    expect(assistantActions).not.toContain("needsCredential && !promptSuppressed");
    // Not-created reads as create, not enable.
    expect(assistantActions).toContain('t("dashboard.assistantKey.rowCreate")');
    expect(DICTS["zh-CN"]["dashboard.assistantKey.rowCreate"]).toBeTruthy();
    expect(DICTS.en["dashboard.assistantKey.rowCreate"]).toBeTruthy();
  });

  it("does not tint the whole assistant row", () => {
    expect(keysPage).not.toContain("bg-primary/[0.03]");
  });
});

describe("zero / exhausted balance states a next step in the same area", () => {
  const base = { quotaType: "credits" as const, allowedModels: null, modelGroups: [] };

  it("never-granted shows one status and a plans next step without repeating the hint", () => {
    const html = renderToStaticMarkup(h(AllocationSummary, { ...base, quotaLimit: 0, quotaUsed: 0 }));
    expect(html).toContain(DICTS["zh-CN"]["dashboard.pool.none"]);
    expect(html).not.toContain(DICTS["zh-CN"]["dashboard.pool.noneHint"]);
    expect(html).toContain('href="/dashboard/plans"');
    expect(html).toContain(DICTS["zh-CN"]["dashboard.pool.viewPlans"]);
  });

  it("exhausted shows the same next step", () => {
    const html = renderToStaticMarkup(h(AllocationSummary, { ...base, quotaLimit: 100, quotaUsed: 100 }));
    expect(html).toContain('href="/dashboard/plans"');
  });

  it("a healthy balance does not nag with the next step", () => {
    const html = renderToStaticMarkup(h(AllocationSummary, { ...base, quotaLimit: 100, quotaUsed: 10 }));
    expect(html).not.toContain('href="/dashboard/plans"');
  });
});

describe("failed submit keeps the draft; filters survive navigation", () => {
  it("create-key keeps the typed draft when the server rejects it", () => {
    // A rejection writes the error and field errors, never resets the form.
    // Only an explicit close/open/cancel is allowed to clear the draft.
    expect(createKey).toContain("meApi.createKey");
    expect(createKey).toContain("meApi.createPlanKey");
    const catchAt = createKey.indexOf("catch (err) {");
    const catchBlock = createKey.slice(catchAt, createKey.indexOf("finally {", catchAt));
    expect(catchBlock).toContain("setError(");
    expect(catchBlock).toContain("setFieldErrors(");
    expect(catchBlock).not.toContain("reset()");
  });

  it("create-key cannot dismiss an in-flight submit or the one-time result", () => {
    // Overlay/Escape close is guarded; only the explicit close control clears
    // the plaintext result once it has been shown.
    expect(createKey).toMatch(
      /function requestClose\(\) \{[\s\S]{0,240}?if \(loading \|\| plainKey\) return;/,
    );
    expect(createKey).toContain("onOpenChange={(o) => { if (!o) requestClose(); }}");
    expect(createKey).toContain("const created = plainKey !== null;");
  });

  it("create-key returns focus to its trigger after the dialog closes", () => {
    expect(createKey).toContain("const triggerRef = useRef<HTMLButtonElement>(null)");
    expect(createKey).toContain("ref={triggerRef}");
    expect(createKey).toMatch(
      /onCloseAutoFocus=\{\(event\) => \{\s*event\.preventDefault\(\);\s*triggerRef\.current\?\.focus\(\);/,
    );
  });

  it("row actions keep failures in place and confirm deletion instead of alert/confirm", () => {
    const userActionsCode = userActions.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    expect(userActionsCode).not.toMatch(/\balert\(/);
    expect(userActionsCode).not.toMatch(/\bconfirm\(/);
    expect(userActions).toContain("<FormStatus error={actionError} />");
    expect(userActions).toContain("onClick={() => void toggle()}");
    expect(userActions).toContain("<ConfirmDialog");
    expect(userActions).toContain('description={t("dashboard.keyActions.confirmDelete")}');
    expect(userActions).toContain("error={deleteError}");
    // The row action component never handles the one-time plaintext.
    expect(userActions).not.toContain("plainKey");
  });

  it("edit-key keeps the draft when saving fails", () => {
    // save() only closes/resets on success; the catch leaves state untouched.
    expect(userActions).toMatch(/catch \(err\) \{\s*if \(err instanceof ApiClientError\) \{\s*setError\([\s\S]*?\);\s*setFieldErrors\([\s\S]*?\);\s*\} else \{\s*setError\(t\("common\.networkError"\)\);\s*\}\s*\}/);
  });

  it("usage pickers carry the current slice so a click never drops filters", () => {
    expect(usagePage).toContain('params={{ range: range.key, ...rangeParams, metric, group }}');
    expect(usagePage).toContain('params={{ ...scopeParams, metric, group }}');
    expect(usagePage).toContain('params={{ ...scopeParams, range: range.key, ...rangeParams, group }}');
    expect(usagePage).toContain('params={{ ...scopeParams, range: range.key, ...rangeParams, metric }}');
    expect(usagePage).toContain('href={`${BASE_PATH}?reset=1`}');
  });
});
