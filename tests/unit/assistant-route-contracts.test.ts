/**
 * Regression coverage for the assistant route family's shared wrapper.
 *
 * These routes keep streaming, multipart upload, binary downloads and the
 * assistant business errors, while auth must run before any request body is
 * touched and resource reads stay owner-scoped.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";
import { createAssistantThread } from "@/lib/db/assistant";
import { saveAssistantArtifact } from "@/lib/db/assistant-artifacts";

const ROOT = process.cwd();
const readRoute = (...parts: string[]): string =>
  readFileSync(join(ROOT, "src", "app", "api", "assistant", ...parts), "utf-8");

async function signIn(user: { id: string; username: string }): Promise<void> {
  const store = new InMemoryCookieStore();
  const session = await getSessionFromStore(store);
  session.userId = user.id;
  session.username = user.username;
  session.role = "user";
  await session.save();
  currentStore = store;
}

beforeEach(() => {
  __resetDbForTest();
  currentStore = null;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("assistant route-family migration", () => {
  const routes = [
    ["actions", "route.ts"],
    ["actions", "[id]", "route.ts"],
    ["artifacts", "[id]", "route.ts"],
    ["attachments", "route.ts"],
    ["attachments", "[id]", "route.ts"],
    ["chat", "route.ts"],
    ["credentials", "route.ts"],
    ["refresh-models", "route.ts"],
    ["search-settings", "route.ts"],
    ["secure-keys", "[id]", "route.ts"],
    ["settings", "route.ts"],
    ["test-media", "route.ts"],
    ["test-model", "route.ts"],
    ["threads", "route.ts"],
    ["threads", "[id]", "route.ts"],
    ["threads", "[id]", "cancel", "route.ts"],
    ["threads", "[id]", "stream", "route.ts"],
    ["voice", "speak", "route.ts"],
    ["voice", "transcribe", "route.ts"],
    ["voices", "route.ts"],
  ] as const;

  it("uses defineRoute everywhere and keeps admin routes admin-gated", () => {
    for (const route of routes) {
      const source = readRoute(...route);
      expect(source, route.join("/")).toContain("defineRoute({");
      expect(source, route.join("/")).not.toMatch(/getCurrentUser|requireAdmin|AuthGuardError/);
      expect(source, route.join("/")).not.toContain("NextResponse.json");
      expect(source, route.join("/")).not.toContain("Response.json");
    }
    expect(readRoute("actions", "[id]", "route.ts")).toContain('auth: "admin"');
    expect(readRoute("refresh-models", "route.ts")).toContain('auth: "admin"');
    expect(readRoute("secure-keys", "[id]", "route.ts")).toContain('auth: "admin"');
  });

  it("authenticates before parsing attachment, chat or multipart upload content", async () => {
    currentStore = new InMemoryCookieStore();

    const attachmentRequest = new Request("http://localhost/api/assistant/attachments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "x", contentType: "image/png", size: 1 }),
    });
    const parseAttachment = vi.fn(async () => ({}));
    Object.defineProperty(attachmentRequest, "json", { value: parseAttachment });
    const attachment = await (await import("@/app/api/assistant/attachments/route")).POST(
      attachmentRequest,
    );
    expect(attachment.status).toBe(401);
    expect(parseAttachment).not.toHaveBeenCalled();

    const chatRequest = new Request("http://localhost/api/assistant/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "hi" }),
    });
    const parseChat = vi.fn(async () => ({}));
    Object.defineProperty(chatRequest, "json", { value: parseChat });
    const chat = await (await import("@/app/api/assistant/chat/route")).POST(chatRequest);
    expect(chat.status).toBe(401);
    expect(parseChat).not.toHaveBeenCalled();

    const uploadRequest = new Request("http://localhost/api/assistant/test-media", {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=probe" },
    });
    const parseMultipart = vi.fn(async () => new FormData());
    Object.defineProperty(uploadRequest, "formData", { value: parseMultipart });
    const upload = await (await import("@/app/api/assistant/test-media/route")).POST(uploadRequest);
    expect(upload.status).toBe(401);
    expect(parseMultipart).not.toHaveBeenCalled();
  });

  it("returns 401 to anonymous and 403 to non-admin callers on admin-only routes", async () => {
    const { POST } = await import("@/app/api/assistant/refresh-models/route");
    currentStore = new InMemoryCookieStore();
    const unauth = await POST(
      new Request("http://localhost/api/assistant/refresh-models", { method: "POST" }),
    );
    expect(unauth.status).toBe(401);

    const user = (await createUser({ username: "refresh-user", password: "longenoughpw" }))!;
    await signIn(user);
    const res = await POST(new Request("http://localhost/api/assistant/refresh-models", { method: "POST" }));
    expect(res.status).toBe(403);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("forbidden");
  });

  it("refuses to read another account's artifact with the same 404 shape", async () => {
    const owner = (await createUser({ username: "artifact-owner", password: "longenoughpw" }))!;
    const other = (await createUser({ username: "artifact-other", password: "longenoughpw" }))!;
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const thread = await createAssistantThread(owner.id, "artifact thread");
    const artifact = await saveAssistantArtifact({
      userId: owner.id,
      threadId: thread.id,
      kind: "image",
      bytes,
      contentType: "image/png",
    });

    await signIn(other);
    const { GET } = await import("@/app/api/assistant/artifacts/[id]/route");
    const denied = await GET(
      new Request(`http://localhost/api/assistant/artifacts/${artifact.id}`),
      { params: Promise.resolve({ id: artifact.id }) },
    );
    expect(denied.status).toBe(404);
    expect(await denied.json()).toEqual({
      ok: false,
      error: { code: "not_found", message: "产物不存在" },
    });

    await signIn(owner);
    const allowed = await GET(
      new Request(`http://localhost/api/assistant/artifacts/${artifact.id}`),
      { params: Promise.resolve({ id: artifact.id }) },
    );
    expect(allowed.status).toBe(200);
    expect(new Uint8Array(await allowed.arrayBuffer())).toEqual(bytes);
  });
});