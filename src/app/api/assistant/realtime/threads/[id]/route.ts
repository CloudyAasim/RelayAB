/**
 * app/api/assistant/realtime/threads/[id]/route.ts
 *
 *   GET    → one Realtime conversation with its turns
 *   PATCH  → rename
 *   DELETE → remove
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import {
  deleteAssistantRealtimeThread,
  getAssistantRealtimeThread,
  updateAssistantRealtimeThread,
} from "@/lib/db/assistant";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }
  const { id } = await context.params;
  const thread = await getAssistantRealtimeThread(me.id, id);
  if (!thread) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "对话不存在" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { thread } });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }
  const parsed = z
    .object({ title: z.string().trim().min(1).max(120) })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "bad_request", message: "请求内容不合法" } },
      { status: 400 },
    );
  }
  const { id } = await context.params;
  const thread = await updateAssistantRealtimeThread(me.id, id, {
    title: parsed.data.title,
  });
  if (!thread) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "对话不存在" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { thread } });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }
  const { id } = await context.params;
  const deleted = await deleteAssistantRealtimeThread(me.id, id);
  if (!deleted) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "对话不存在" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { deleted: true } });
}
