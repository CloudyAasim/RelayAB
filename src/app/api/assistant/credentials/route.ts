/**
 * app/api/assistant/credentials/route.ts
 *
 *   GET  /api/assistant/credentials → whether the caller has one, and its state
 *   POST /api/assistant/credentials → { action: "create" | "enable" | "disable"
 *                                       | "rotate" | "remove" | "mute_prompt"
 *                                       | "close_prompt" }
 *
 * The public shape is state and nothing else: no endpoint returns a plaintext.
 */
import { AssistantCredentialActionSchema } from "@/lib/api/contracts/assistant";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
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

export const GET = defineRoute({
  auth: "user",
  handler: async ({ user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const [credential, prefs] = await Promise.all([
      getAssistantCredential(me.id),
      getAssistantPromptPrefs(me.id),
    ]);
    return ok(publicState(credential, prefs));
  },
});

export const POST = defineRoute({
  auth: "user",
  handler: async ({ req, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);

    const parsed = await readBody(req, AssistantCredentialActionSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: "action 不合法",
    });
    const { action } = parsed;

    if (action === "mute_prompt" || action === "close_prompt") {
      if (action === "mute_prompt") await setAssistantPromptMuted(me.id, true);
      else await setAssistantPromptClosed(me.id, true);
      const [credential, prefs] = await Promise.all([
        getAssistantCredential(me.id),
        getAssistantPromptPrefs(me.id),
      ]);
      return ok(publicState(credential, prefs));
    }

    if (action === "create") {
      const credential = await createAssistantCredential(me.id);
      const prefs = await getAssistantPromptPrefs(me.id);
      return ok(publicState(credential, prefs));
    }

    if (action === "enable" || action === "disable") {
      const existing = await getAssistantCredential(me.id);
      if (!existing) {
        return fail("not_created", "还没有创建助手凭据。", 409);
      }
      const credential = await setAssistantCredentialEnabled(me.id, action === "enable");
      const prefs = await getAssistantPromptPrefs(me.id);
      return ok(publicState(credential, prefs));
    }

    if (action === "rotate") {
      const rotated = await rotateAssistantCredential(me.id);
      if (!rotated) {
        return fail("not_created", "还没有创建助手凭据。", 409);
      }
      const prefs = await getAssistantPromptPrefs(me.id);
      return ok(publicState(rotated, prefs));
    }

    const removed = await removeAssistantCredential(me.id);
    if (!removed) {
      return fail("not_created", "还没有创建助手凭据。", 404);
    }
    const prefs = await getAssistantPromptPrefs(me.id);
    return ok(publicState(null, prefs));
  },
});