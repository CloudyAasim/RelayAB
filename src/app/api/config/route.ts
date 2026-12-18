/**
 * app/api/config/route.ts
 *
 * GET /api/config
 *
 * Returns PUBLIC, non-secret runtime information the dashboard / docs page
 * needs to render correctly:
 *
 *   - `publicUrl`    The base URL of THIS instance (from RELAY_PUBLIC_URL).
 *                    Users paste `${publicUrl}/v1` into their OpenAI
 *                    clients. Configured at deploy time together with
 *                    RELAY_AUTH.
 *   - `endpoints`    The standard OpenAI / Anthropic / models URLs derived
 *                    from `publicUrl`. The docs page renders these as
 *                    copy-paste blocks.
 *   - `siteName` / `siteDescription` / `supportContact` / `appIconUrl` /
 *                    `favicons` — the site's own identity, read from the
 *                    settings the admin saved (falling back to defaults).
 *
 * The endpoint is reachable WITHOUT a session so the login page can also
 * display the public URL. But secrets (RELAY_AUTH, master key, upstream
 * provider keys) are never returned.
 */
import { NextResponse } from "next/server";
import { resolvePublicUrl } from "@/lib/public-url";
import { getSiteBrand } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const base = await resolvePublicUrl();
  const brand = await getSiteBrand();
  return NextResponse.json({
    ok: true,
    data: {
      siteName: brand.name,
      siteDescription: brand.description,
      supportContact: brand.supportContact,
      appIconUrl: brand.appIconUrl,
      favicons: brand.favicons,
      publicUrl: base,
      endpoints: {
        openai: {
          baseUrl: `${base}/v1`,
          chatCompletions: `${base}/v1/chat/completions`,
          models: `${base}/v1/models`,
        },
        anthropic: {
          baseUrl: `${base}/anthropic`,
          messages: `${base}/anthropic/v1/messages`,
        },
      },
      authScheme: "Authorization: Bearer <your-key>",
    },
  });
}
