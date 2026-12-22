/**
 * app/api/assistant/realtime/threads/route.ts
 *
 *   GET  /api/assistant/realtime/threads  → the caller's Realtime conversations
 *   POST /api/assistant/realtime/threads  → create or update one
 *
 * Realtime conversations live in their own table and route so the voice mode's
 * history stays independent from the text assistant's threads.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import {
  createAssistantRealtimeThread,
  listAssistantRealtimeThreads,
  updateAssistantRealtimeThread,
} from "@/lib/db/assistant";
import { RealtimeVoiceTurnSchema } from "@/lib/assistant/schema";

export const dynamic = "force-dynamic";

const PostSchema = z.object({
  id: z.string().min(1).max(128).optional(),
  title: z.string().max(120).optional(),
  turns: z.array(RealtimeVoiceTurnSchema).max(500),
});

export async function GET(): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }
  const threads = await listAssistantRealtimeThreads(me.id, 100);
  return NextResponse.json({ ok: true, data: { threads } });
}

export async function POST(req: Request): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }
  const parsed = PostSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "bad_request", message: "请求内容不合法" } },
      { status: 400 },
    );
  }
  const { id, title, turns } = parsed.data;
  const thread = id
    ? (await updateAssistantRealtimeThread(me.id, id, { title, turns })) ??
      (await createAssistantRealtimeThread(me.id, title ?? "实时语音", turns))
    : await createAssistantRealtimeThread(me.id, title ?? "实时语音", turns);
  return NextResponse.json({ ok: true, data: { thread } });
}
