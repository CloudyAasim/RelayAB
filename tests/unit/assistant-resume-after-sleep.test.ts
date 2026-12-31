/**
 * tests/unit/assistant-resume-after-sleep.test.ts
 *
 * The assistant used to stop working the moment the user looked away.
 *
 * Two things were wrong, and both had the same shape — a turn tied to the
 * page that started it:
 *
 *  1. Returning to the tab aborted the in-flight fetch and reloaded the
 *     transcript. Alt-tabbing to another app, opening a fullscreen app, or
 *     unlocking a phone all fired `visibilitychange`; the abort propagated
 *     through `req.signal` and cancelled the upstream model call on the server.
 *  2. Navigating to another page inside the console unmounted the component,
 *     which stopped reading the stream and lost every delta; coming back loaded
 *     the persisted transcript — half-written until the round ended — with an
 *     enabled send button.
 *
 * The fix is a server-owned turn (`active-turns.ts`) with reattachable SSE
 * connections (`turn-stream.ts`) and a client that resumes instead of aborting.
 * These assertions pin the properties that would silently regress: the route
 * must not pass the request signal, the visibility handler must not abort a
 * healthy stream, and coming back must reattach to a running turn.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const CHAT = read("src/features/assistant/hooks/useAssistantSession.ts");
const COMPOSER = read("src/features/assistant/components/Composer.tsx");
const API = read("src/features/assistant/api.ts");
const ROUTE = read("src/app/api/assistant/chat/route.ts");
const THREADS = read("src/app/api/assistant/threads/route.ts");

describe("a turn is not cancelled by the connection that started it", () => {
  it("the route never wires the request signal into the turn loop", () => {
    expect(ROUTE).not.toMatch(/signal:\s*req\.signal/);
    expect(ROUTE).not.toMatch(/signal:\s*request\.signal/);
  });

  it("it passes the turn's own controller signal", () => {
    expect(ROUTE).toMatch(/const active = beginActiveTurn\(\{ userId: me\.id, threadId: thread\.id \}\)/);
    expect(ROUTE).toMatch(/signal: active\.signal/);
  });

  it("the turn runs detached from the response stream", () => {
    // The response is built from the registry before/whether or not anyone is
    // reading it; closing that stream does not await or cancel `runChat`.
    expect(ROUTE).toMatch(/const response = turnSseResponse\(thread\.id,/);
    expect(ROUTE).toMatch(/finishActiveTurn\(thread\.id\)/);
    expect(ROUTE).toMatch(/emitActiveTurn\(thread\.id/);
  });

  it("a second concurrent turn for the same account is refused rather than interleaved", () => {
    expect(ROUTE).toMatch(/findActiveThreadForUser\(me\.id\)/);
    expect(ROUTE).toMatch(/failWithRetryAfter\(\s*"turn_in_progress"/);
  });
});

describe("returning to the foreground does not abort a live turn", () => {
  it("there is no abort in the visibility handler", () => {
    const start = CHAT.indexOf("const onVisible = () => {");
    expect(start).toBeGreaterThan(-1);
    const body = CHAT.slice(start, start + 600);
    // The regression this guards against: abort on every return from another
    // app / lock screen. A healthy stream has nothing to abort here.
    expect(body).not.toMatch(/abortRef/);
    // The only acceptable abort is the stale-socket reconnect, gated on the
    // stream having been silent past the server keep-alive interval.
    expect(body).toMatch(/STALE_STREAM_MS/);
    expect(body).toMatch(/reconnectRef\.current = true;\s*connectionRef\.current\.abort\(\);/);
  });

  it("the old destructive recovery is gone", () => {
    expect(CHAT).not.toMatch(/wasHiddenRef/);
    expect(CHAT).not.toMatch(/abortRef\.current\?\.abort\(\)/);
    expect(CHAT).not.toMatch(/setBusy\(false\);\s*void loadThread\(threadId\);/);
  });

  it("and the listeners are cleaned up", () => {
    expect(CHAT).toMatch(/removeEventListener\("visibilitychange", onVisible\)/);
    expect(CHAT).toMatch(/removeEventListener\("focus", onVisible\)/);
  });
});

describe("leaving and coming back picks the running turn up again", () => {
  it("the threads read carries the active turn id", () => {
    expect(THREADS).toMatch(/findActiveThreadForUser\(me\.id\)/);
    expect(THREADS).toMatch(/activeThreadId/);
    expect(CHAT).toMatch(/activeThreadId/);
    expect(CHAT).toMatch(/if \(activeThreadId\) \{[\s\S]{0,120}?void attachRef\.current\(activeThreadId\)/);
  });

  it("the client resumes through the reattach endpoint with a snapshot first", () => {
    expect(CHAT).toMatch(/assistantApi\.threads\.stream\(turnThread/);
    expect(CHAT).toMatch(/assistantApi\.threads\.stream\(id/);
    expect(API).toMatch(/\/api\/assistant\/threads\/\$\{encodeURIComponent\(id\)\}\/stream/);
    expect(API).toContain("rawResponse: true");
    expect(CHAT).toMatch(/evt\.type === "snapshot" && evt\.snapshot/);
    expect(CHAT).toContain("attachToActiveTurn");
  });

  it("reopens the last conversation if the turn finished while the page was unmounted", () => {
    expect(CHAT).toContain("LAST_THREAD_KEY");
    expect(CHAT).toMatch(/if \(saved && ids\.includes\(saved\)\) setThreadId\(saved\)/);
    expect(CHAT).toMatch(/function newThread\(\) \{[\s\S]{0,120}?writeLastThread\(null\)/);
  });

  it("a connection drop is retried before it is reported as interrupted", () => {
    expect(CHAT).toMatch(/MAX_RESUME_ATTEMPTS/);
    expect(CHAT).toMatch(/if \(next\.status === 204\) return "ended"/);
    // A read error is not the end: the turn is still running server-side.
    expect(CHAT).toMatch(/res = null;\s*continue;/);
  });

  it("unmount closes only the reader, never the turn", () => {
    expect(CHAT).toMatch(/mountedRef\.current = false;\s*connectionRef\.current\?\.abort\(\);/);
    // No cancel request in the unmount cleanup — only stopTurn sends one.
    const cleanupAt = CHAT.indexOf("mountedRef.current = false;");
    const cleanup = CHAT.slice(cleanupAt, cleanupAt + 200);
    expect(cleanup).not.toContain("/cancel");
  });

  it("the stop button asks the server to cancel the turn explicitly", () => {
    const start = CHAT.indexOf("function stopTurn");
    expect(start).toBeGreaterThan(-1);
    const body = CHAT.slice(start, start + 700);
    expect(body).toContain("assistantApi.threads.cancel(id)");
    expect(API).toContain("/cancel");
    expect(body).toMatch(/cancelledRef\.current = true/);
    expect(COMPOSER).toMatch(/onClick=\{stopTurn\}/);
  });
});
