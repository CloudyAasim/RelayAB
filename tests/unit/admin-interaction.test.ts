/**
 * tests/unit/admin-interaction.test.ts
 *
 * Round-2 interaction guards for the admin surfaces (Daylight Switchboard):
 *  - writes give in-place error feedback, never alert()/confirm();
 *  - destructive actions ask through a danger ConfirmDialog with a cancel;
 *  - one request at a time (a double click cannot fire the same mutation twice);
 *  - failure keeps the typed input; success soft-refreshes (router.refresh),
 *    never window.location.reload, so expansion and scroll survive;
 *  - a one-time secret (key / reset password) is not dropped by an accidental
 *    dismissal; an empty model probe answers inline instead of an empty picker;
 *  - long tables keep the action column reachable on a phone;
 *  - the default theme is light but an existing preference is preserved.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");

const ACTION_FILES = [
  ["src", "features", "admin", "keys", "KeyActions.tsx"],
  ["src", "features", "admin", "users", "UserActions.tsx"],
  ["src", "features", "admin", "groups", "GroupsList.tsx"],
  ["src", "features", "admin", "providers", "media", "MediaProviderActions.tsx"],
  ["src", "features", "admin", "providers", "search", "SearchProviderActions.tsx"],
  ["src", "features", "admin", "providers", "other", "OtherProviderActions.tsx"],
  ["src", "features", "admin", "providers", "plans", "PlanActions.tsx"],
  ["src", "app", "(admin)", "admin", "announcements", "AnnouncementActions.tsx"],
  ["src", "app", "(admin)", "admin", "providers", "ProviderActions.tsx"],
] as const;

const HOOK = read("src", "components", "admin", "useAdminMutation.ts");

describe("admin writes answer in place, not through browser dialogs", () => {
  it("no row action uses alert/confirm/location.reload", () => {
    for (const file of ACTION_FILES) {
      const src = read(...file);
      expect(src, `${file.join("/")} uses alert()`).not.toMatch(/[^A-Za-z]alert\(/);
      expect(src, `${file.join("/")} uses confirm()`).not.toMatch(/[^A-Za-z]confirm\(/);
      expect(src, `${file.join("/")} reloads the page`).not.toContain("window.location.reload");
    }
  });

  it("row failures render beside the control via the shared hook", () => {
    for (const file of ACTION_FILES) {
      const src = read(...file);
      expect(
        src.includes("useAdminMutation") || src.includes("router.refresh"),
        `${file.join("/")} neither uses the hook nor soft-refreshes`,
      ).toBe(true);
      expect(
        src.includes("<FormStatus") || src.includes("error={error}"),
        `${file.join("/")} has no in-place error surface`,
      ).toBe(true);
    }
  });

  it("destructive deletes ask through a danger ConfirmDialog with a cancel", () => {
    for (const file of ACTION_FILES) {
      const src = read(...file);
      expect(src, `${file.join("/")} deletes without a confirm`).toContain("<ConfirmDialog");
      expect(src, `${file.join("/")} confirm is not destructive`).toContain("destructive");
      expect(src, `${file.join("/")} confirm has no cancel`).toContain("cancelLabel");
    }
  });
});

describe("one request at a time; failure keeps input; success soft-refreshes", () => {
  it("the hook refuses a concurrent second request", () => {
    expect(HOOK).toContain("if (inFlight.current) return false;");
  });

  it("the hook soft-refreshes on success and holds the error on failure", () => {
    expect(HOOK).toContain("router.refresh()");
    expect(HOOK).toContain("setError(describe(err))");
  });

  it("editors do not reset the draft when a save fails", () => {
    const create = read("src", "features", "admin", "keys", "CreateKeyButton.tsx");
    // The failure branch (catch .. finally) sets the error, never resets the draft.
    const catchBlock = create.match(/catch \(err\) \{[\s\S]*?\} finally/)?.[0] ?? "";
    expect(catchBlock).toBeTruthy();
    expect(catchBlock).toContain("setError(");
    expect(catchBlock).not.toContain("reset()");
  });
});

describe("one-time secrets survive an accidental dismissal", () => {
  it("the create-key dialog keeps the plaintext until explicitly closed", () => {
    const src = read("src", "features", "admin", "keys", "CreateKeyButton.tsx");
    expect(src).toContain("if (plainKey || loading) return;");
    expect(src).toContain("setOpen(false); reset(); router.refresh();");
  });

  it("the create-user dialog keeps the generated password until explicitly closed", () => {
    const src = read("src", "features", "admin", "users", "CreateUserButton.tsx");
    expect(src).toContain("if (generatedPassword || loading) return;");
  });

  it("the reset-password result is not dropped by overlay/Escape", () => {
    const src = read("src", "features", "admin", "users", "UserActions.tsx");
    expect(src).toMatch(/open=\{passwordModal !== null\}[\s\S]*?if \(!o\) return;/);
  });
});

describe("an empty model probe answers inline, not with an empty picker", () => {
  it("both fetch call sites open the picker only on a non-empty list", () => {
    const create = read("src", "app", "(admin)", "admin", "providers", "CreateProviderButton.tsx");
    const edit = read("src", "app", "(admin)", "admin", "providers", "ProviderActions.tsx");
    expect(create).toMatch(/length[^\n]*> 0\) setPickerOpen\(true\)/);
    expect(edit).toMatch(/length[^\n]*> 0\) setPickerOpen\(true\)/);
    expect(edit).toContain("admin.providers.fetchEmpty");
  });
});

describe("long admin tables keep the action column reachable on a phone", () => {
  const tables = [
    ["src", "features", "admin", "keys", "KeysPage.tsx"],
    ["src", "features", "admin", "users", "UsersPage.tsx"],
    ["src", "features", "admin", "groups", "GroupsList.tsx"],
    ["src", "features", "admin", "providers", "media", "MediaProvidersPage.tsx"],
    ["src", "features", "admin", "providers", "search", "SearchProvidersPage.tsx"],
    ["src", "features", "admin", "providers", "other", "OtherProvidersPage.tsx"],
    ["src", "features", "admin", "providers", "plans", "PlansPage.tsx"],
    ["src", "app", "(admin)", "admin", "providers", "page.tsx"],
  ] as const;
  it("phones get summary rows with reachable actions, not a sticky-cut table", () => {
    for (const file of tables) {
      const src = read(...file);
      expect(src, `${file.join("/")} still sticky`).not.toContain("sticky right-0");
    }
    for (const file of tables.slice(0, 3)) {
      expect(read(...file), `${file.join("/")} no folded columns`).toMatch(/(md|lg|xl):table-cell/);
    }
    for (const file of tables.slice(3)) {
      expect(read(...file), `${file.join("/")} not a workspace`).toContain("<ProviderWorkspace");
    }
  });
});

describe("default theme is light, existing preference preserved", () => {
  it("defaults to light and keeps the stored choice", () => {
    const src = read("src", "components", "layouts", "ThemeProvider.tsx");
    expect(src).toContain('defaultTheme="light"');
    expect(src).toContain('storageKey="relayab-theme"');
  });
});
