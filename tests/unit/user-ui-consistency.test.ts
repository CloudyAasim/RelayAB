/**
 * tests/unit/user-ui-consistency.test.ts
 *
 * The user-facing screens follow the same layout language the admin screens
 * were cleaned up to: one consistent card rhythm, no box inside a card, one
 * page header carrying the page's controls, and no filler subtitle that says
 * what the title already said.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DICTS } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf8");

describe("user dashboard settings", () => {
  const page = read("src", "app", "(user)", "dashboard", "settings", "page.tsx");

  it("lays its cards out as the same two-column grid the admin settings use", () => {
    expect(page).toContain("grid items-start gap-4 lg:grid-cols-2");
    expect(page).not.toContain("space-y-6");
  });

  it("keeps the site information card that surfaces the operator's brand", () => {
    expect(page).toContain('t("settings.site.title")');
    expect(page).toContain("brand.description");
    expect(page).toContain("brand.supportContact");
  });
});

describe("plans page", () => {
  const page = read("src", "app", "(user)", "dashboard", "plans", "page.tsx");
  const card = read("src", "app", "(user)", "dashboard", "plans", "PlanCard.tsx");

  it("puts the range switch in the page header instead of a card of its own", () => {
    expect(page).toMatch(/<SectionPageLayout\.Actions>[\s\S]{0,900}?<UsageViewTabs/);
    expect(page).not.toMatch(/<Card[^>]*>\s*<UsageViewTabs/);
    // The empty state is still the page's own, not hidden behind the picker.
    expect(page).toContain("<EmptyState");
  });

  it("uses flat sections inside the plan card rather than boxes in a box", () => {
    expect(card).not.toContain("rounded-md border border-border bg-muted/20");
    expect(card).toMatch(/border-t border-border pt-4/);
    // The nested key table still scrolls instead of squeezing columns.
    expect(card).toContain("overflow-x-auto");
  });
});

describe("models workspace", () => {
  const workspace = read(
    "src",
    "app",
    "(user)",
    "dashboard",
    "models",
    "ModelsWorkspace.tsx",
  );

  it("switches tabs with the same segmented control as the docs panel", () => {
    expect(workspace).toMatch(/role="tablist"[\s\S]{0,120}rounded-lg bg-muted p-1/);
    expect(workspace).toContain("bg-card font-medium text-foreground shadow-sm");
    // The old underline strip read like a second page header inside the card.
    expect(workspace).not.toContain("border-b-2 border-primary");
  });
});

describe("announcement detail", () => {
  const detail = read(
    "src",
    "app",
    "(user)",
    "dashboard",
    "announcements",
    "[id]",
    "page.tsx",
  );

  it("does not repeat the title with a filler description", () => {
    expect(detail).not.toContain('t("announcements.detail.description")');
    expect(detail).toContain("announcement.body");
  });
});

describe("model notes page", () => {
  const form = read("src", "app", "(admin)", "admin", "model-notes", "ModelConfigForm.tsx");
  const pages = read("src", "app", "(admin)", "admin", "settings", "DocsPagesForm.tsx");

  it("drops the two explanatory subtitles", () => {
    expect(form).not.toContain("admin.modelConfig.desc");
    expect(pages).not.toContain("admin.docsSettings.pagesDesc");
    for (const locale of ["zh-CN", "en"] as const) {
      expect(DICTS[locale]).not.toHaveProperty("admin.modelConfig.desc");
      expect(DICTS[locale]).not.toHaveProperty("admin.docsSettings.pagesDesc");
    }
  });

  it("does not show the written-notes count in the summary", () => {
    expect(form).not.toMatch(/\bannotated\b/);
    for (const locale of ["zh-CN", "en"] as const) {
      expect(DICTS[locale]["admin.modelConfig.summary"]).not.toMatch(/annotated|已写说明|with a note/);
      expect(DICTS[locale]["admin.modelConfig.summary"]).toContain("{total}");
      expect(DICTS[locale]["admin.modelConfig.summary"]).toContain("{disabled}");
    }
  });
});

describe("plans page: simplified and collapsible", () => {
  const page = read("src", "app", "(user)", "dashboard", "plans", "page.tsx");
  const card = read("src", "app", "(user)", "dashboard", "plans", "PlanCard.tsx");

  it("removes the long description and the empty-state explanation", () => {
    expect(page).not.toContain("dashboard.plans.desc");
    expect(page).not.toContain("dashboard.plans.empty.desc");
    for (const locale of ["zh-CN", "en"] as const) {
      expect(DICTS[locale]).not.toHaveProperty("dashboard.plans.desc");
      expect(DICTS[locale]).not.toHaveProperty("dashboard.plans.empty.desc");
    }
  });

  it("folds each plan so several plans stay scannable", () => {
    expect(card).toMatch(/defaultOpen\?: boolean/);
    expect(card).toMatch(/const \[open, setOpen\] = useState\(defaultOpen\)/);
    expect(card).toMatch(/aria-expanded=\{open\}/);
    expect(card).toMatch(/aria-controls=\{open \? bodyId : undefined\}/);
    expect(card).toMatch(/\{open && \(/);
    // The header still summarizes what is inside while folded.
    expect(card).toContain("headerSummary(labels, quota, keyCount, modelName)");
    // One plan has nothing to scan past and opens; several start folded.
    expect(page).toContain("defaultOpen={visible.length === 1}");
  });

  it("hides the range filter when no plan has a usage chart", () => {
    expect(page).toContain("const showRange = visible.some((plan) => planReports.has(plan.id));");
    expect(page).toMatch(/\{showRange && \(/);
  });
});

describe("assistant credential is discoverable and one click away", () => {
  const actions = read("src", "app", "(user)", "dashboard", "AssistantKeyActions.tsx");
  const chat = read("src", "app", "(user)", "dashboard", "assistant", "AssistantChat.tsx");
  const settings = read(
    "src",
    "app",
    "(user)",
    "dashboard",
    "assistant",
    "AssistantSettingsPanel.tsx",
  );
  const panel = read("src", "lib", "assistant", "CredentialPanel.tsx");

  it("the dashboard key row shows a labeled create/enable button instead of only ⋮", () => {
    expect(actions).toContain("useCredentialStore()");
    expect(actions).toContain("needsCredential");
    expect(actions).toMatch(/onClick=\{\(\) => void quickEnable\(\)\}/);
    expect(actions).toMatch(/assistant\.credential\.create/);
    expect(actions).toMatch(/assistant\.credential\.enableNow/);
    // The ⋮ menu remains for manage/rotate/remove.
    expect(actions).toContain("<AccountCredentialPanel plain");
  });

  it("the chat itself surfaces the wall with an inline create/enable action", () => {
    expect(chat).toContain("accountCredentialBlocked");
    expect(chat).toMatch(/mutateCredential\(action\)/);
    expect(chat).toMatch(/assistant\.credential\.chatBannerMissing/);
    expect(chat).toMatch(/assistant\.credential\.chatBannerOff/);
    expect(chat).toMatch(/credentialBusy === "create"/);
  });

  it("the assistant settings and tester choice create or enable without leaving the page", () => {
    expect(settings).toMatch(/function activateCredential\(action: "create" \| "enable"\)/);
    expect(settings).toContain('activateCredential("create")');
    expect(settings).toContain('activateCredential("enable")');
    expect(panel).toContain("export function CredentialEnableControl");
    expect(panel).toMatch(/const action: CredentialAction = state\.created \? "enable" : "create";/);
    expect(panel).toMatch(/<CredentialEnableControl \/>/);
    expect(DICTS["zh-CN"]["assistant.credential.enabling"]).toBeTruthy();
    expect(DICTS.en["assistant.credential.enabling"]).toBeTruthy();
    for (const key of ["assistant.credential.chatBannerMissing", "assistant.credential.chatBannerOff"]) {
      expect(DICTS["zh-CN"][key], key).toBeTruthy();
      expect(DICTS.en[key], key).toBeTruthy();
    }
  });
});
