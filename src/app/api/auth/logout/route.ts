/**
 * app/api/auth/logout/route.ts
 *
 * POST /api/auth/logout — clears the session cookie.
 */
import { defineRoute, ok } from "@/lib/http/api";
import { revalidatePath } from "next/cache";
import { destroySession } from "@/lib/auth/session";

export const POST = defineRoute({
  auth: "public",
  skipAuthLookup: true,
  handler: async () => {
    await destroySession();
    // Evict the client Router Cache for the authenticated tree so the previous
    // user's pages cannot be served from cache after logout.
    revalidatePath("/", "layout");
    return ok({ loggedOut: true });
  },
});