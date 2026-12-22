/**
 * Realtime voice conversations: their own history API, independent from the
 * text assistant's threads, plus the browser PCM conversion that feeds them.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";
import { GET as GET_LIST, POST as POST_THREAD } from "@/app/api/assistant/realtime/threads/route";
import {
  GET as GET_THREAD,
  PATCH as PATCH_THREAD,
  DELETE as DELETE_THREAD,
} from "@/app/api/assistant/realtime/threads/[id]/route";
import {
  base64ToBytes,
  REALTIME_PCM_SAMPLE_RATE,
} from "@/lib/realtime/client-protocol";
import { float32ToPcm16Base64 } from "@/lib/realtime/browser-audio";

async function login(prefix = "rt"): Promise<string> {
  const user = await createUser({
    username: prefix + "-" + Math.random().toString(36).slice(2, 8),
    password: "correct horse battery",
    displayName: "voice tester",
    quotaType: "credits",
    quotaLimit: 1_000_000,
  });
  currentStore = new InMemoryCookieStore();
  const session = await getSessionFromStore(currentStore);
  session.userId = user!.id;
  session.username = user!.username;
  session.role = user!.role;
  await session.save();
  return user!.id;
}

function postThread(body: unknown): Promise<Response> {
  return POST_THREAD(
    new Request("http://localhost/api/assistant/realtime/threads", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function routeContext(id: string) {
  return { params: Promise.resolve({ id }) } as never;
}

const sampleTurns = [
  { role: "user", text: "今天天气怎么样", transcript: "今天天气怎么样" },
  { role: "assistant", text: "今天晴，适合出门。", transcript: "今天晴，适合出门。" },
];

describe("assistant Realtime threads API", () => {
  beforeEach(() => {
    __resetDbForTest();
    currentStore = null;
  });

  it("creates, lists, updates, renames and deletes a Realtime conversation", async () => {
    await login();
    const created = await postThread({ title: "天气", turns: sampleTurns });
    expect(created.status).toBe(200);
    const createdJson = (await created.json()) as {
      ok: boolean;
      data: { thread: { id: string; title: string; turns: unknown[]; userId: string } };
    };
    expect(createdJson.ok).toBe(true);
    const id = createdJson.data.thread.id;
    expect(createdJson.data.thread.title).toBe("天气");
    expect(createdJson.data.thread.turns).toHaveLength(2);

    const list = await GET_LIST();
    const listJson = (await list.json()) as {
      data: { threads: Array<{ id: string; title: string; turnCount: number }> };
    };
    expect(listJson.data.threads).toEqual([
      expect.objectContaining({ id, title: "天气", turnCount: 2 }),
    ]);

    const one = await GET_THREAD(new Request("http://localhost/x"), routeContext(id));
    expect(one.status).toBe(200);
    expect((await one.json()).data.thread.turns).toEqual(sampleTurns);

    // Updating by id appends turns and preserves the existing title.
    const nextTurns = [
      ...sampleTurns,
      { role: "user", text: "谢谢" },
      { role: "assistant", text: "不客气" },
    ];
    const updated = await postThread({ id, turns: nextTurns });
    const updatedJson = (await updated.json()) as {
      data: { thread: { id: string; title: string; turns: unknown[] } };
    };
    expect(updatedJson.data.thread.id).toBe(id);
    expect(updatedJson.data.thread.title).toBe("天气");
    expect(updatedJson.data.thread.turns).toHaveLength(4);

    const renamed = await PATCH_THREAD(
      new Request("http://localhost/x", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "今日天气" }),
      }),
      routeContext(id),
    );
    expect(renamed.status).toBe(200);
    expect((await renamed.json()).data.thread.title).toBe("今日天气");

    const removed = await DELETE_THREAD(
      new Request("http://localhost/x", { method: "DELETE" }),
      routeContext(id),
    );
    expect(removed.status).toBe(200);
    const gone = await GET_THREAD(new Request("http://localhost/x"), routeContext(id));
    expect(gone.status).toBe(404);
  });

  it("defaults the title when none is given", async () => {
    await login();
    const res = await postThread({ turns: [{ role: "user", text: "你好" }] });
    const json = (await res.json()) as { data: { thread: { title: string } } };
    expect(json.data.thread.title).toBe("实时语音");
  });

  it("isolates one account's Realtime history from another's", async () => {
    await login("owner");
    const created = await postThread({ title: "私有", turns: sampleTurns });
    const id = ((await created.json()) as { data: { thread: { id: string } } }).data.thread.id;

    await login("other");
    const list = await GET_LIST();
    expect(((await list.json()) as { data: { threads: unknown[] } }).data.threads).toEqual([]);
    const read = await GET_THREAD(new Request("http://localhost/x"), routeContext(id));
    expect(read.status).toBe(404);
    const rename = await PATCH_THREAD(
      new Request("http://localhost/x", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "改名" }),
      }),
      routeContext(id),
    );
    expect(rename.status).toBe(404);
    const remove = await DELETE_THREAD(
      new Request("http://localhost/x", { method: "DELETE" }),
      routeContext(id),
    );
    expect(remove.status).toBe(404);
  });

  it("requires a session", async () => {
    currentStore = new InMemoryCookieStore();
    const list = await GET_LIST();
    expect(list.status).toBe(401);
    const created = await postThread({ turns: sampleTurns });
    expect(created.status).toBe(401);
  });

  it("rejects a malformed body", async () => {
    await login();
    const res = await postThread({ turns: [{ role: "system", text: "no" }] });
    expect(res.status).toBe(400);
  });
});

describe("float32ToPcm16Base64", () => {
  it("keeps 24 kHz input at one sample per value", () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
    const decoded = float32ToPcm16Base64(samples, REALTIME_PCM_SAMPLE_RATE);
    expect(decoded.bytes).toBe(samples.length * 2);
    expect(decoded.durationMs).toBe(Math.round((samples.length / 24_000) * 1000));
    const bytes = base64ToBytes(decoded.base64);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getInt16(0, true)).toBe(0);
    expect(view.getInt16(2, true)).toBe(16384);
    expect(view.getInt16(4, true)).toBe(-16384);
    expect(view.getInt16(6, true)).toBe(32767);
    expect(view.getInt16(8, true)).toBe(-32768);
  });

  it("resamples 48 kHz microphone audio down to 24 kHz PCM16", () => {
    const samples = new Float32Array(48_000);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.sin((i / 48_000) * Math.PI * 2 * 440);
    const decoded = float32ToPcm16Base64(samples, 48_000);
    expect(decoded.bytes).toBe(24_000 * 2);
    expect(decoded.durationMs).toBe(1000);
    expect(base64ToBytes(decoded.base64)).toHaveLength(48_000);
  });

  it("leaves an empty capture empty", () => {
    const decoded = float32ToPcm16Base64(new Float32Array(0), 48_000);
    expect(decoded.base64).toBe("");
    expect(decoded.bytes).toBe(0);
  });
});
