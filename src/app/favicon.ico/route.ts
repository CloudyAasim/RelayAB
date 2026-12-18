/**
 * GET /favicon.ico
 *
 * Some browsers request `/favicon.ico` directly even when a `<link rel="icon">`
 * is present. Serve the operator's highest-priority tab icon when one is
 * uploaded, and the bundled default otherwise.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getSettings } from "@/lib/db/settings";
import { sortSiteIcons } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const settings = await getSettings();
    const chosen = sortSiteIcons(settings.siteIcons ?? []).find((icon) => icon.kind === "favicon");
    if (chosen) {
      const match = /^data:([^;,]+);base64,(.*)$/s.exec(chosen.data);
      if (match) {
        const bytes = Buffer.from(match[2], "base64");
        return new Response(new Uint8Array(bytes), {
          status: 200,
          headers: {
            "Content-Type": chosen.type,
            "Cache-Control": "public, max-age=3600",
            "X-Content-Type-Options": "nosniff",
            ...(chosen.type === "image/svg+xml"
              ? { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" }
              : {}),
          },
        });
      }
    }
  } catch {
    // Fall through to the bundled default below.
  }
  try {
    const file = await readFile(path.join(process.cwd(), "public", "brand", "favicon.ico"));
    return new Response(new Uint8Array(file), {
      status: 200,
      headers: {
        "Content-Type": "image/x-icon",
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
