/**
 * app/api/assistant/voices/route.ts
 *
 *   GET /api/assistant/voices → this deployment's voice catalogue
 */
import { defineRoute, fail, ok } from "@/lib/http/api";
import { collectVoiceCatalogue } from "@/lib/media/voices";

export const dynamic = "force-dynamic";

const VOICE_LISTING_TIMEOUT_MS = 15_000;

export const GET = defineRoute({
  auth: "user",
  handler: async ({ req, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const { voices, unavailable } = await collectVoiceCatalogue({
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(VOICE_LISTING_TIMEOUT_MS)]),
    });
    return ok({ voices, unavailable });
  },
});