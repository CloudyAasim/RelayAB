/**
 * src/lib/markdown.ts
 *
 * A deliberately small, dependency-free Markdown renderer.
 *
 * It exists for exactly one job: the admin docs must be able to show the media
 * adapter protocol **from the very same file that lives in the repo**
 * (`docs/模型适配协议/README.md`), so the panel and the repository can never
 * drift apart. Pulling in a full Markdown library (and shipping it to the
 * browser) for that is not worth it.
 *
 * Supported: ATX headings, fenced code, pipe tables, ordered/unordered lists,
 * blockquotes, horizontal rules, paragraphs, and inline code/bold/italic/links.
 * Anything else renders as plain text — and the source is always still
 * available verbatim through the copy buttons, which is what operators paste
 * into an AI assistant.
 *
 * Line breaks are CommonMark's by default: a single newline inside a paragraph
 * is a *soft* break and joins with a space, a blank line starts a new one. That
 * is right for the protocol files, which are hard-wrapped at 80 columns — kept
 * as written, every file would break mid-sentence on screen. A surface that
 * instead promises an operator "what you typed is what you get" opts in with
 * `{ breaks: true }`; that is a GitHub-flavoured hard break, and it only ever
 * changes a newline inside a paragraph (code fences, lists and tables never see
 * one).
 */

import { ARTIFACT_PATH, BARE_URL, RELATIVE_PATH, isSafeUrl } from "./markdown-links";

