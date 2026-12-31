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
import { afterEach, describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { toolDefinitions } from "@/lib/assistant/tools";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { assistantApi } from "@/features/assistant/api";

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
const API = readFileSync(join(ROOT, "src", "features", "assistant", "api.ts"), "utf-8");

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
    // media-provider failure is the list of fields validation rejected, and
    // `apply_failed`/`bad_state` deliberately fall back to that message rather
    // than a generic status-code sentence.
    expect(PANEL).toContain("apiErrorMessage(t, err.code, err.message)");
    expect(PANEL).toContain("setError(apiErrorMessage(t, err.code, err.message))");
    expect(API).toContain("body: { decision }");
    const passthrough = ((key: string) => key) as Parameters<typeof apiErrorMessage>[0];
    expect(apiErrorMessage(passthrough, "apply_failed", "name: required")).toBe("name: required");
    expect(apiErrorMessage(passthrough, "bad_state", "already claimed")).toBe("already claimed");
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
    expect(PANEL).toContain('assistantApi.actions.list("pending")');
    const list = API.slice(API.indexOf("list:"), API.indexOf("decide:"));
    expect(list).toContain("query: { status }");
  });
});

describe("the action client sends the pending-only read and decision-only write", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lists only pending actions", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ ok: true, data: { actions: [] } }), { status: 200 });
      }),
    );

    await expect(assistantApi.actions.list("pending")).resolves.toEqual({ actions: [] });
    expect(calls[0].url).toBe("/api/assistant/actions?status=pending");
    expect(calls[0].init.method).toBe("GET");
  });

  it("sends only the decision when approving or rejecting", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ ok: true, data: { status: "applied" } }), { status: 200 });
      }),
    );

    await assistantApi.actions.decide("a1", "approve");
    await assistantApi.actions.decide("a1", "reject");
    expect(calls.map((call) => call.url)).toEqual([
      "/api/assistant/actions/a1",
      "/api/assistant/actions/a1",
    ]);
    expect(calls.map((call) => JSON.parse(String(call.init.body)))).toEqual([
      { decision: "approve" },
      { decision: "reject" },
    ]);
    expect(JSON.stringify(calls)).not.toMatch(/apiKey/i);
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