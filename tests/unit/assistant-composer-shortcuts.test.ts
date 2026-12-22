/**
 * tests/unit/assistant-composer-shortcuts.test.ts
 *
 * Enter sends and Shift+Enter breaks the line — the usual mapping, and it was
 * what this composer used. It is now the other way round: Enter types a newline
 * and Shift+Enter sends.
 *
 * That swap is a fork, because a textarea's shortcut is described in three
 * places at once: the handler, the placeholder, and the line under the box. They
 * have to agree, and nothing in the type system, the compiler or a test
 * elsewhere would notice if they stopped. Getting it wrong does not fail — the
 * composer just quietly starts doing something other than what it says, which
 * is the same shape of defect as telling someone to press a button that was
 * removed, and as a percentage that does not match the numbers under it.
 *
 * So this file pins the three together. The wording is read as *values* out of
 * the dictionary rather than by scanning the source for it, so a reworded
 * translation cannot make the guard lie about which key does what.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { DICTS, SUPPORTED_LOCALES } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const COMPOSER = join(ROOT, "src/app/(user)/dashboard/assistant/AssistantChat.tsx");

/**
 * The one string in the composer that tells the user what Enter does.
 *
 * It used to be two — the placeholder and the line under the box — and both
 * were on screen at once, saying the same instruction forty pixels apart. Now
 * the placeholder carries it alone and the line under the box says what it is
 * for (which conversation this is).
 */
const SHORTCUT_HINT = "assistant.placeholderHint" as const;

/**
 * Stands in for the Shift+Enter mention while the text is taken apart. Plain
 * printable characters, because a NUL would make this file binary and a space
 * would collide with the spaces the hints are full of.
 */
const SENTINEL = "<<SHIFTED-ENTER>>";

/**
 * Whether a hint attaches the given words to one particular key.
 *
 * Checking that the text merely *contains* "send" and "new line" is worthless:
 * "Enter to send · Shift+Enter for a new line" contains both, so the old
 * wording passes a test written that way. What has to hold is which description
 * follows which key, so the text is cut at the two mentions and each half is
 * judged on its own words.
 */
function saysAbout(text: string, shifted: boolean, words: readonly string[]): boolean {
  // Masking the shifted mention leaves exactly one plain "Enter" to find.
  const marked = text.replace(/Shift\+Enter/g, SENTINEL);

  const at = shifted ? marked.indexOf(SENTINEL) : marked.indexOf("Enter");
  if (at < 0) return false;
  const start = at + (shifted ? SENTINEL.length : "Enter".length);

  // Stop at the other key, so neither half is judged on the other's words.
  const otherAt = shifted ? marked.indexOf("Enter", start) : marked.indexOf(SENTINEL, start);
  const segment = marked.slice(start, otherAt < 0 ? marked.length : otherAt);
  return words.some((w) => segment.toLowerCase().includes(w.toLowerCase()));
}

const SENDS = { "zh-CN": ["发送"], en: ["send"] } as const;
const BREAKS_LINE = { "zh-CN": ["换行", "新行"], en: ["new line"] } as const;

describe("the composer sends on the key it says it sends on", () => {
  it("Shift+Enter is the sending key in the handler", () => {
    const src = readFileSync(COMPOSER, "utf8");
    // The sending branch must be bound to the shift modifier…
    expect(src).toMatch(/e\.key === "Enter" && e\.shiftKey/);
    // …and the plain-Enter branch must be gone, which is the shape the old
    // mapping had. Asserting its absence is what stops this from passing
    // because some other `e.shiftKey` appears somewhere in the file.
    expect(src).not.toMatch(/e\.key === "Enter" && !e\.shiftKey/);
  });

  it("every locale attaches the sending key to Shift+Enter, not to Enter", () => {
    for (const locale of SUPPORTED_LOCALES) {
      const text = DICTS[locale][SHORTCUT_HINT];
      expect(text, `${locale} is missing ${SHORTCUT_HINT}`).toBeTruthy();
      expect(text, `${locale}/${SHORTCUT_HINT} does not mention Shift+Enter`).toContain("Shift+Enter");
      expect(
        saysAbout(text, true, SENDS[locale]),
        `${locale}/${SHORTCUT_HINT} does not say Shift+Enter sends: ${text}`,
      ).toBe(true);
      expect(
        saysAbout(text, false, BREAKS_LINE[locale]),
        `${locale}/${SHORTCUT_HINT} does not say Enter breaks the line: ${text}`,
      ).toBe(true);
    }
  });

  it("and nothing else in the assistant's strings says it a second time", () => {
    // The duplicate was the whole point of the change: the placeholder and the
    // line under the box both carried the shortcut, and both were on screen
    // together. A second copy is not a backup — it is the same instruction
    // read twice, and the reader has to work out which one to believe.
    for (const locale of SUPPORTED_LOCALES) {
      const carriers = Object.entries(DICTS[locale])
        .filter(([key, value]) => key.startsWith("assistant.") && value.includes("Shift+Enter"))
        .map(([key]) => key);
      expect(
        carriers,
        `${locale}: the shortcut is described more than once`,
      ).toEqual([SHORTCUT_HINT]);
    }
  });

  it("and the line under the box says what it is for instead", () => {
    // The conversation's name, and nothing else. It used to fall back to the
    // shortcut when there was no name yet, which is how the two of them ended
    // up on screen together.
    const src = readFileSync(COMPOSER, "utf8");
    expect(src, "the shortcut is still under the box").not.toContain("assistant.composerHint");
    expect(src, "the line under the box still falls back to the shortcut").not.toMatch(
      /currentTitle\s*\?\?/,
    );
    // And the key it used is gone from the dictionary rather than left over:
    // an unused label is a label somebody will reuse.
    const dict = readFileSync(join(ROOT, "src", "lib", "i18n", "dict.ts"), "utf-8");
    expect(dict, "the old key is still in the dictionary").not.toContain('"assistant.composerHint"');
  });

  it("keeps the line under the box to one line", () => {
    // A long generated thread title used to wrap under the composer and push
    // the whole bottom of the chat into a block of grey text. One line, with
    // the full title available on hover.
    const src = readFileSync(COMPOSER, "utf8");
    expect(src).toMatch(
      /<p[\s\S]{0,160}className="mt-1\.5 truncate px-3 text-center text-xs text-muted-foreground"[\s\S]{0,120}title=\{currentTitle\}/,
    );
  });

  it("the box can show the line Enter just inserted", () => {
    const src = readFileSync(COMPOSER, "utf8");
    // Enter no longer sends, so it is how a message is made longer than one
    // line. A textarea pinned to `rows={1}` with no resize would keep the new
    // line off screen and the caret on a line nobody can see. The cap is CSS
    // (`max-h-40`); the growth has to be scripted.
    expect(src).toMatch(/el\.style\.height = `\$\{el\.scrollHeight\}px`/);
    // …and resetting to auto first, or the box only ever grows.
    expect(src).toMatch(/el\.style\.height = "auto";\s*\n\s*el\.style\.height/);
  });
});
