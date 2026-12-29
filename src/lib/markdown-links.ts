/**
 * src/lib/markdown-links.ts
 *
 * Bare URLs, our own artefact paths and root-relative paths that appear in a
 * model answer, recognised in one place.
 *
 * This used to live in the assistant component and its output was spliced into
 * the prose *before* Markdown parsing. That split the source at every link:
 * a table row containing `元/M` matched the relative-path rule as a link to
 * `/M`, and each fragment was then rendered on its own — the table fell apart,
 * and a `/M` unit became a blue link. The matchers belong to the inline layer
 * of the Markdown renderer now, where they can become anchors without
 * disturbing block structure.
 */

export type Segment =
  | { kind: "text"; value: string }
  | { kind: "link"; value: string; label: string };

/** Only http(s) and same-origin paths become links. A `javascript:` or `data:` URL has nowhere to go. */
export function isSafeUrl(url: string): boolean {
  return /^https?:\/\//i.test(url) || url.startsWith("/");
}

export const MARKDOWN_IMAGE = /!\[\s*([^\]]*)\s*\]\(\s*([^)\s]+)[^)]*\)/g;

/**
 * A bare address, up to the punctuation that ends it.
 *
 * The stopping set carries the CJK marks as well as the ASCII ones, and the
 * private-use/control range so it cannot swallow a code or link placeholder.
 * `*` is excluded too: `**https://x**` is emphasis around a link, not a URL
 * ending in asterisks.
 */
export const BARE_URL =
  /https?:\/\/[^\s<>()，。、；：！？“”‘’《》【】（）*\u0000-\u001f-]+[^\s<>().,;:!?，。、；：！？“”‘’《》【】（）*\u0000-\u001f-]/gi;

/**
 * One of our own artefact paths, matched by the shape it actually has.
 *
 * Runs before the generic relative-path matcher: the generic one treats any
 * run of `/segment/segment` as one path, so two artefact addresses written
 * back to back would merge into a single broken link.
 */
export const ARTIFACT_PATH = /\/api\/assistant\/artifacts\/[0-9A-Za-z]{26}(?:\?[^\s]*)?/g;

/**
 * A root-relative path, which is how a model writes one of ours.
 *
 * Requires at least two segments and a boundary that is not a letter, a digit
 * or a slash in *any* script. The previous version allowed a single segment
 * and used `\w` (ASCII only), so `2 元/M` became a link to `/M` — which both
 * looked wrong and split the surrounding Markdown table row.
 */
export const RELATIVE_PATH =
  /(?<![\p{L}\p{N}_/\u0000-\u001f-])\/[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~%-]+)+(?:\?[^\s，。、；：！？“”‘’《》【】（）\u0000-\u001f-]*)?/gu;

/** A fenced block, then an inline span. Fenced first: it contains the inline form. */
export const CODE_BLOCKS = [/```[\s\S]*?(?:```|$)/g, /`[^`\n]+`/g];

/**
 * What a shielded piece of code is replaced with while the link matchers run.
 *
 * Two private-use characters with an index between them, padded with spaces.
 * `BARE_URL` matches `[^\s<>()]+`, which a bare private-use character
 * satisfies, so an unpadded sentinel sitting next to a URL would be swallowed
 * into the href.
 */
const shieldFor = (index: number): string => ` ${index} `;
const SHIELD_BACK = / (\d+) /g;

/** Where `splitLinks` parks a matched link until it can be written back in place. */
const LINK_HOLD_SPLIT = /(\d+)/;

/**
 * Replace every code span with a placeholder, so the link matchers cannot see
 * inside it. A URL in backticks is an example of a URL, not a link.
 */
const shieldCode = (text: string): { masked: string; code: string[] } => {
  const code: string[] = [];
  let masked = text;
  for (const re of CODE_BLOCKS) {
    masked = masked.replace(re, (match) => {
      code.push(match);
      return shieldFor(code.length - 1);
    });
  }
  return { masked, code };
};

const restoreCode = (segments: Segment[], code: string[]): Segment[] => {
  if (code.length === 0) return segments;
  return segments.map((s) =>
    s.kind === "text" ? { ...s, value: s.value.replace(SHIELD_BACK, (_m, i) => code[Number(i)] ?? "") } : s,
  );
};

export function splitLinks(text: string): Segment[] {
  const segments: Segment[] = [];
  const { masked, code } = shieldCode(text);
  const push = (segment: Segment): void => {
    const last = segments[segments.length - 1];
    if (last && last.kind === "text" && segment.kind === "text") {
      last.value += segment.value;
      return;
    }
    segments.push(segment);
  };

  const links: Array<{ value: string; label: string }> = [];
  const hold = (url: string, label: string): string => {
    links.push({ value: url, label });
    return `${links.length - 1}`;
  };

  let rest = masked.replace(MARKDOWN_IMAGE, (_match, alt: string, url: string) => {
    if (!isSafeUrl(url)) return _match;
    return hold(url, alt.trim() || url);
  });

  rest = rest.replace(BARE_URL, (url: string) => (isSafeUrl(url) ? hold(url, url) : url));
  rest = rest.replace(ARTIFACT_PATH, (url: string) => (isSafeUrl(url) ? hold(url, url) : url));
  rest = rest.replace(RELATIVE_PATH, (url: string) => (isSafeUrl(url) ? hold(url, url) : url));

  for (const piece of rest.split(LINK_HOLD_SPLIT)) {
    if (!piece) continue;
    if (/^\d+$/.test(piece)) {
      const link = links[Number(piece.slice(1, -1))];
      if (link) push({ kind: "link", value: link.value, label: link.label });
      continue;
    }
    push({ kind: "text", value: piece });
  }

  const restored = restoreCode(segments, code);
  return restored.map((s) => (s.kind === "text" ? { ...s, value: s.value.replace(/[ \t]{2,}/g, " ") } : s));
}
