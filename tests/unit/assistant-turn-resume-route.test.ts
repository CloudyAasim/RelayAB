/**
 * tests/unit/assistant-turn-resume-route.test.ts
 *
 * End-to-end proof for the "switching away stops the assistant" fix.
 *
 * The original POST connection is cancelled mid-turn — exactly what happens
 * when the page unmounts or the browser drops a frozen tab. The turn must keep
 * running, a GET to the reattach endpoint must replay the snapshot produced so
 * far, and subsequent chunks plus the final answer must still land in the
 * transcript.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { POST } from "@/app/api/assistant/chat/route";
import { GET as resume } from "@/app/api/assistant/threads/[id]/stream/route";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import type { User } from "@/lib/db/types";
import {
  saveAssistantSettings,
  listAssistantMessages,
} from "@/lib/db/assistant";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";
import {
  __resetActiveTurnsForTest,
  activeTurnState,
} from "@/lib/assistant/active-turns";

function frame(event: unknown): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

async function waitFor<T>(check: () => T | null | undefined, timeoutMs = 3000): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error("timed out waiting for state");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("a turn survives its POST connection being cancelled", () => {
  let store: InMemoryCookieStore;
  let user: User;
  let upstream: {
    push: (event: unknown) => void;
    close: () => void;
  } | null;

  beforeEach(async () => {
    __resetDbForTest();
    __resetActiveTurnsForTest();
    upstream = null;
    store = new InMemoryCookieStore();
    currentStore = store;
    user = (await createUser({
      username: "resume-owner",
      password: "correct horse battery",
      displayName: "resume-owner",
    }))!;
    const session = await getSessionFromStore(store);
    session.userId = user.id;
    session.username = user.username;
    session.role = user.role;
    await session.save();
    await saveAssistantSettings(user.id, {
      baseUrl: "https://upstream.example/v1",
      apiKey: "sk-test-upstream-key",
      model: "m",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const encoder = new TextEncoder();
        let controller!: ReadableStreamDefaultController<Uint8Array>;
        const stream = new ReadableStream<Uint8Array>({
          start(c) {
            controller = c;
          },
        });
        upstream = {
          push: (event) => controller.enqueue(encoder.encode(frame(event))),
          close: () => controller.close(),
        };
        return new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }),
    );
  });

  afterEach(() => {
    __resetActiveTurnsForTest();
    vi.unstubAllGlobals();
    currentStore = null;
  });

  it("keeps producing, serves a snapshot on resume, and finishes the stored answer", async () => {
    const res = await POST(
      new Request("https://api.example/api/assistant/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "say hello" }),
      }),
    );
    expect(res.status).toBe(200);
    const threadId = res.headers.get("x-assistant-thread");
    expect(threadId).toBeTruthy();

    // The route creates the upstream call once the detached turn runs.
    await waitFor(() => upstream);
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();

    upstream!.push({ choices: [{ delta: { content: "Hel" } }] });
    const first = decoder.decode((await reader.read()).value);
    expect(first).toContain("Hel");
    expect(activeTurnState(threadId!, user.id)?.snapshot.content).toBe("Hel");

    // Client goes away: switch page, tab frozen, fetch aborted. Only the
    // reader is cancelled; the turn must not be aborted with it.
    await reader.cancel();
    await new Promise((resolve) => setTimeout(resolve, 20));

    // The turn is still in flight and has kept its accumulated state.
    expect(activeTurnState(threadId!, user.id)?.finished).toBe(false);

    // Reattach: first frame must be the snapshot already produced.
    const resumed = await resume(
      new Request(`https://api.example/api/assistant/threads/${threadId}/stream`),
      { params: Promise.resolve({ id: threadId! }) },
    );
    expect(resumed.status).toBe(200);
    expect(resumed.headers.get("content-type")).toContain("text/event-stream");
    const resumeReader = resumed.body!.getReader();
    const snapFrame = decoder.decode((await resumeReader.read()).value);
    expect(snapFrame).toContain('"type":"snapshot"');
    expect(snapFrame).toContain("Hel");

    // Finish the upstream answer after the original reader is gone.
    upstream!.push({ choices: [{ delta: { content: "lo" } }] });
    upstream!.push({
      choices: [{ delta: {}, finish_reason: "stop" }],
    });
    upstream!.close();

    let rest = "";
    for (;;) {
      const { done, value } = await resumeReader.read();
      if (done) break;
      rest += decoder.decode(value);
    }
    expect(rest).toContain("lo");
    expect(rest).toContain('"type":"done"');
    expect(rest).toContain("data: [DONE]");

    await waitFor(() => (activeTurnState(threadId!)?.finished ? true : null));
    const messages = await listAssistantMessages(threadId!);
    const assistant = messages.find((m) => m.role === "assistant" && !m.toolCalls.length);
    expect(assistant?.content).toBe("Hello");
  });

  it("answers 204 for a thread with no running turn, 404 for one that is not yours", async () => {
    const { createAssistantThread } = await import("@/lib/db/assistant");
    const thread = await createAssistantThread(user.id, "idle");
    const idle = await resume(
      new Request(`https://api.example/api/assistant/threads/${thread.id}/stream`),
      { params: Promise.resolve({ id: thread.id }) },
    );
    expect(idle.status).toBe(204);

    const missing = await resume(
      new Request("https://api.example/api/assistant/threads/none/stream"),
      { params: Promise.resolve({ id: "none" }) },
    );
    expect(missing.status).toBe(404);
  });
});
