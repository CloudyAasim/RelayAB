/**
 * tests/unit/assistant-viewport-fit.test.ts
 *
 * The assistant is the one screen that owns the whole viewport: it cancels the
 * shell's padding and pins the composer to the bottom edge. That makes it the
 * one screen where a unit the browser does not understand turns into a page
 * that looks broken, and these are the ways that happens.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(process.cwd(), "src");
const CHAT = [
  join(SRC, "app", "(user)", "dashboard", "assistant", "AssistantChat.tsx"),
  join(SRC, "features", "assistant", "components", "Conversation.tsx"),
  join(SRC, "features", "assistant", "components", "Composer.tsx"),
].map((file) => readFileSync(file, "utf-8")).join("\n");
const ROOT_LAYOUT = readFileSync(join(SRC, "app", "layout.tsx"), "utf-8");
const SHELL = readFileSync(join(SRC, "components", "layouts", "AuthenticatedLayout.tsx"), "utf-8");

/** The class list of the element whose classes contain `needle`. */
function classListWith(needle: string): string {
  for (const match of CHAT.matchAll(/className="([^"]+)"/g)) {
    if (match[1].includes(needle)) return match[1];
  }
  return "";
}

/** The class list of the first element after a marker in the source. */
function classListAfter(marker: string): string {
  const at = CHAT.indexOf(marker);
  if (at < 0) return "";
  return CHAT.slice(at).match(/className="([^"]+)"/)?.[1] ?? "";
}

describe("assistant: the chat fits the viewport", () => {
  it("fills the shell height chain (shell h-dvh -> main flex-1 min-h-0 -> chat h-full min-h-0)", () => {
    const shell = readFileSync(join(process.cwd(), "src", "components", "layouts", "AuthenticatedLayout.tsx"), "utf8");
    expect(shell).toContain('immersive ? "h-dvh min-h-0 overflow-hidden" : "min-h-screen"');
    expect(shell).toContain('"min-h-0 flex-1 overflow-hidden p-0"');
    expect(CHAT).toContain("flex h-full min-h-0 w-full flex-col");
  });

  it("has no minimum height", () => {
    // A floor is a promise the viewport may not keep: a phone in landscape is
    // shorter than 384px, and honouring the floor puts the composer below the
    // fold on exactly the devices with the least room.
    const match = CHAT.match(/className="[^"]*\bmin-h-\[\d+rem\][^"]*"/);
    expect(match, `a rem minimum height crept back: ${match?.[0] ?? ""}`).toBeNull();
  });

  it("never reaches outside the box that clips it", () => {
    // The page body is rendered inside an `overflow-hidden` element, so a child
    // that pokes out with negative margins is cut off at the edge. This is what
    // trimmed the chat's top bar and composer: the `-mx-*`/-mt-*/-mb-* that
    // looked like a way to get full-bleed. On a desktop the centred reading
    // column left slack to absorb the overflow, so it hid there and only
    // showed on a phone, where the column is the full width.
    expect(CHAT, "the chat still uses negative margins to escape its container").not.toMatch(
      /-\m[xtb]-\d/,
    );
  });

  it("gets its edges from the shell instead", () => {
    // Same edge-to-edge result, achieved by dropping the page padding on the
    // route rather than by cancelling it from the inside out.
    expect(SHELL).toContain("EDGE_TO_EDGE_ROUTES");
    expect(SHELL).toMatch(/EDGE_TO_EDGE_ROUTES\.has\(pathname\)/);
    expect(SHELL).toContain('"/dashboard/assistant"');
  });

  it("lets the message list scroll instead of the page", () => {
    expect(CHAT).toContain("ref={scrollRef}");
    // `min-h-0` is what lets a flex child actually shrink below its content,
    // which is the difference between the list scrolling and the page growing.
    expect(CHAT).toContain("min-h-0 flex-1 overflow-y-auto");
  });

  it("keeps the top bar off the page edge, the way the composer keeps off the bottom edge", () => {
    // The composer has `pb-2`: eight pixels between the input box and the
    // bottom of the window. The top bar had nothing above it, so it sat flush
    // against the app header on a phone and against the top of the window on a
    // desktop - one column whose two edges did not agree with each other.
    //
    // The app header is `lg:hidden`, so the bar's top edge is a different
    // thing on the two screens, and both of them looked wrong: on a phone the
    // 「新对话 / 历史对话」 row was welded to the header above it, on a desktop
    // it was welded to the top of the window.
    const topBar = classListAfter("---- toolbar:");
    const composer = classListWith("shrink-0 bg-background");

    // Normalize both edges to rem: the top bar uses the spacing scale (pt-2 =
    // 0.5rem) and the composer pads by calc(0.5rem + safe-area) so the keyboard
    // never covers the input; the base distance must still agree.
    const topRaw = topBar.match(/\bpt-(\d+(?:\.\d+)?)\b/)?.[1];
    const topGap = topRaw === undefined ? undefined : Number(topRaw) / 4;
    const pbRaw = composer.match(/\bpb-(\d+(?:\.\d+)?)\b/)?.[1];
    const calcRaw = composer.match(/pb-\[calc\((\d+(?:\.\d+)?)rem/)?.[1];
    const bottomGap = pbRaw !== undefined ? Number(pbRaw) / 4 : calcRaw === undefined ? undefined : Number(calcRaw);

    expect(topGap, "the top bar has no gap above it").toBeDefined();
    expect(bottomGap, "the composer has no gap below it").toBeDefined();
    // The same distance apart, not two distances somebody chose separately.
    expect(topGap, "the two edges are not the same distance apart").toBe(bottomGap);
  });
});

describe("root layout: the on-screen keyboard", () => {
  it("asks the browser to shrink the layout viewport when the keyboard opens", () => {
    // The keyboard is an overlay by default, and a composer pinned to the
    // bottom of a full-height chat is exactly what ends up underneath it.
    expect(ROOT_LAYOUT).toContain("interactiveWidget");
    expect(ROOT_LAYOUT).toContain("resizes-content");
  });

  it("caps the zoom so focusing a field cannot leave the page sideways-scrolled", () => {
    expect(ROOT_LAYOUT).toContain("maximumScale");
  });
});