const CODE_FENCE = /```(\w*)\s*$/;
const CLOSING_FENCE = /^```\s*$/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const HR = /^(-{3,}|\*{3,}|_{3,})\s*$/;
const UNORDERED = /^\s*[-*]\s+(.*)$/;
const ORDERED = /^\s*\d+\.\s+(.*)$/;
const QUOTE = /^>\s?(.*)$/;
const TABLE_SEP = /^\|?[\s:|-]+\|[\s:|-]*$/;
const BLOCK_START = /^(#{1,6}\s|```|>|\s*[-*]\s|\s*\d+\.\s|\|)/;

/** Placeholder for extracted inline code; NUL cannot occur in Markdown input. */
const CODE_TOKEN = (index: number) => `\u0000${index}\u0000`;

/**
 * Placeholder for a kept line break, which is why it is not a space.
 *
 * The paragraph text has to go through `renderInline`, and that escapes what it
 * is given — a literal `<br />` written into the buffer would come out as text.
 * A control character survives escaping untouched, is substituted only after
 * the inline spans are done, and cannot be typed into a textarea, so it cannot
 * collide with prose the way a printable sentinel would.
 */
const LINE_BREAK_TOKEN = "\u0001";

export interface MarkdownOptions {
  /**
   * Keep a single newline inside a paragraph as a line break.
   *
   * Off by default: the protocol files are hard-wrapped, so honouring their
   * newlines would shred every paragraph on the reference pages. On for a body
   * an operator typed into a textarea and was told would keep its line breaks.
   */
  breaks?: boolean;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Inline spans only — no block wrapper.
 *
 * The block renderer above wraps its output in `<p>`, which is right for a
 * document and wrong for a sentence dropped into a paragraph: a `<p>` inside a
 * `<p>` is not a thing, and the browser closes the outer one and starts again.
 *
 * This is what a dictionary string wants. The dictionary carries markdown in a
 * few places — `**emphasis**` and `` `code` `` — and the panels that show those
 * strings used to print the markers verbatim, because a `<p>` prints what it is
 * given. The reader saw `**here is the important part**` with the asterisks
 * still on it.
 *
 * It escapes before it emits anything, exactly like the block renderer, so a
 * string cannot introduce markup that runs.
 */
export function inlineMarkdownToHtml(text: string): string {
  return renderInline(text);
}

/** Private-use tokens for links held out of the escape/emphasis pass. */
const LINK_TOKEN = (index: number): string => `${index}`;
const LINK_TOKEN_RE = /(\d+)/g;

/** A link destination that is safe to place in `href`. */
function isSafeMarkdownHref(href: string): boolean {
  // Docs legitimately use sibling-relative links (`data-model.md`,
  // `../README.md`) and anchors, not only `/…` and `https://…`. An explicit
  // scheme is allowed only for http(s)/mailto — nothing executable.
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(href.trim());
  if (!scheme) return true;
  return /^(?:https?|mailto)$/i.test(scheme[1]);
}

/**
 * Inline spans, applied after escaping so nothing can inject markup.
 *
 * Links are resolved here rather than by splitting the source beforehand:
 * bare URLs and root-relative paths are held as tokens, the surrounding text
 * is escaped and formatted, and only then are the anchors substituted. That
 * keeps block structure (tables, lists, headings) intact even when a row
 * contains a URL or a path.
 */
function renderInline(text: string): string {
  const codes: string[] = [];
  let out = text.replace(/`([^`]+)`/g, (_m, code: string) => {
    codes.push(code);
    return CODE_TOKEN(codes.length - 1);
  });

  const links: Array<{ href: string; label: string }> = [];
  const hold = (href: string, label: string): string => {
    links.push({ href, label });
    return LINK_TOKEN(links.length - 1);
  };

  // Explicit Markdown links/images first: their destinations must not be
  // scanned as bare URLs a second time, and an empty target becomes plain text.
  out = out.replace(
    /!?\[([^\]]*)\]\(\s*([^)\s]*)\s*\)/g,
    (match: string, label: string, href: string) => {
      if (!href) return label;
      if (!isSafeMarkdownHref(href)) return match;
      const visible = label.trim();
      return hold(href, visible || href);
    },
  );

  // Bare addresses and root-relative paths, outside code spans and links.
  out = out.replace(BARE_URL, (url: string) => (isSafeUrl(url) ? hold(url, url) : url));
  out = out.replace(ARTIFACT_PATH, (url: string) => (isSafeUrl(url) ? hold(url, url) : url));
  out = out.replace(RELATIVE_PATH, (url: string) => (isSafeUrl(url) ? hold(url, url) : url));

  out = escapeHtml(out);
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  // Whatever backticks are left were never paired. The pairs are gone by now —
  // they are `<code>` elements — so these are the leftovers from a model that
  // opened a code span and then wrote prose instead, or closed one that was
  // never opened. Rendering them puts a stray character at the end of a
  // sentence, and a run of text after a URL is exactly what a browser decides
  // is a link: the reader gets a long blue thing that is not one, with a
  // backtick hanging off the end of it, and no way to tell which half is
  // punctuation. Dropping the character leaves the words, which is what the
  // model meant.
  out = out.replace(/`/g, "");
  out = out.replace(LINK_TOKEN_RE, (_m, index: string) => {
    const link = links[Number(index)];
    if (!link) return "";
    const label = escapeHtml(link.label)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    return (
      `<a href="${escapeHtml(link.href)}" target="_blank" rel="noreferrer noopener" ` +
      `class="underline underline-offset-2">${label}</a>`
    );
  });
  out = out.replace(/\u0000(\d+)\u0000/g, (_m, index: string) => {
    const code = codes[Number(index)] ?? "";
    return `<code class="rounded bg-muted px-1 py-0.5 text-[0.85em]">${escapeHtml(code)}</code>`;
  });
  return out;
}

type TableAlign = "left" | "center" | "right";

/**
 * Split one pipe-table row, respecting escaped pipes and pipes inside code
 * spans. The naive `split("|")` broke a path like `` `/v1/a\|b` `` into two
 * cells and shifted every column after it.
 */
