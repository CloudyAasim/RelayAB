/**
 * tests/unit/realtime-defaults-and-testing.test.ts
 *
 * Realtime is opt-in: off by default, enabled by an administrator, with an
 * admin default model, a user-selectable model restricted to callable models,
 * and a full Realtime tab on the test page.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import http from "node:http";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser, getUserById, updateUser } from "@/lib/db/users";
import { createApiKey } from "@/lib/db/keys";
import { createProvider } from "@/lib/db/providers";
import { getSettings, updateSettings } from "@/lib/db/settings";
import { realtimeModelChoiceProblem } from "@/lib/realtime/preferences";
import {
  buildTurnClientEvents,
  runAccountRealtimeTurn,
} from "@/lib/realtime/test-turn";
import {
  base64ToBytes,
  buildSessionUpdate,
  bytesToBase64,
  chunkBase64Pcm,
  concatBase64Chunks,
  summarizeRealtimeEvents,
  type RealtimeEvent,
} from "@/lib/realtime/client-protocol";
import { FrameParser, OPCODE, encodeClientFrame } from "@/lib/ws/frames";
import { translate } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

async function seedProvider(model = "mock-model") {
  return createProvider({
    name: "RT-" + Math.random().toString(36).slice(2, 6),
    kind: "openai",
    baseUrl: "https://api.example.test/v1",
    apiKey: "sk-upstream",
    modelMapping: { [model]: model },
    protocolMode: "preset",
    upstreamDialects: ["responses"],
  });
}

describe("realtime settings", () => {
  beforeEach(() => __resetDbForTest());

  it("is off when nothing has been configured", async () => {
    const settings = await getSettings();
    expect(settings.realtimeEnabled).not.toBe(true);
    expect(settings.realtimeDefaultModel).toBeUndefined();
  });

  it("stores the enable switch and default models, and clears empty defaults", async () => {
    await updateSettings({
      realtimeEnabled: true,
      realtimeDefaultModel: "mock-model",
      realtimeDefaultSttModel: "asr-1.0",
      realtimeDefaultTtsModel: "tts-1",
    });
    let settings = await getSettings();
    expect(settings.realtimeEnabled).toBe(true);
    expect(settings.realtimeDefaultModel).toBe("mock-model");
    expect(settings.realtimeDefaultSttModel).toBe("asr-1.0");
    expect(settings.realtimeDefaultTtsModel).toBe("tts-1");

    await updateSettings({
      realtimeEnabled: false,
      realtimeDefaultModel: "",
      realtimeDefaultSttModel: "",
      realtimeDefaultTtsModel: "",
    });
    settings = await getSettings();
    expect(settings.realtimeEnabled).toBe(false);
    expect(settings.realtimeDefaultModel).toBeUndefined();
    expect(settings.realtimeDefaultSttModel).toBeUndefined();
    expect(settings.realtimeDefaultTtsModel).toBeUndefined();
  });

  it("migrates the user realtime_model column and maps it back", () => {
    const sql = read("src", "lib", "db", "sqlite.ts");
    expect(sql).toMatch(/\{ table: "users", column: "realtime_model", type: "TEXT" \}/);
    expect(sql).toMatch(/realtime_model TEXT/);
    expect(sql).toMatch(/realtimeModel:/);
    const repo = read("src", "lib", "db", "users.ts");
    expect(repo).toMatch(/realtime_model = \?/);
  });
});

describe("user realtime model preference", () => {
  beforeEach(() => __resetDbForTest());

  it("persists, preserves across unrelated updates and clears to null", async () => {
    const created = await createUser({
      username: "rt-pref-" + Math.random().toString(36).slice(2, 8),
      password: "x",
      quotaType: "credits",
      quotaLimit: 1000,
      allowedModels: null,
    });
    await updateUser(created!.id, { realtimeModel: "mock-model" });
    expect((await getUserById(created!.id))?.realtimeModel).toBe("mock-model");

    await updateUser(created!.id, { displayName: "Renamed" });
    expect((await getUserById(created!.id))?.realtimeModel).toBe("mock-model");

    await updateUser(created!.id, { realtimeModel: null });
    expect((await getUserById(created!.id))?.realtimeModel).toBeNull();
  });

  it("only allows models the account may call and that a provider serves", async () => {
    await seedProvider("allowed-model");
    const allowedUser = { allowedModels: ["allowed-model"] };
    expect(realtimeModelChoiceProblem("allowed-model", allowedUser)).toBeNull();
    expect(realtimeModelChoiceProblem("other-model", allowedUser)).toMatchObject({
      status: 403,
      code: "model_not_allowed",
    });
    expect(realtimeModelChoiceProblem("missing-model", { allowedModels: null })).toMatchObject({
      status: 400,
      code: "model_not_mapped",
    });
    expect(realtimeModelChoiceProblem("", allowedUser)).toBeNull();
  });

  it("the profile route and settings form use the validated preference", () => {
    const route = read("src", "app", "api", "user", "profile", "route.ts");
    expect(route).toContain("realtimeModel");
    expect(route).toContain("realtimeModelChoiceProblem");
    const page = read("src", "app", "(user)", "dashboard", "settings", "page.tsx");
    expect(page).toContain("RealtimeModelForm");
    expect(page).toContain("allowed.includes");
    const form = read(
      "src",
      "app",
      "(user)",
      "dashboard",
      "settings",
      "RealtimeModelForm.tsx",
    );
    expect(form).toContain("/api/user/profile");
    expect(form).toContain("realtimeModel");
    expect(form).toContain("options.map");
  });
});

describe("admin settings surface", () => {
  it("has a Realtime card with the enable switch and default model fields", () => {
    const page = read("src", "app", "(admin)", "admin", "settings", "page.tsx");
    expect(page).toContain("RealtimeSettingsForm");
    expect(page).toContain("discoverAudioModels");
    const form = read(
      "src",
      "app",
      "(admin)",
      "admin",
      "settings",
      "RealtimeSettingsForm.tsx",
    );
    for (const field of [
      "realtimeEnabled",
      "realtimeDefaultModel",
      "realtimeDefaultSttModel",
      "realtimeDefaultTtsModel",
    ]) {
      expect(form).toContain(field);
    }
    const route = read("src", "app", "api", "admin", "settings", "route.ts");
    for (const field of [
      "realtimeEnabled",
      "realtimeDefaultModel",
      "realtimeDefaultSttModel",
      "realtimeDefaultTtsModel",
    ]) {
      expect(route).toContain(field);
    }
    expect(route).toContain("audioModels");
  });
});

describe("test page Realtime tab", () => {
  it("is a fourth tab that renders the Realtime tester with allowed models", () => {
    const workspace = read(
      "src",
      "app",
      "(user)",
      "dashboard",
      "models",
      "ModelsWorkspace.tsx",
    );
    expect(workspace).toContain('import { RealtimeTester }');
    expect(workspace).toContain('{ id: "realtime", label: tabLabels.realtime, visible: true }');
    expect(workspace).toContain('<RealtimeTester');
    expect(workspace).toContain("models={realtimeModels}");
    expect(workspace).toContain("realtimeEnabled={realtimeEnabled}");

    const page = read("src", "app", "(user)", "dashboard", "models", "page.tsx");
    expect(page).toContain('realtime: t("dashboard.models.tabs.realtime")');
    expect(page).toContain("realtimeModels={realtimeModels}");
    expect(page).toContain("settings.realtimeEnabled === true");
    expect(page).toContain("fullUser?.realtimeModel");
  });

  it("only offers callable models, supports account/key/other and live voice, and does not save a default", () => {
    const tester = read(
      "src",
      "app",
      "(user)",
      "dashboard",
      "models",
      "RealtimeTester.tsx",
    );
    expect(tester).toContain("<CredentialChoice");
    expect(tester).toContain("OtherRealtimeProbe");
    expect(tester).toContain("/api/assistant/test-realtime");
    expect(tester).toContain("realtimeGatewayUrl");
    expect(tester).not.toContain("/api/user/profile");
    expect(tester).not.toContain("saveDefault");
    expect(tester).toContain("server_vad");
    expect(tester).toContain("decodeAudioFileToPcm16");
    expect(tester).toContain("useMicrophoneCapture");
    expect(tester).toContain("useRealtimePlayback");
    expect(tester).toContain("historyForTurn");
    expect(tester).toContain("<InfoHint");
    expect(tester).toContain("<CallInspector");
    expect(tester).toContain("models.map");
    expect(tester).not.toContain("ModelCombobox");
    // Strict select: no free-text custom model entry.
    expect(tester).not.toContain("customLabel");

    const other = read(
      "src",
      "app",
      "(user)",
      "dashboard",
      "models",
      "OtherRealtimeProbe.tsx",
    );
    expect(other).toContain("/api/models/probe-realtime");
    expect(other).toContain("CallInspector");
  });

  it("the server test routes use the bridge and upstream connector", () => {
    const account = read(
      "src",
      "app",
      "api",
      "assistant",
      "test-realtime",
      "route.ts",
    );
    expect(account).toContain('resolveToolCredential({ userId: me.id, mode: "account" })');
    expect(account).toContain("runAccountRealtimeTurn");
    const probe = read(
      "src",
      "app",
      "api",
      "models",
      "probe-realtime",
      "route.ts",
    );
    expect(probe).toContain("normalizeRealtimeUrl");
    expect(probe).toContain("runUpstreamRealtimeTurn");
  });

  it("only the assistant's configured Realtime service bypasses the gateway fallback switch", () => {
    const assistant = read("src", "app", "api", "assistant", "realtime", "route.ts");
    expect(assistant).toContain("allowWhenGatewayDisabled: true");
    expect(assistant).toContain("history");
    expect(assistant).toContain("systemPrompt");
    const tester = read("src", "app", "api", "assistant", "test-realtime", "route.ts");
    expect(tester).not.toContain("allowWhenGatewayDisabled");
    const bridge = read("src", "lib", "realtime", "bridge.ts");
    expect(bridge).toContain("allowWhenGatewayDisabled");
  });
});

describe("client protocol helpers", () => {
  it("builds a text turn, an audio turn and a VAD turn", () => {
    const text = buildTurnClientEvents({ model: "m", prompt: "hi", instructions: "be brief" });
    expect(text.ok).toBe(true);
    if (!text.ok) throw new Error("unreachable");
    expect(text.events.map((e) => e.type)).toEqual([
      "session.update",
      "conversation.item.create",
      "response.create",
    ]);
    expect(text.events[0]).toMatchObject({
      type: "session.update",
      session: { instructions: "be brief", modalities: ["text"] },
    });

    const withHistory = buildTurnClientEvents({
      model: "m",
      prompt: "and now?",
      history: [
        { role: "user", text: "hi" },
        { role: "assistant", text: "hello" },
      ],
    });
    expect(withHistory.ok).toBe(true);
    if (!withHistory.ok) throw new Error("unreachable");
    expect(withHistory.events.map((e) => e.type)).toEqual([
      "session.update",
      "conversation.item.create",
      "conversation.item.create",
      "conversation.item.create",
      "response.create",
    ]);
    expect(withHistory.events[1]).toMatchObject({
      type: "conversation.item.create",
      item: { role: "user", content: [{ type: "input_text", text: "hi" }] },
    });
    expect(withHistory.events[2]).toMatchObject({
      type: "conversation.item.create",
      item: { role: "assistant", content: [{ type: "text", text: "hello" }] },
    });

    const audio = buildTurnClientEvents({
      model: "m",
      inputAudio: bytesToBase64(new Uint8Array(6000)),
      modalities: ["audio", "text"],
    });
    expect(audio.ok).toBe(true);
    if (!audio.ok) throw new Error("unreachable");
    expect(audio.events[0]).toMatchObject({
      session: { modalities: ["audio", "text"], input_audio_format: "pcm16" },
    });
    expect(audio.events.filter((e) => e.type === "input_audio_buffer.append").length).toBeGreaterThan(0);
    expect(audio.events.some((e) => e.type === "input_audio_buffer.commit")).toBe(true);
    expect(audio.events[audio.events.length - 1]?.type).toBe("response.create");

    const vad = buildTurnClientEvents({
      model: "m",
      inputAudio: bytesToBase64(new Uint8Array(2000)),
      modalities: ["audio", "text"],
      turnDetection: { type: "server_vad", createResponse: true },
    });
    expect(vad.ok).toBe(true);
    if (!vad.ok) throw new Error("unreachable");
    expect(vad.events.some((e) => e.type === "input_audio_buffer.commit")).toBe(false);
    expect(vad.events.some((e) => e.type === "response.create")).toBe(false);
    // The silent tail lets VAD close an uploaded clip.
    expect(vad.events.filter((e) => e.type === "input_audio_buffer.append").length).toBeGreaterThan(1);

    expect(buildTurnClientEvents({ model: "m" })).toMatchObject({ ok: false });
  });

  it("summarises deltas, audio, transcription and usage", () => {
    const events: RealtimeEvent[] = [
      { type: "session.created", session: { model: "mock-model" } },
      { type: "response.created", response_id: "r1" },
      { type: "response.output_text.delta", delta: "Hel" },
      { type: "response.output_text.delta", delta: "lo" },
      { type: "response.audio_transcript.delta", delta: "A" },
      { type: "response.audio_transcript.delta", delta: "B" },
      { type: "response.audio.delta", delta: bytesToBase64(new Uint8Array([1, 0, 2, 0])) },
      { type: "response.audio.delta", delta: bytesToBase64(new Uint8Array([3, 0])) },
      { type: "conversation.item.input_audio_transcription.completed", transcript: "hi" },
      {
        type: "response.done",
        response: {
          id: "r1",
          status: "completed",
          usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
        },
      },
    ];
    const summary = summarizeRealtimeEvents(events);
    expect(summary.outputText).toBe("Hello");
    expect(summary.transcript).toBe("AB");
    expect(summary.inputTranscript).toBe("hi");
    expect(summary.audioBytes).toBe(6);
    expect(summary.usage).toEqual({ input: 10, output: 5, total: 15 });
    expect(summary.status).toBe("completed");
    expect(summary.hasResponseDone).toBe(true);
    expect(summary.sessionModel).toBe("mock-model");
    expect(summary.error).toBeNull();
  });

  it("round-trips base64 chunks and encodes masked client frames", () => {
    const bytes = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const chunks = chunkBase64Pcm(bytesToBase64(bytes), 4);
    expect(chunks.length).toBe(3);
    expect(concatBase64Chunks(chunks)).toBe(bytesToBase64(bytes));
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes));

    const frame = encodeClientFrame(
      OPCODE.TEXT,
      Buffer.from(JSON.stringify(buildSessionUpdate({ modalities: ["text"] }))),
    );
    expect(frame[0] & 0x80).toBe(0x80);
    expect(frame[1] & 0x80).toBe(0x80);
    const parsed = new FrameParser({ requireMask: true }).push(frame);
    expect(parsed).toHaveLength(1);
    expect(JSON.parse(parsed[0]!.payload.toString("utf8"))).toMatchObject({
      type: "session.update",
    });
  });
});

describe("account realtime test turn", () => {
  beforeEach(() => __resetDbForTest());

  it("runs a text turn in-process and returns the streamed events", async () => {
    const sse = [
      "data: {\"type\":\"response.output_text.delta\",\"delta\":\"Hello\"}",
      "",
      "data: {\"type\":\"response.completed\",\"response\":{\"id\":\"r1\",\"usage\":{\"input_tokens\":3,\"output_tokens\":2,\"total_tokens\":5}}}",
      "",
      "",
    ].join("\n");
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(sse);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      const created = await createUser({
        username: "rt-turn-" + Math.random().toString(36).slice(2, 8),
        password: "x",
        quotaType: "credits",
        quotaLimit: 1000,
        allowedModels: null,
      });
      const key = await createApiKey({ userId: created!.id, label: "l" });
      const user = (await getUserById(created!.id))!;
      await createProvider({
        name: "Local-" + Math.random().toString(36).slice(2, 6),
        kind: "openai",
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        apiKey: "sk-upstream",
        modelMapping: { "mock-model": "mock-model" },
        protocolMode: "preset",
        upstreamDialects: ["responses"],
      });
      await updateSettings({ realtimeEnabled: true });

      const result = await runAccountRealtimeTurn({
        credential: { apiKey: key.key, user },
        input: { model: "mock-model", prompt: "hi" },
        timeoutMs: 5000,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("unreachable");
      expect(result.data.summary.outputText).toBe("Hello");
      expect(result.data.summary.usage).toEqual({ input: 3, output: 2, total: 5 });
      expect(result.data.events.some((e) => e.type === "session.created")).toBe(true);
      expect(result.data.events.some((e) => e.type === "response.done")).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("refuses when an administrator has not enabled Realtime", async () => {
    const created = await createUser({
      username: "rt-off-" + Math.random().toString(36).slice(2, 8),
      password: "x",
      quotaType: "credits",
      quotaLimit: 1000,
      allowedModels: null,
    });
    const key = await createApiKey({ userId: created!.id, label: "l" });
    const user = (await getUserById(created!.id))!;
    const result = await runAccountRealtimeTurn({
      credential: { apiKey: key.key, user },
      input: { model: "mock-model", prompt: "hi" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.status).toBe(403);
    expect(result.error.code).toBe("realtime_disabled");
  });
});

describe("documentation and copy", () => {
  it("states that Realtime is off by default and how models are chosen", () => {
    expect(translate("zh-CN", "docs.realtime.enable")).toMatch(/默认关闭/);
    expect(translate("en", "docs.realtime.enable")).toMatch(/off by default/i);
    expect(translate("zh-CN", "docs.realtime.defaultModel")).toMatch(/只能从自己能调用的模型/);
    expect(translate("en", "docs.realtime.defaultModel")).toMatch(/only from models their account may call/i);
    expect(translate("zh-CN", "admin.docs.settings.realtime")).toMatch(/默认关闭/);
    expect(translate("en", "admin.docs.settings.realtime")).toMatch(/disabled by default/i);
    const docs = read("src", "app", "(user)", "dashboard", "docs", "DocsContent.tsx");
    expect(docs).toContain("docs.realtime.enable");
    expect(docs).toContain("docs.realtime.defaultModel");
    expect(docs).toContain("docs.realtime.testHint");
    const adminDocs = read("src", "app", "(admin)", "admin", "docs", "AdminDocsContent.tsx");
    expect(adminDocs).toContain("admin.docs.settings.realtime");
  });
});
