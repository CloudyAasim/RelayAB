/**
 * Filter-card geometry on /admin/usage and /dashboard.
 *
 * The card used to be one wrapping strip of controls with three different
 * gaps (`gap-x-6`, `gap-2`, `gap-1.5`), pills measuring 24px floating inside a
 * 28px box (`p-0.5`), and a bare-text reset link with no hit area. The redesign
 * fixes the numbers, and these assertions are what keeps them fixed: one 32px
 * box everywhere (`1 + 3 + 24 + 3 + 1`), a 24px chip inside it, a 32px
 * standalone control beside it, and one labelled row per decision.
 *
 * Rendered with createElement rather than JSX because the vitest `include`
 * pattern only picks up `*.test.ts`.
 */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  UsageFilterField,
  UsageFilterReset,
  UsageSegmentGroup,
  filterBox,
  filterBoxButton,
  filterButton,
  filterDateInput,
  filterPill,
  filterSelect,
} from "@/components/usage/UsageFilterControls";
import { UsageScopePicker } from "@/components/usage/UsageScopePicker";
import { UsageRangePicker } from "@/components/usage/UsageRangePicker";
import { UsageViewTabs } from "@/components/usage/UsageViewTabs";

const BASE = "/admin/usage";

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/** Every opening tag of `tag`, so attributes can be inspected in any order. */
function tags(html: string, tag: string): string[] {
  return html.match(new RegExp(`<${tag}\\b[^>]*>`, "g")) ?? [];
}

function classesOf(attrs: string): string {
  const match = attrs.match(/class="([^"]*)"/);
  return match ? match[1] : "";
}

function markupOf(element: React.ReactElement): string {
  return renderToStaticMarkup(element);
}

/**
 * Every class token in the markup, as exact strings. Substring checks would
 * read `gap-0.5` as the old `p-0.5`, since the latter is a suffix of the former.
 */
function classTokens(html: string): string[] {
  return [...html.matchAll(/class="([^"]*)"/g)].flatMap((match) => match[1].split(/\s+/));
}

const scopeLabels = {
  scope: "统计范围",
  all: "全部",
  key: "指定密钥",
  model: "指定模型",
  keyPlaceholder: "选择密钥",
  modelPlaceholder: "选择模型",
  apply: "应用",
};

const keys = [
  { value: "k1", label: "密钥一" },
  { value: "k2", label: "密钥二" },
];

const models = [{ value: "m1", label: "模型一" }];

function scopePicker(overrides: Record<string, unknown> = {}) {
  return h(UsageScopePicker, {
    basePath: BASE,
    params: {},
    scope: "all",
    keys,
    models,
    labels: scopeLabels,
    ...overrides,
  });
}

const rangeLabels = {
  label: "时间范围",
  today: "今天",
  d7: "7 天",
  d30: "30 天",
  d90: "90 天",
  all: "全部",
  custom: "自定义",
  from: "从",
  to: "到",
  apply: "应用",
};

describe("filter metrics: every control sits on one 32px baseline", () => {
  it("fills a 3px-inset box with a 24px chip, so the two agree on 32px", () => {
    // 1px border + 3px padding + 24px chip + 3px padding + 1px border = 32px.
    expect(filterBox).toContain("min-h-8");
    expect(filterBox).toContain("p-[3px]");
    expect(filterBox).toContain("gap-0.5");

    // `p-0.5` left 2px of slack above and below a 24px chip inside a 28px box:
    // that mismatch is the "uneven inner padding" this rewrite removes.
    expect(filterBox.split(/\s+/)).not.toContain("p-0.5");
    expect(filterPill(true)).toContain("h-6");
    expect(filterPill(false)).toContain("h-6");
  });

  it("sizes the chips by height, never by vertical padding", () => {
    // Token comparison: `py-1` is a prefix of `py-1.5`, which legitimate rows use.
    expect(filterPill(true).split(/\s+/)).not.toContain("py-1");
    expect(filterPill(false).split(/\s+/)).not.toContain("py-1");
    expect(filterDateInput).toContain("h-6");
    expect(filterDateInput.split(/\s+/)).not.toContain("py-1");
    expect(filterBoxButton).toContain("h-6");
    expect(filterBoxButton.split(/\s+/)).not.toContain("py-1");
  });

  it("keeps controls that stand outside a box at the box height", () => {
    expect(filterSelect).toContain("h-8");
    expect(filterButton).toContain("h-8");
  });

  it("turns the reset link into a 32px target instead of bare text", () => {
    const html = markupOf(h(UsageFilterReset, { href: `${BASE}?reset=1`, label: "恢复默认视图" }));
    const anchor = tags(html, "a")[0];
    expect(anchor).toBeDefined();
    expect(classesOf(anchor)).toContain("h-8");
    expect(classesOf(anchor)).toContain("px-2");
    expect(html).toContain("恢复默认视图");
  });
});

describe("UsageFilterField: one labelled row per decision", () => {
  it("reserves a single label column and puts the controls beside it", () => {
    const html = markupOf(
      h(UsageFilterField, { label: "时间范围", children: h("span", null, "控件") }),
    );
    // Exactly one fixed label column, so the rows share a left edge.
    expect(count(html, "sm:w-16")).toBe(1);
    // Below `sm` the label stacks above the controls instead of eating width.
    expect(html).toContain("sm:flex-row");
    expect(html).toContain("gap-1");
    expect(html).toContain("sm:gap-3");
  });

  it("wraps its controls as a unit, at one consistent gap", () => {
    const html = markupOf(
      h(UsageFilterField, { label: "时间范围", children: h("span", null, "控件") }),
    );
    expect(html).toContain("gap-x-2");
    expect(html).toContain("gap-y-1.5");
  });
});

