/**
 * tests/unit/assistant-turn-continuity.test.ts
 *
 * Unit coverage for the turn registry, the reattachable stream, and the
 * tool-call parsing defects fixed alongside it:
 *
 *  - a turn outlives its subscriber and exposes a snapshot to a new one;
 *  - stop is an explicit cancel, not a disconnect;
 *  - streamed chunks carrying both text and a tool call keep the call;
 *  - a repeated tool name is not concatenated into `foo_foo`;
 *  - text held back for a possible closing `<think>` tag is flushed at EOF;
 *  - a tool call with no id still gets a stable id;
 *  - every admin-only tool is gated in `executeTool`, even when the model
 *    emits a name it was never shown.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  __resetActiveTurnsForTest,
  activeTurnState,
  beginActiveTurn,
  cancelActiveTurn,
  emitActiveTurn,
  findActiveThreadForUser,
  finishActiveTurn,
  subscribeActiveTurn,
  type TurnStreamEvent,
} from "@/lib/assistant/active-turns";
import { turnSseResponse } from "@/lib/assistant/turn-stream";
import { callAssistantModel } from "@/lib/assistant/client";
import { executeTool } from "@/lib/assistant/tools";

function frame(event: unknown): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

async function readSse(res: Response): Promise<string> {
  return res.text();
}

describe("active turn registry", () => {
  beforeEach(() => __resetActiveTurnsForTest());
  afterEach(() => __resetActiveTurnsForTest());

  it("keeps accumulating after the first subscriber disconnects", () => {
    const handle = beginActiveTurn({ userId: "u1", threadId: "t1" });
    expect(handle).not.toBeNull();
    const first: TurnStreamEvent[] = [];
    const unsubscribe = subscribeActiveTurn("t1", (event) => {
      if (event) first.push(event);
    });
    expect(unsubscribe).not.toBeNull();

    emitActiveTurn("t1", { type: "delta", text: "Hel" });
    unsubscribe!();
    // Disconnect, then the turn keeps producing.
    emitActiveTurn("t1", { type: "delta", text: "lo" });
    emitActiveTurn("t1", { type: "artifact", artifacts: [{ id: "a1", kind: "image", contentType: "image/png", url: "/x", bytes: 3 }] });

    expect(first).toHaveLength(1);
    const state = activeTurnState("t1", "u1");
    expect(state?.finished).toBe(false);
    expect(state?.snapshot.content).toBe("Hello");
    expect(state?.snapshot.artifacts).toHaveLength(1);
  });

  it("refuses a second live turn for the same account or thread", () => {
    expect(beginActiveTurn({ userId: "u1", threadId: "t1" })).not.toBeNull();
    expect(beginActiveTurn({ userId: "u1", threadId: "t2" })).toBeNull();
    expect(beginActiveTurn({ userId: "u2", threadId: "t1" })).toBeNull();
    expect(findActiveThreadForUser("u1")).toBe("t1");
    expect(findActiveThreadForUser("u2")).toBeNull();
  });

  it("cancel aborts the turn's own signal and marks the snapshot", () => {
    const handle = beginActiveTurn({ userId: "u1", threadId: "t1" });
    let aborted = false;
    handle!.signal.addEventListener("abort", () => {
      aborted = true;
    });
    expect(cancelActiveTurn("someone-else", "t1")).toBe(false);
    expect(aborted).toBe(false);
    expect(cancelActiveTurn("u1", "t1")).toBe(true);
    expect(aborted).toBe(true);
    expect(activeTurnState("t1")?.snapshot.cancelled).toBe(true);
  });

  it("finish notifies listeners with null and marks the snapshot done", () => {
    beginActiveTurn({ userId: "u1", threadId: "t1" });
    const seen: Array<TurnStreamEvent | null> = [];
    subscribeActiveTurn("t1", (event) => seen.push(event));
    emitActiveTurn("t1", { type: "done", data: { pendingActions: ["p1"] } });
    finishActiveTurn("t1");
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBeNull();
    expect(activeTurnState("t1")?.finished).toBe(true);
    expect(activeTurnState("t1")?.snapshot.done).toBe(true);
    expect(activeTurnState("t1")?.snapshot.pendingActions).toEqual(["p1"]);
    expect(findActiveThreadForUser("u1")).toBeNull();
    // A new turn can start once the previous one is finished.
    expect(beginActiveTurn({ userId: "u1", threadId: "t2" })).not.toBeNull();
  });

  it("a late resume gets the snapshot and then live events", async () => {
    const handle = beginActiveTurn({ userId: "u1", threadId: "t1" });
    emitActiveTurn("t1", { type: "delta", text: "partial " });
    const res = turnSseResponse("t1", { snapshotFirst: true });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    const first = await reader.read();
    const firstText = decoder.decode(first.value);
    expect(firstText).toContain('"type":"snapshot"');
    expect(firstText).toContain("partial ");

    emitActiveTurn("t1", { type: "delta", text: "rest" });
    finishActiveTurn("t1");
    let rest = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      rest += decoder.decode(value);
    }
    expect(rest).toContain("rest");
    expect(rest).toContain("data: [DONE]");
    void handle;
  });

  it("a reconnect after finish still sees the error the turn reported", async () => {
    beginActiveTurn({ userId: "u1", threadId: "t1" });
    emitActiveTurn("t1", { type: "error", text: "upstream exploded" });
    finishActiveTurn("t1");
    const text = await readSse(turnSseResponse("t1", { snapshotFirst: true }));
    expect(text).toContain("upstream exploded");
    expect(text).toContain('"type":"done"');
    expect(text).toContain("data: [DONE]");
  });
});

/** An SSE response body from raw text. */
function sseResponse(body: string): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(body));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
}

