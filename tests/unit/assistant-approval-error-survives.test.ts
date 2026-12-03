/**
 * tests/unit/assistant-approval-error-survives.test.ts
 *
 * An approval failed and the reason was on screen for about one frame.
 *
 * The chain: the administrator pressed 同意; the server claimed the action,
 * the apply threw, and the route wrote the real reason into the row with
 * `status = "failed"` *before* answering — that is deliberate, so the proposal is
 * not left looking actionable forever. The client read the message out of the
 * response and put it in state, then reloaded the queue.
 *
 * And the queue no longer contained that action. When it was the only pending
 * one, the list was empty, and the component returned its empty-state paragraph
 * *before* reaching the error banner further down. So the banner existed for the
 * duration of one `fetch` and was then unmounted by the very reload that was
 * supposed to keep the panel honest.
 *
 * Nothing about the failure was lost on the server — `result` holds the wording,
 * and for a media provider that is the complete list of what validation objected
 * to. But this panel is the only place an administrator reads it, and the panel
 * never loads a non-pending action, so `result` is written by every failed
 * approval and read by nothing.
 *
 * The banner is built once, above the early return, and rendered by both
 * branches. These assertions are about structure rather than behaviour because
 * the error lives in component state that a server-side render cannot seed.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { toolDefinitions } from "@/lib/assistant/tools";

const ROOT = process.cwd();
const PANEL = readFileSync(
  join(ROOT, "src", "app", "(user)", "dashboard", "assistant", "PendingActions.tsx"),
  "utf-8",
);
const ROUTE = readFileSync(
  join(ROOT, "src", "app", "api", "assistant", "actions", "[id]", "route.ts"),
  "utf-8",
);
const TOOLS = readFileSync(join(ROOT, "src", "lib", "assistant", "tools.ts"), "utf-8");

describe("a failed approval stays on screen", () => {
  it("the banner is built before the empty-state return, not after it", () => {
    // The order is the whole bug. Rendered after the return, it can never appear
    // on the empty queue — which is the only queue a failed approval leaves.
    const banner = PANEL.indexOf("const errorBanner");
    const earlyReturn = PANEL.indexOf("if (actions.length === 0)");
    expect(banner, "the banner is not a named node any more").toBeGreaterThan(-1);
    expect(earlyReturn, "the empty-state return is gone").toBeGreaterThan(-1);
    expect(banner).toBeLessThan(earlyReturn);
  });

  it("and both branches render it", () => {
    // Two uses: the queue-empty return and the list itself. One use would leave
    // the message invisible in whichever case it was left out of.
    expect(PANEL.match(/\{errorBanner\}/g)?.length).toBe(2);
  });

  it("and it carries the server's wording rather than a status code", () => {
    // `HTTP 422` tells an administrator nothing they can act on. The body of a
    // media-provider failure is the list of fields validation rejected.
    // The server's wording is still what the fallback carries — `apiErrorMessage`
    // only replaces it when the code maps to a fixed sentence, and every code this
    // route emits (`apply_failed`, `bad_state`, `already_resolved`,
    // `api_key_required`) is deliberately absent from that table.
    expect(PANEL).toContain("json?.error?.message ?? `HTTP ${res.status}`");
    expect(PANEL).toMatch(/setError\(\s*apiErrorMessage\(t, json\?\.error\?\.code,/);
  });

  it("the reload that empties the queue no longer clears the message", () => {
    // `setError(null)` belongs to the start of a decision, not to a reload.
    // Reloading on every pending change means anything else would clear it
    // within a frame of it arriving.
    expect(PANEL.match(/setError\(null\)/g)?.length).toBe(1);
  });

  it("the reason is stored where a failed apply put it", () => {
    // So the message on screen and the row in the database say the same thing.
    // The trailing `"applied"` is the state the row is required to be in:
    // `claimAssistantAction` writes `applied` before the change is attempted,
    // so a failure still has to be recorded against a row that is no longer
    // pending. Named here rather than matched loosely, because the point of the
    // assertion is that a reason is stored *at all*.
    expect(ROUTE).toMatch(/setAssistantActionStatus\(me\.id, id, "failed", message, "applied"\)/);
  });

  it("and it is written to a row that is still the one being applied", () => {
    // The reject path must not be able to land on a row an approve already
    // took: the configuration would be changed and the queue would say it was
    // refused. `from` defaults to `pending`, and the approve path has moved
    // the row off `pending` by the time it writes.
    const reject = ROUTE.slice(ROUTE.indexOf('parsed.data.decision === "reject"'));
    expect(reject.slice(0, 400)).toContain('setAssistantActionStatus(me.id, id, "rejected"');
    expect(reject.slice(0, 400), "the reject passes a from-state, so it can hit a claimed row").not.toMatch(
      /"rejected",\s*[^)]*,\s*"applied"/,
    );
  });
});

describe("the panel only ever reads pending actions", () => {
  it("which is why the stored reason has nowhere to appear", () => {
    // Not a fix — a record of what this component does not do. The guard above
    // is about the message appearing at the moment it is needed; a failed action
    // leaving the queue is correct, and nothing here contradicts that.
    expect(PANEL).toContain("/api/assistant/actions?status=pending");
  });
});

describe("the assistant can read the reason too", () => {
  // The half of this that is worse than a flash. The assistant proposed a media
  // update, the approval failed, and `list_my_proposals` returned `status:
  // "failed"` and nothing else — so it produced three ranked guesses at the
  // cause and asked the user to paste a message the interface had already
  // discarded. The reason was in the row both times.
  it("the projection carries `result` rather than the status alone", () => {
    expect(TOOLS).toContain("result: a.result ?? null,");
  });

  it("and the tool description says to read it", () => {
    // The description itself moved out of `tools.ts` and into the two-language
    // table in `tool-text.ts`, so the guard reads the catalogue the model is
    // actually handed rather than a slice of the source file. The wording it
    // is checking — "read `result` first" — is unchanged.
    const def = toolDefinitions(true).find((t) => t.function.name === "list_my_proposals")!;
    expect(def.function.description).toMatch(/result/);
    // "照它改，不要靠推断猜" — the alternative that was actually taken.
    expect(def.function.description).toMatch(/猜/);
  });
});