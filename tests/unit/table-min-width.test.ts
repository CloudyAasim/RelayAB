/**
 * Table width contract.
 *
 * The table used to carry `min-w-[560px]`. Under `table-layout: auto` that
 * floor was never the real limit — a table already refuses to shrink past its
 * min-content width — so all it did was manufacture a horizontal scrollbar
 * whenever the container was wider than the columns but narrower than 560px.
 * The overview's two side-by-side panes land exactly there (435–534px at
 * 1280–1477 viewports, against 403/431px of min-content), so both tables
 * scrolled for no reason.
 *
 * The fix is the absence of a floor, so the guard has to be an absence too:
 * no `min-w-*` class anywhere in the rendered table. See the proof in the
 * component's header comment for why removing it cannot introduce wrapping.
 *
 * Written with createElement rather than JSX because the vitest `include`
 * pattern only picks up `*.test.ts`.
 */
import { describe, it, expect } from "vitest";
import { createElement as h, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/Table";

type TableProps = { className?: string; bare?: boolean };

function markupOf(children: ReactNode, props: TableProps = {}): string {
  // `Table` declares `children` as required, so the children have to ride in the
  // props object — `h(Table, props, children)` matches no overload that way.
  return renderToStaticMarkup(h(Table, { ...props, children }));
}

function tableClasses(html: string): string {
  const tag = html.match(/<table class="([^"]*)"/);
  if (!tag) throw new Error("no <table> in markup");
  return tag[1];
}

const head = h(THead, null, h(TR, null, h(TH, null, "用户"), h(TH, null, "积分")));

const body = h(
  TBody,
  null,
  h(TR, null, h(TD, { children: "recent" }), h(TD, { className: "text-right", children: "42" })),
);

/** What every call below renders: a header row and one body row. */
const sheet = [head, body];

describe("Table: width is decided by the content, not by a constant", () => {
  it("sets no minimum width on the table element", () => {
    const cls = tableClasses(markupOf(sheet));
    expect(cls).not.toMatch(/(^|\s)min-w-/);
  });

  it("carries no minimum width anywhere in the rendered sheet", () => {
    expect(markupOf(sheet)).not.toContain("min-w-");
  });

  it("keeps the floor out of the `bare` variant too", () => {
    expect(markupOf(sheet, { bare: true })).not.toContain("min-w-");
  });

  it("still stretches to fill its scroller so wide panes read as one sheet", () => {
    const cls = tableClasses(markupOf(sheet));
    expect(cls).toContain("w-full");
    expect(cls).toContain("tabular-nums");
  });
});

describe("Table: the scroller still exists for content that genuinely overflows", () => {
  it("keeps the overflow-x-auto viewport and the overflow-hidden frame", () => {
    const html = markupOf(sheet);
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain("overflow-hidden");
  });
});