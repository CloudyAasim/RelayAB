/**
 * app/api/assistant/credentials/route.ts
 *
 *   GET  /api/assistant/credentials → whether the caller has one, and its state
 *   POST /api/assistant/credentials → { action: "create" | "enable" | "disable"
 *                                       | "rotate" | "remove" }
 *
 * The credential the assistant spends, authorised by the caller's session. It is
 * created here on the user's explicit request, **switched on from the start**,
 * and at most one per account — a rule the schema enforces rather than a check
 * in this file. "disable" is still offered, and it is what the user's off-switch
 * writes; only the initial state changed.
 *
 * There is no endpoint that returns the plaintext, because there is no
 * plaintext: the assistant holds the key object and calls the proxy in-process.
 * "rotate" is the only way to change it, and it produces a different key.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import {
  createAssistantCredential,
  getAssistantCredential,
  getAssistantPromptPrefs,
  removeAssistantCredential,
  rotateAssistantCredential,
  setAssistantCredentialEnabled,
  setAssistantPromptClosed,
  setAssistantPromptMuted,
} from "@/lib/db/assistant-keys";
import type { AssistantPromptPrefs } from "@/lib/db/assistant-keys";

export const dynamic = "force-dynamic";

/**
 * The public shape. State and nothing else: `ApiKey` no longer carries any
 * secret material, but this response is read by a client store that outlives
 * the page, so it still gets its own projection rather than the row.
 */
function publicState(
  credential: Awaited<ReturnType<typeof getAssistantCredential>>,
  prefs: AssistantPromptPrefs,
) {
  return {
    created: credential !== null,
    enabled: credential?.enabled ?? false,
    createdAt: credential?.createdAt ?? null,
    /** Whether the underlying key would actually pass the proxy's own checks. */
    usable: credential !== null && credential.enabled && credential.key.enabled,
    promptMuted: prefs.muted,
    promptClosed: prefs.closed,
  };
}

export async function GET(): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }
  const [credential, prefs] = await Promise.all([
    getAssistantCredential(me.id),
    getAssistantPromptPrefs(me.id),
  ]);
  return NextResponse.json({ ok: true, data: publicState(credential, prefs) });
}

const PostSchema = z.object({
  action: z.enum([
    "create",
    "enable",
    "disable",
    "rotate",
    "remove",
    "mute_prompt",
    "close_prompt",
  ]),
});

export async function POST(req: Request): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "bad_json", message: "Invalid JSON body" } },
      { status: 400 },
    );
  }
  const parsed = PostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "bad_request", message: "action 不合法" } },
      { status: 400 },
    );
  }

  const { action } = parsed.data;

  if (action === "mute_prompt" || action === "close_prompt") {
    if (action === "mute_prompt") await setAssistantPromptMuted(me.id, true);
    else await setAssistantPromptClosed(me.id, true);
    const [credential, prefs] = await Promise.all([
      getAssistantCredential(me.id),
      getAssistantPromptPrefs(me.id),
    ]);
    return NextResponse.json({ ok: true, data: publicState(credential, prefs) });
  }

  if (action === "create") {
    const credential = await createAssistantCredential(me.id);
    const prefs = await getAssistantPromptPrefs(me.id);
    return NextResponse.json({ ok: true, data: publicState(credential, prefs) });
  }

  if (action === "enable" || action === "disable") {
    // Enabling something that was never created would leave the user with a
    // switch that appears to work and does not.
    const existing = await getAssistantCredential(me.id);
    if (!existing) {
      return NextResponse.json(
        { ok: false, error: { code: "not_created", message: "还没有创建助手凭据。" } },
        { status: 409 },
      );
    }
    const credential = await setAssistantCredentialEnabled(me.id, action === "enable");
    const prefs = await getAssistantPromptPrefs(me.id);
    return NextResponse.json({ ok: true, data: publicState(credential, prefs) });
  }

  if (action === "rotate") {
    const rotated = await rotateAssistantCredential(me.id);
    if (!rotated) {
      return NextResponse.json(
        { ok: false, error: { code: "not_created", message: "还没有创建助手凭据。" } },
        { status: 409 },
      );
    }
    const prefs = await getAssistantPromptPrefs(me.id);
    return NextResponse.json({ ok: true, data: publicState(rotated, prefs) });
  }

  const removed = await removeAssistantCredential(me.id);
  if (!removed) {
    return NextResponse.json(
      { ok: false, error: { code: "not_created", message: "还没有创建助手凭据。" } },
      { status: 404 },
    );
  }
  const prefs = await getAssistantPromptPrefs(me.id);
  return NextResponse.json({ ok: true, data: publicState(null, prefs) });
}
