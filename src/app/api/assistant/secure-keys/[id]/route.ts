/**
 * app/api/assistant/secure-keys/[id]/route.ts
 *
 *   GET    /api/assistant/secure-keys/:id → metadata only (never the secret)
 *   POST   /api/assistant/secure-keys/:id → { secret } store the typed key, encrypted
 *   DELETE /api/assistant/secure-keys/:id → cancel and destroy the slot
 *
 * The secure input box talks only to this route. The secret is encrypted with
 * the deployment master key before it touches SQLite, and this route's
 * responses carry metadata only — no endpoint returns the plaintext.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import {
  destroySecureKey,
  getSecureKey,
  isSecureKeyExpired,
  storeSecureKeySecret,
  toPublicSecureKey,
} from "@/lib/db/assistant-secure-keys";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const me = await getCurrentUser();
  if (!me) {
    return {
      error: NextResponse.json(
        { ok: false, error: { code: "unauthenticated", message: "Login required" } },
        { status: 401 },
      ),
    };
  }
  if (me.role !== "admin") {
    return {
      error: NextResponse.json(
        { ok: false, error: { code: "forbidden", message: "Admin required" } },
        { status: 403 },
      ),
    };
  }
  return { me };
}

const PostSchema = z.object({
  secret: z.string().min(1).max(4000),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const key = await getSecureKey(id, auth.me!.id);
  if (!key || isSecureKeyExpired(key)) {
    if (key) await destroySecureKey(id, auth.me!.id);
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "安全密钥请求不存在或已过期" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { key: toPublicSecureKey(key) } });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const { id } = await context.params;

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
      { ok: false, error: { code: "bad_request", message: "密钥不能为空" } },
      { status: 400 },
    );
  }

  const stored = await storeSecureKeySecret({
    id,
    userId: auth.me!.id,
    secret: parsed.data.secret,
  });
  if (!stored.ok) {
    const status =
      stored.code === "not_found"
        ? 404
        : stored.code === "expired"
          ? 410
          : stored.code === "empty_secret" || stored.code === "too_long"
            ? 400
            : 400;
    return NextResponse.json(
      { ok: false, error: { code: stored.code, message: stored.message } },
      { status },
    );
  }
  return NextResponse.json({ ok: true, data: { key: toPublicSecureKey(stored.value) } });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const removed = await destroySecureKey(id, auth.me!.id);
  if (!removed) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "安全密钥请求不存在" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { deleted: true } });
}
