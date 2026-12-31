/**
 * tests/unit/admin-keys-groups.test.ts
 *
 * /admin/keys opens closed.
 *
 * Every key is bucketed by owner and every bucket renders its own table, so the
 * page used to open on one expanded table per account — thousands of rows on a
 * real install, none of them read, all of them rendered. The default is the
 * whole fix; these assertions exist because a `true` typed back into that line
 * is invisible in review and painless to commit.
 *
 * The rest of the file pins the things that make a closed group usable: the
 * header still announces its state, and it still carries the label, the count
 * and the pool. A collapsed group showing nothing but a name is a group nobody
 * can tell whether to open.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (...p: string[]): string => readFileSync(join(ROOT, ...p), "utf-8");
const GROUP = read("src", "features", "admin", "keys", "KeyGroup.tsx");
const PAGE = read("src", "features", "admin", "keys", "KeysPage.tsx");

describe("a key group starts closed", () => {
  it("the canonical keys route renders the feature page directly", () => {
    const route = read("src", "app", "(admin)", "admin", "accounts", "keys", "page.tsx");
    const config = readFileSync(join(ROOT, "next.config.mjs"), "utf-8");
    expect(route).toContain('import { KeysPage } from "@/features/admin/keys"');
    expect(config).toContain('source: "/admin/keys", destination: "/admin/accounts/keys", permanent: true');
    expect(config).not.toContain('{ source: "/admin/accounts/keys", destination: "/admin/keys" }');
  });

  it("the initial state is closed", () => {
    expect(GROUP, "a group still starts open").not.toMatch(/useState\(true\)/);
    expect(GROUP).toMatch(/const \[open, setOpen\] = useState\(false\);/);
  });

  it("the header is still the control, and still announces its state", () => {
    expect(GROUP).toMatch(/aria-expanded=\{open\}/);
    expect(GROUP).toMatch(/onClick=\{\(\) => setOpen\(\(value\) => !value\)\}/);
    expect(GROUP).toMatch(/title=\{toggleHint\}/);
  });

  it("a closed group renders no rows at all", () => {
    // Unmounted, not hidden: a closed group contributes nothing to the DOM, so
    // the page stops carrying a table per owner. (The rows still travel in the
    // server payload — `children` is rendered on the server either way — but the
    // browser no longer lays them out or keeps them live.)
    expect(GROUP).toMatch(/\{open && /);
  });

  it("the header carries label, count and pool — the whole of what is left when closed", () => {
    expect(GROUP).toContain("{label}");
    expect(GROUP).toContain("{countLabel}");
    // Optional, but rendered when given: a plan group has no pool, an owner
    // group does, and losing it would make the two group kinds indistinguishable.
    expect(GROUP).toMatch(/meta\?: string;/);
    expect(GROUP).toContain("{meta ?");
  });
});

describe("the header does not say one thing twice", () => {
  it("a plan group does not pass its key count as the right-hand meta", () => {
    // The badge beside the name already states the count. On a collapsed plan
    // group the meta was the only other thing on the line, so the line read the
    // same number twice and nothing else.
    expect(PAGE, "the count is printed twice on a collapsed plan group").not.toMatch(
      /meta=\{t\("admin\.keys\.groups\.keyCount"/,
    );
  });

  it("an owner group still shows the pool beside the count", () => {
    expect(PAGE).toMatch(/meta=\{pool\.text\}/);
  });
});

describe("a compressed pool can still be read exactly", () => {
  it("the header carries the full figure as the meta's own tooltip", () => {
    // The pair is two lifetime totals on one header line; once either half is
    // compressed there is no way to recover the digits. `metaTitle` lands on
    // the span that prints the figure rather than on the header button, which
    // already owns `toggleHint`.
    expect(PAGE).toMatch(/metaTitle=\{pool\.title\}/);
    expect(GROUP).toMatch(/<span[^>]*title=\{metaTitle\}/);
  });

  it("the tooltip appears only when a half was actually shortened", () => {
    // Same rule as every other figure in the app: `exactTitle` returns
    // undefined when the shown string already is the exact one, so a pool small
    // enough to print in full does not grow a tooltip that repeats it.
    expect(PAGE).toMatch(/const leftFull = exactTitle\(left, full\(remaining\)\)/);
    expect(PAGE).toMatch(/const rightFull = exactTitle\(right, full\(owner\.quotaLimit\)\)/);
  });
});
