/**
 * Model catalogue: the same width contract as the shared `Table`.
 *
 * `ModelCatalog` hand-writes its `<table>` instead of using `Table` (the docs
 * sheet is a different surface: hairline rules, no card frame), so the guard
 * in `table-min-width.test.ts` does not reach it. It carried the same kind of
 * hand-written floor — `min-w-[720px]` — and for the same reason it was wrong:
 * six columns of model data under `table-layout: auto` already refuse to
 * shrink past their min-content width, so the floor did nothing when the
 * content was wide and manufactured a scrollbar when it was not.
 *
 * The assertion is on the rendered element rather than on the source text, so
 * it survives any rewrite that keeps the behaviour.
 */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocsModeProvider } from "@/components/docs/DocsModeContext";
import { ModelCatalog } from "@/components/docs/ModelCatalog";
import type { DocsMode } from "@/lib/docs/mode";
import type { CatalogModel } from "@/lib/docs/catalog";

// One chat model is enough: the component only renders a table for a group
// that has at least one row.
const model: CatalogModel = {
  id: "test-model",
  kind: "chat",
  displayName: "Test Model",
  provider: "Test Provider",
  capability: null,
  contextLength: 200_000,
  maxOutputTokens: 8192,
  inputCost: 3,
  outputCost: 15,
  cachedInputCost: null,
  cacheWriteCost: null,
  reasoningLevels: [],
  reasoningEffortSupported: null,
  thinkingSwitchSupported: null,
  faces: ["openai"],
  tags: [],
  note: null,
  meta: {},
  source: {
    name: "Test Provider",
    kind: "chat",
    baseUrl: "https://example.test/v1",
    priority: 0,
    enabled: true,
    upstreamFormat: "openai",
    endpoint: null,
  },
  upstreamId: null,
  displayLabel: null,
};

function render(models: CatalogModel[], mode: DocsMode = "concise"): string {
  return renderToStaticMarkup(
    h(
      DocsModeProvider,
      { value: mode },
      h(ModelCatalog, {
        models,
        site: { name: "Test", description: "", supportContact: "" },
        publicUrl: "https://example.test",
      }),
    ),
  );
}

function tableClasses(html: string): string {
  const tag = html.match(/<table class="([^"]*)"/);
  if (!tag) throw new Error("no <table> in markup");
  return tag[1];
}

describe("ModelCatalog: the table width comes from the columns", () => {
  it("sets no minimum width on the table element", () => {
    expect(tableClasses(render([model]))).not.toMatch(/(^|\s)min-w-/);
  });

  it("still fills the scroller that handles genuine overflow", () => {
    const html = render([model]);
    const cls = tableClasses(html);
    expect(cls).toContain("w-full");
    expect(html).toContain("overflow-x-auto");
  });

  it("hides the summary stats in concise mode and keeps them in full mode", () => {
    expect(render([model], "concise")).not.toContain("https://example.test/v1");
    expect(render([model], "full")).toContain("https://example.test/v1");
  });
});