/**
 * tests/unit/admin-copy-recovery.test.ts
 *
 * The admin one-time secrets (created user password, reset password, created
 * key) copy through the shared feedback hook: a refused or unavailable
 * clipboard answers with an accessible in-place failure that can be retried or
 * hand-selected, never a silent swallow, never a false "copied". The dialog
 * stays open, the secret stays, and nothing logs it.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CopyFeedbackController, type CopyStatus } from "@/components/docs/use-copy-feedback";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");

afterEach(() => vi.unstubAllGlobals());

function stubClipboard(impl: (value: string) => Promise<void>) {
  vi.stubGlobal("navigator", { clipboard: { writeText: impl } });
}

describe("copy state machine: failure is recoverable, success is honest", () => {
  it("reports failed when the clipboard is unavailable", async () => {
    vi.stubGlobal("navigator", {});
    const seen: CopyStatus[] = [];
    const c = new CopyFeedbackController((s) => seen.push(s), 5);
    expect(await c.copy("secret")).toBe(false);
    expect(seen).toEqual(["copying", "failed"]);
  });

  it("reports failed when writeText rejects, and never says copied", async () => {
    stubClipboard(async () => {
      throw new Error("denied");
    });
    const seen: CopyStatus[] = [];
    const c = new CopyFeedbackController((s) => seen.push(s), 5);
    expect(await c.copy("secret")).toBe(false);
    expect(seen).toEqual(["copying", "failed"]);
    expect(seen).not.toContain("copied");
  });

  it("a retry after failure can succeed", async () => {
    let deny = true;
    stubClipboard(async () => {
      if (deny) throw new Error("denied");
    });
    const seen: CopyStatus[] = [];
    const c = new CopyFeedbackController((s) => seen.push(s), 5);
    expect(await c.copy("secret")).toBe(false);
    deny = false;
    expect(await c.copy("secret")).toBe(true);
    expect(seen).toContain("failed");
    expect(seen[seen.length - 1]).toBe("copied");
  });

  it("success settles back to idle and does not leak the value", async () => {
    const written: string[] = [];
    stubClipboard(async (v) => {
      written.push(v);
    });
    const seen: CopyStatus[] = [];
    const c = new CopyFeedbackController((s) => seen.push(s), 1);
    expect(await c.copy("secret")).toBe(true);
    expect(written).toEqual(["secret"]);
    await new Promise((r) => setTimeout(r, 10));
    expect(seen[seen.length - 1]).toBe("idle");
  });

  it("a reset mid-copy ignores the stale promise", async () => {
    let release: () => void = () => {};
    stubClipboard(() => new Promise<void>((r) => (release = r)));
    const seen: CopyStatus[] = [];
    const c = new CopyFeedbackController((s) => seen.push(s), 5);
    const pending = c.copy("secret");
    c.reset();
    release();
    expect(await pending).toBe(false);
    expect(seen).not.toContain("copied");
  });
});

describe("the three one-time-secret dialogs wire the shared feedback", () => {
  const files = [
    ["src", "features", "admin", "users", "CreateUserButton.tsx"],
    ["src", "features", "admin", "users", "UserActions.tsx"],
    ["src", "features", "admin", "keys", "CreateKeyButton.tsx"],
  ] as const;

  it("uses the hook and an accessible in-place failure, not a silent catch", () => {
    for (const f of files) {
      const src = read(...f);
      expect(src, f.join("/")).toContain("useCopyFeedback");
      expect(src, f.join("/")).toContain("<CopyFeedback");
      expect(src, f.join("/")).toContain('t("docs.copy.failed")');
      expect(src, f.join("/")).not.toContain("navigator.clipboard.writeText");
      // Success icon only on a real success.
      expect(src, f.join("/")).toContain('copyStatus === "copied" ?');
    }
  });

  it("keeps the secret hand-selectable and the dialog open on failure", () => {
    for (const f of files) {
      const src = read(...f);
      expect(src, f.join("/")).toContain("select-all");
      // No reset/close on the copy path: failure leaves the secret in place.
      expect(src, f.join("/")).not.toMatch(/copyStatus === "failed"[\s\S]{0,80}(reset\(\)|setOpen\(false\)|setPasswordModal\(null\))/);
    }
  });

  it("preserves the one-time mis-close guard", () => {
    expect(read("src", "features", "admin", "keys", "CreateKeyButton.tsx")).toContain("if (plainKey || loading) return;");
    expect(read("src", "features", "admin", "users", "CreateUserButton.tsx")).toContain("if (generatedPassword || loading) return;");
    expect(read("src", "features", "admin", "users", "UserActions.tsx")).toMatch(/open=\{passwordModal !== null\}[\s\S]*?if \(!o\) return;/);
  });
});

describe("copy state never crosses into the next credential", () => {
  const files = [
    ["src", "features", "admin", "users", "CreateUserButton.tsx"],
    ["src", "features", "admin", "users", "UserActions.tsx"],
    ["src", "features", "admin", "keys", "CreateKeyButton.tsx"],
  ] as const;

  it("destructures reset and cancels the old state on close and on a new result", () => {
    for (const f of files) {
      const src = read(...f);
      expect(src, f.join("/")).toContain("reset: resetCopy");
      expect(src, f.join("/")).toContain("resetCopy()");
    }
    // keys: the form reset (run on open/close/cancel) cancels the copy state.
    const keys = read("src", "features", "admin", "keys", "CreateKeyButton.tsx");
    expect(keys).toMatch(/function reset\(\) \{[\s\S]{0,120}?resetCopy\(\);/);
    expect(keys).toMatch(/resetCopy\(\);\s*setPlainKey\(data\.plainKey/);
    // users create: open, close and the new-result path all reset.
    const create = read("src", "features", "admin", "users", "CreateUserButton.tsx");
    expect(create).toMatch(/resetCopy\(\);\s*(resetForm\(\);\s*)?setOpen\(true\)/);
    expect(create).toMatch(/resetCopy\(\);\s*setGeneratedPassword\(data\.generatedPassword\)/);
    expect(create).toMatch(/resetCopy\(\);\s*resetForm\(\);\s*setOpen\(false\);/);
    // repeated reset for the same user clears the previous copy state.
    const actions = read("src", "features", "admin", "users", "UserActions.tsx");
    expect(actions).toMatch(/async function runReset\(\) \{[\s\S]{0,160}?resetCopy\(\);/);
    expect(actions).toMatch(/resetCopy\(\);\s*setPasswordModal\(null\)/);
  });

  it("never uses the secret as a React key", () => {
    for (const f of files) {
      expect(read(...f), f.join("/")).not.toMatch(/key=\{(plainKey|generatedPassword|passwordModal)\}/);
    }
  });

  it("reset returns a failed copy to idle so the next credential starts clean", async () => {
    stubClipboard(async () => {
      throw new Error("denied");
    });
    const seen: CopyStatus[] = [];
    const c = new CopyFeedbackController((s) => seen.push(s), 5);
    await c.copy("old-secret");
    expect(seen[seen.length - 1]).toBe("failed");
    c.reset();
    expect(seen[seen.length - 1]).toBe("idle");
  });
});

describe("create-user form: empty display name omitted, draft lifecycle", () => {
  const src = read("src", "features", "admin", "users", "CreateUserButton.tsx");

  it("omits an empty or all-space display name and trims a real one", () => {
    expect(src).toContain("const trimmedName = displayName.trim();");
    expect(src).toContain("...(trimmedName ? { displayName: trimmedName } : {})");
    // The old bug: displayName sent verbatim (empty string) alongside username.
    expect(src).not.toMatch(/username,\s*displayName,/);
    expect(src).toContain("maxLength={64}");
  });

  it("keeps password-blank auto-generation", () => {
    expect(src).toContain("...(password ? { password } : {})");
  });

  it("cannot cancel while a create is in flight", () => {
    expect(src).toContain("disabled={loading} onClick={() => { resetCopy(); setOpen(false); }}");
    expect(src).toContain("if (generatedPassword || loading) return;");
  });

  it("clears every input (incl. self-set password) on completion and on next open", () => {
    expect(src).toContain("function resetForm()");
    for (const line of ['setUsername("");', 'setDisplayName("");', 'setPassword("");', 'setRole("user");', 'setGroupChoice("");']) {
      expect(src, line).toContain(line);
    }
    expect(src).toContain("resetCopy(); resetForm(); setOpen(true);");
    expect(src).toMatch(/resetCopy\(\);\s*resetForm\(\);\s*setOpen\(false\);/);
  });

  it("preserves the draft when the create fails", () => {
    const catchBlock = src.match(/catch \(err\) \{[\s\S]*?\} finally/)?.[0] ?? "";
    expect(catchBlock).toBeTruthy();
    expect(catchBlock).toContain("setError(");
    expect(catchBlock).not.toContain("resetForm()");
  });
});