describe("UsageScopePicker: two decisions, two boxes", () => {
  it("renders one box when the page has only one ledger", () => {
    const html = markupOf(scopePicker());
    expect(count(html, "p-[3px]")).toBe(1);
    // Without tier labels the ledger chips must not appear at all.
    expect(html).not.toContain("用量");
    expect(html).not.toContain("套餐");
  });

  it("renders a second box for the ledger switcher on the admin page", () => {
    const html = markupOf(
      scopePicker({ labels: { ...scopeLabels, usage: "用量", plan: "套餐" } }),
    );
    expect(count(html, "p-[3px]")).toBe(2);
  });

  it("marks exactly one scope as current", () => {
    const html = markupOf(scopePicker({ scope: "key", keyId: "k1" }));
    expect(count(html, 'aria-current="true"')).toBe(1);
  });

  it("offers the entity picker only for a narrowed scope", () => {
    const all = markupOf(scopePicker());
    expect(tags(all, "form")).toHaveLength(0);
    expect(tags(all, "select")).toHaveLength(0);

    const key = markupOf(scopePicker({ scope: "key", keyId: "k1" }));
    const form = tags(key, "form")[0];
    expect(form).toBeDefined();
    expect(classesOf(form)).toContain("flex");

    const select = tags(key, "select")[0];
    expect(select).toBeDefined();
    // Standing beside the boxes, the select is a 32px control, not a 24px chip.
    expect(classesOf(select)).toContain("h-8");
    expect(tags(key, "button")).toHaveLength(1);
    expect(classesOf(tags(key, "button")[0])).toContain("h-8");
  });

  it("carries the chosen ledger through the GET form", () => {
    const usage = markupOf(scopePicker({ scope: "key", keyId: "k1" }));
    expect(usage).toContain('name="scope" value="key"');
    expect(usage).not.toContain('name="billing"');

    const plan = markupOf(scopePicker({ billing: "plan", scope: "key", keyId: "k1" }));
    expect(plan).toContain('name="billing" value="plan"');
  });
});

describe("UsageRangePicker: presets and the custom window are one row", () => {
  it("renders both groups as boxes at the same height", () => {
    const html = markupOf(
      h(UsageRangePicker, { basePath: BASE, params: {}, active: "7d", labels: rangeLabels }),
    );
    expect(count(html, "p-[3px]")).toBe(2);
  });

  it("keeps the date inputs and the submit button at chip height, not at the old 24px-plus-slack size", () => {
    const html = markupOf(
      h(UsageRangePicker, {
        basePath: BASE,
        params: {},
        active: "custom",
        from: "2026-01-01",
        to: "2026-01-31",
        labels: rangeLabels,
      }),
    );
    const dates = tags(html, "input").filter((tag) => tag.includes('type="date"'));
    expect(dates).toHaveLength(2);
    for (const date of dates) expect(classesOf(date)).toContain("h-6");
    expect(classesOf(tags(html, "button")[0])).toContain("h-6");
    expect(classTokens(html)).not.toContain("py-1");
  });

  it("marks the custom window's own chip as current rather than tinting the box", () => {
    const custom = markupOf(
      h(UsageRangePicker, { basePath: BASE, params: {}, active: "custom", labels: rangeLabels }),
    );
    expect(count(custom, "bg-primary")).toBe(1);
    expect(count(custom, "bg-primary/5")).toBe(0);

    const preset = markupOf(
      h(UsageRangePicker, { basePath: BASE, params: {}, active: "7d", labels: rangeLabels }),
    );
    // The preset chip is filled; the custom box stays unhighlighted.
    expect(count(preset, "bg-primary")).toBe(1);
  });
});

describe("UsageViewTabs: one row, one box", () => {
  const options = [
    { value: "model", label: "按模型" },
    { value: "key", label: "按密钥" },
  ];

  it("renders a single segmented group carrying the current value", () => {
    const html = markupOf(
      h(UsageViewTabs, {
        basePath: BASE,
        params: { range: "7d" },
        param: "group",
        active: "model",
        label: "维度",
        options,
      }),
    );
    expect(count(html, "p-[3px]")).toBe(1);
    expect(count(html, 'aria-current="true"')).toBe(1);
    expect(html).toContain(`${BASE}?range=7d&amp;group=key`);
  });
});

describe("the four rows of the filter card", () => {
  it("share one box class, so no row can drift back to its own metrics", () => {
    const html = [
      markupOf(scopePicker({ labels: { ...scopeLabels, usage: "用量", plan: "套餐" } })),
      markupOf(
        h(UsageRangePicker, { basePath: BASE, params: {}, active: "7d", labels: rangeLabels }),
      ),
      markupOf(
        h(UsageViewTabs, {
          basePath: BASE,
          params: {},
          param: "metric",
          active: "tokens",
          label: "指标",
          options: [
            { value: "tokens", label: "Tokens" },
            { value: "credits", label: "积分" },
          ],
        }),
      ),
    ].join("");

    const boxClasses = new Set(
      tags(html, "div")
        .map((tag) => classesOf(tag))
        .filter((cls) => cls.includes("p-[3px]")),
    );
    expect(boxClasses.size).toBe(1);
    expect([...boxClasses][0]).toBe(filterBox);

    // No leftover of the old strip: padded-by-height pills, or a box whose
    // padding disagrees with its chip.
    const tokens = classTokens(html);
    expect(tokens).not.toContain("py-1");
    expect(tokens).not.toContain("p-0.5");
    expect(tokens).not.toContain("gap-x-6");
  });

  it("renders no chip without an explicit 24px height", () => {
    const html = markupOf(h(UsageSegmentGroup, { children: h("span", null, "x") }));
    expect(count(html, "p-[3px]")).toBe(1);
    expect(classesOf(tags(html, "div")[0])).toBe(filterBox);
  });
});