function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells: string[] = [];
  let current = "";
  let inCode = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "\\" && trimmed[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (ch === "`") {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (ch === "|" && !inCode) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parseTableAlignments(separator: string): TableAlign[] {
  return splitTableRow(separator).map((cell) => {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    return "left";
  });
}

/**
 * A short cell is kept on one line.
 *
 * Under `table-layout: auto`, a column whose content can wrap between every
 * character (CJK does) has a min-content width of one glyph — so the browser
 * squeezed a 「能力」 column to one character wide to make room for a long
 * neighbour. Marking short cells `nowrap` gives them their real minimum, while
 * long cells are allowed to wrap anywhere.
 */
function isShortTableCell(raw: string): boolean {
  const text = raw
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .trim();
  if (!text) return false;
  return [...text].length <= 16;
}

function tableCellClass(align: TableAlign, extra?: string): string {
  const classes = [extra, align !== "left" ? `md-align-${align}` : ""].filter(Boolean);
  return classes.length > 0 ? ` class="${classes.join(" ")}"` : "";
}

export function markdownToHtml(markdown: string, options: MarkdownOptions = {}): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  const codeBlocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    const fence = CODE_FENCE.exec(line);
    if (fence) {
      const buffer: string[] = [];
      i += 1;
      while (i < lines.length && !CLOSING_FENCE.test(lines[i])) {
        buffer.push(lines[i]);
        i += 1;
      }
      i += 1; // closing fence
      codeBlocks.push(
        `<pre><code data-lang="${escapeHtml(fence[1] || "")}">${escapeHtml(buffer.join("\n"))}</code></pre>`,
      );
      out.push(CODE_TOKEN(codeBlocks.length - 1));
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (HR.test(line.trim())) {
      out.push("<hr />");
      i += 1;
      continue;
    }

    if (
      line.trim().startsWith("|") &&
      i + 1 < lines.length &&
      TABLE_SEP.test(lines[i + 1].trim())
    ) {
      const header = splitTableRow(line);
      const alignments = parseTableAlignments(lines[i + 1].trim());
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      // Ragged tables are padded to the widest row so every column keeps its
      // own width instead of a short row pulling the grid out of shape.
      const columns = Math.max(
        header.length,
        alignments.length,
        ...rows.map((row) => row.length),
      );
      const padRow = (row: string[]): string[] => {
        const padded = row.slice(0, columns);
        while (padded.length < columns) padded.push("");
        return padded;
      };
      const alignAt = (index: number): TableAlign => alignments[index] ?? "left";
      const headerCells = padRow(header)
        .map((cell, index) =>
          `<th${tableCellClass(alignAt(index), "md-cell-nowrap")}>${renderInline(cell)}</th>`,
        )
        .join("");
      const bodyRows = rows
        .map((row) => {
          const cells = padRow(row)
            .map((cell, index) => {
              const extra = isShortTableCell(cell) ? "md-cell-nowrap" : "";
              return `<td${tableCellClass(alignAt(index), extra)}>${renderInline(cell)}</td>`;
            })
            .join("");
          return `<tr>${cells}</tr>`;
        })
        .join("");
      out.push(
        `<div class="md-table-wrap"><table class="md-table"><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table></div>`,
      );
      continue;
    }

    const quote = QUOTE.exec(line);
    if (quote) {
      const buffer: string[] = [];
      while (i < lines.length) {
        const m = QUOTE.exec(lines[i]);
        if (!m) break;
        buffer.push(m[1]);
        i += 1;
      }
      out.push(`<blockquote>${markdownToHtml(buffer.join("\n"), options)}</blockquote>`);
      continue;
    }

    const unordered = UNORDERED.exec(line);
    const ordered = ORDERED.exec(line);
    if (unordered || ordered) {
      const matcher = unordered ? UNORDERED : ORDERED;
      const items: string[] = [];
      while (i < lines.length) {
        const m = matcher.exec(lines[i]);
        if (!m) break;
        items.push(`<li>${renderInline(m[1])}</li>`);
        i += 1;
      }
      out.push(unordered ? `<ul>${items.join("")}</ul>` : `<ol>${items.join("")}</ol>`);
      continue;
    }

    if (line.trim() === "") {
      out.push("");
      i += 1;
      continue;
    }

    const buffer: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !BLOCK_START.test(lines[i]) &&
      !HR.test(lines[i].trim())
    ) {
      buffer.push(lines[i]);
      i += 1;
    }
    if (buffer.length > 0) {
      // CommonMark soft break (a space) unless the caller asked for hard ones.
      // The token, not the tag: `renderInline` escapes everything it is given.
      const text = buffer.join(options.breaks ? LINE_BREAK_TOKEN : " ");
      out.push(`<p>${renderInline(text)}</p>`);
    } else {
      i += 1;
    }
  }

  return out
    .join("\n")
    .replace(/\u0001/g, "<br />")
    .replace(/\u0000(\d+)\u0000/g, (_m, index: string) => codeBlocks[Number(index)] ?? "");
}

/** Markdown with all syntax removed — what you want when pasting into a chat box. */
export function markdownToPlainText(markdown: string): string {
  return markdown
    .replace(/^```.*$/gm, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\|?[\s:|-]+\|[\s:|-]*$/gm, "")
    .replace(/\|/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
