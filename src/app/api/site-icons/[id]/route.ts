/**
 * GET /api/site-icons/[id]
 *
 * Serves an operator-uploaded site icon (app mark or favicon) from the
 * settings table. Public and cacheable: browsers request these repeatedly and
 * the id changes whenever the operator uploads a new file, so an immutable
 * cache is safe.
 */
import { NextResponse } from "next/server";
import { getSettings } from "@/lib/db/settings";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  const settings = await getSettings();
  const icon = settings.siteIcons?.find((entry) => entry.id === id);
  if (!icon) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "Icon not found" } },
      { status: 404 },
    );
  }
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(icon.data);
  if (!match) {
    return NextResponse.json(
      { ok: false, error: { code: "bad_icon", message: "Icon data is malformed" } },
      { status: 500 },
    );
  }
  const bytes = Buffer.from(match[2], "base64");
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": icon.type,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      // An SVG opened directly in a tab must not be able to run script.
      ...(icon.type === "image/svg+xml"
        ? { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" }
        : {}),
    },
  });
}
