/**
 * tests/unit/admin-shared-fields.test.ts
 *
 * Handoff §7.2: the shared DataTable/FormField/StatusTag are actually wired into
 * the admin lists and forms. DataTable gains a bare variant that keeps the
 * ledger table (and its sticky columns) as-is; provider enabled state goes
 * through StatusTag (Badge semantics); hand-written selects get FormField with a
 * unique id and aria error binding, and the optional marker is localized.
 */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DataTable } from "@/components/shared/DataTable";
import { FormField } from "@/components/shared/FormField";
import { StatusTag } from "@/components/shared/StatusTag";
import { THead, TR, TH } from "@/components/ui/Table";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");

// Table primitives declare `children` as a required prop, so it rides in the
// props object (createElement's rest-children do not satisfy a required prop).
const sheet = h(THead, {
  children: h(TR, { children: h(TH, { className: "sticky right-0", children: "操作" }) }),
});

describe("DataTable bare variant", () => {
  it("bare keeps the ledger table as-is, without card chrome", () => {
    const html = renderToStaticMarkup(h(DataTable, { bare: true, children: sheet }));
    expect(html).toContain("<table");
    expect(html).not.toContain("rounded-lg border border-border");
    // sticky columns pass through untouched.
    expect(html).toContain("sticky right-0");
  });

  it("non-bare still frames the table", () => {
    const html = renderToStaticMarkup(h(DataTable, { children: sheet }));
    expect(html).toContain("rounded-lg border border-border");
  });
});

describe("FormField accessibility", () => {
  it("associates the label and binds the error by id", () => {
    const html = renderToStaticMarkup(
      h(FormField, { label: "角色", htmlFor: "role-1", error: "必选", children: h("select", { id: "role-1" }) }),
    );
    expect(html).toContain('for="role-1"');
    expect(html).toContain('id="role-1-error"');
    expect(html).toContain('role="alert"');
  });

  it("localizes the optional marker instead of hardcoded English", () => {
    const optional = renderToStaticMarkup(
      h(FormField, { label: "分组", htmlFor: "g-1", required: false, children: h("select", { id: "g-1" }) }),
    );
    expect(optional).toContain("（可选）");
    expect(optional).not.toContain("(optional)");
    const required = renderToStaticMarkup(
      h(FormField, { label: "用户", htmlFor: "u-1", children: h("select", { id: "u-1" }) }),
    );
    expect(required).not.toContain("（可选）");
  });
});

describe("StatusTag keeps Badge semantics", () => {
  it("renders the tonal badge for enabled state", () => {
    const html = renderToStaticMarkup(h(StatusTag, { tone: "success", children: "启用" }));
    expect(html).toContain("bg-success/10");
    expect(html).toContain("text-success");
  });
});

describe("the admin lists and forms actually use the shared pieces", () => {
  const lists = [
    ["src", "features", "admin", "users", "UsersPage.tsx"],
    ["src", "features", "admin", "keys", "KeysPage.tsx"],
    ["src", "features", "admin", "providers", "media", "MediaProvidersPage.tsx"],
    ["src", "features", "admin", "providers", "other", "OtherProvidersPage.tsx"],
    ["src", "features", "admin", "providers", "plans", "PlansPage.tsx"],
    ["src", "features", "admin", "providers", "search", "SearchProvidersPage.tsx"],
  ] as const;

  it("account ledgers use DataTable bare; provider kinds use the workspace", () => {
    for (const f of lists.slice(0, 2)) {
      const src = read(...f);
      expect(src, f.join("/")).toContain("<DataTable bare");
      expect(src, f.join("/")).not.toContain("sticky right-0");
    }
    for (const f of lists.slice(2)) {
      const src = read(...f);
      expect(src, f.join("/")).toContain("<ProviderWorkspace");
      expect(src, f.join("/")).not.toContain("sticky right-0");
    }
  });

  it("provider enabled state goes through the shared real switch", () => {
    const details: Array<[string[], string]> = [
      [["src", "features", "admin", "providers", "media", "MediaProviderDetail.tsx"], "media"],
      [["src", "features", "admin", "providers", "other", "OtherProviderDetail.tsx"], "other"],
      [["src", "features", "admin", "providers", "plans", "PlanProviderDetail.tsx"], "plans"],
      [["src", "features", "admin", "providers", "search", "SearchProviderDetail.tsx"], "search"],
    ];
    for (const [parts, kind] of details) {
      const src = read(...parts);
      expect(src, parts.join("/")).toContain("<ProviderEnableSwitch");
      expect(src, parts.join("/")).toContain(`kind="${kind}"`);
    }
  });

  it("hand-written selects get FormField + unique id + aria error binding", () => {
    const create = read("src", "features", "admin", "users", "CreateUserButton.tsx");
    expect(create).toContain("<FormField");
    expect(create).toContain("htmlFor={roleId}");
    expect(create).toContain("htmlFor={groupId}");
    expect(create).toContain("aria-describedby={fieldError(\"role\") ? `${roleId}-error` : undefined}");
    expect(create).toContain("aria-invalid={fieldError(\"groupId\") ? true : undefined}");
    const keys = read("src", "features", "admin", "keys", "CreateKeyButton.tsx");
    expect(keys).toContain("htmlFor={userIdField}");
    expect(keys).toContain("id={userIdField}");
    expect(keys).toContain("aria-describedby={fieldError(\"userId\") ? `${userIdField}-error` : undefined}");
    // FormField wraps the select, not an Input that already carries its own label.
    expect(create).not.toMatch(/<FormField[\s\S]{0,200}?<Input/);
    expect(keys).not.toMatch(/<FormField[\s\S]{0,200}?<Input/);
  });
});