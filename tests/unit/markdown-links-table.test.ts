/**
 * tests/unit/markdown-links-table.test.ts
 *
 * A pricing table in the assistant's answer came out torn apart: every `元/M`
 * unit matched the root-relative path rule as a link to `/M`, and because the
 * old renderer split the raw markdown around links before parsing it, the
 * table row became separate fragments. The renderer now resolves links in the
 * inline layer, and `/M` is not a path at all.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { markdownToHtml } from "@/lib/markdown";
import { splitLinks } from "@/lib/markdown-links";

const TABLE = `### Deepseek 服务商（api.deepseek.com）

| 项目 | 官方（高峰时段¹） | 官方（闲时²） | 当前配置（积分） | 对比 |
|---|---|---|---|---|
| deepseek-flash 输入 | 2 元/M | 1 元/M | 200 | ✅ 就是高峰价 |
| **MiniMax/DeepSeek-Flash 输入** | **高峰 2.00 / 8.00 / 0.04** | 空闲 1.00 / 4.00 / 0.02 | 100 / 400 / 2 | ❌ |`;

describe("pricing tables survive Markdown rendering", () => {
  it("keeps every row and cell in one table", () => {
    const html = markdownToHtml(TABLE);
    expect(html).toContain('<div class="md-table-wrap"><table class="md-table">');
    expect(html.match(/<tr>/g)).toHaveLength(3); // header + 2 body rows
    expect(html).toContain("<td class=\"md-cell-nowrap\">2 元/M</td>");
    expect(html).toContain("100 / 400 / 2");
    expect(html).toContain("<strong>MiniMax/DeepSeek-Flash 输入</strong>");
  });

  it("does not turn the /M unit into a link", () => {
    const html = markdownToHtml(TABLE);
    expect(html).not.toContain('href="/M"');
    expect(html).not.toContain("<a ");
  });

  it("does not treat a unit after CJK text as a path in splitLinks either", () => {
    expect(splitLinks("2 元/M 和 200 积分").filter((s) => s.kind === "link")).toEqual([]);
    expect(splitLinks("100 积分/M").filter((s) => s.kind === "link")).toEqual([]);
  });

  it("still links real paths and URLs inside a table without breaking the table", () => {
    const md = `| 服务 | 文档 |
| --- | --- |
| 地址 | https://models.dev/ |
| 文档 | /docs/usage/range?from=2026-01-01 |`;
    const html = markdownToHtml(md);
    expect(html.match(/<tr>/g)).toHaveLength(3);
    expect(html).toContain('<a href="https://models.dev/"');
    expect(html).toContain('<a href="/docs/usage/range?from=2026-01-01"');
    expect(html).not.toContain("元/M");
  });

  it("keeps a heading and paragraph intact when they contain a link", () => {
    const html = markdownToHtml("## 文档 https://models.dev/\n\n见 /docs/usage 页面。");
    expect(html).toContain("<h2>文档 <a ");
    expect(html).toContain("<p>见 <a ");
    expect(html).not.toContain("##");
  });

  it("keeps ordinary relative docs links and refuses executable schemes", () => {
    const rel = markdownToHtml("[数据模型](data-model.md#存储约定)");
    expect(rel).toContain('href="data-model.md#存储约定"');
    expect(rel).not.toContain("[数据模型]");
    const bad = markdownToHtml("[点](javascript:alert(1))");
    expect(bad).not.toContain("<a ");
    expect(bad).not.toContain("href=");
  });

  it("the assistant's Prose renders one Markdown document instead of splitting it", () => {
    const source = readFileSync(
      join(process.cwd(), "src", "app", "(user)", "dashboard", "assistant", "MediaArtifacts.tsx"),
      "utf-8",
    );
    const prose = source.slice(source.indexOf("function Prose("), source.indexOf("/**\n * An assistant message."));
    expect(prose).toContain("markdownToHtml(text)");
    expect(prose).not.toContain("splitLinks");
  });

  it("starts in rendered mode so a reload never flashes raw Markdown", () => {
    const chat = readFileSync(
      join(process.cwd(), "src", "app", "(user)", "dashboard", "assistant", "AssistantChat.tsx"),
      "utf-8",
    );
    expect(chat).toContain("const [pretty, setPretty] = useState(true);");
  });
});