describe("streamed tool calls", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps a tool call that shares a chunk with content, dedupes a repeated name, and flushes held text", async () => {
    const chunks = [
      frame({ choices: [{ delta: { content: "thinking " } }] }),
      // Some gateways coalesce final text and the tool call into one chunk.
      frame({
        choices: [
          {
            delta: {
              content: "done<",
              tool_calls: [
                { index: 0, id: "c1", function: { name: "get_weather", arguments: '{"city":' } },
              ],
            },
          },
        ],
      }),
      // The same gateway repeats the whole tool name on the next delta.
      frame({
        choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "get_weather", arguments: '"Paris"}' } }] } }],
      }),
      "data: [DONE]\n\n",
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(sseResponse(chunks.join(""))),
    );
    const deltas: string[] = [];
    const turn = await callAssistantModel({
      baseUrl: "https://upstream.example/v1",
      apiKey: "sk-test",
      model: "m",
      messages: [{ role: "user", content: "hi" }],
      onText: (d) => deltas.push(d),
    });
    expect(turn.content).toBe("thinking done<");
    expect(turn.toolCalls).toHaveLength(1);
    expect(turn.toolCalls[0].id).toBe("c1");
    expect(turn.toolCalls[0].function.name).toBe("get_weather");
    expect(turn.toolCalls[0].function.arguments).toBe('{"city":"Paris"}');
  });

  it("synthesises an id when a gateway omits it", async () => {
    const body =
      frame({
        choices: [
          {
            delta: {
              tool_calls: [{ index: 0, function: { name: "list_gateway_models", arguments: "{}" } }],
            },
          },
        ],
      }) + "data: [DONE]\n\n";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(sseResponse(body)));
    const turn = await callAssistantModel({
      baseUrl: "https://upstream.example/v1",
      apiKey: "sk-test",
      model: "m",
      messages: [{ role: "user", content: "hi" }],
    });
    expect(turn.toolCalls).toHaveLength(1);
    expect(turn.toolCalls[0].id).toMatch(/^call_/);
  });
});

describe("admin tools refuse a regular account even if the model calls them", () => {
  const ctx = {
    user: { id: "u1", username: "u", role: "user", displayName: "u" },
    locale: "zh" as const,
  };

  for (const [name, args] of [
    ["audit_provider_config", "{}"],
    ["propose_model_configs_update", '{"providerId":"p","models":{}}'],
    ["propose_model_config_update", '{"providerId":"p","clientModel":"m"}'],
    ["withdraw_proposal", '{"actionId":"a"}'],
    ["list_my_proposals", "{}"],
  ] as const) {
    it(`${name} is refused`, async () => {
      const result = await executeTool(name, args, ctx as never);
      expect(result.ok).toBe(false);
    });
  }
});
