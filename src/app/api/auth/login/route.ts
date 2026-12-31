/**
 * app/api/auth/login/route.ts
 *
 * POST /api/auth/login
 * Body: { username: string, password: string }
 *
 * Returns the public user profile on success and sets the session cookie.
 */
import { LoginInputSchema } from "@/lib/api/contracts/auth";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { verifyUserCredentials, touchLastLogin } from "@/lib/db/users";
import { ensureBootstrapped } from "@/lib/db/bootstrap";
import { getSession } from "@/lib/auth/session";
import {
  checkLoginThrottle,
  recordLoginFailure,
  clearLoginFailures,
} from "@/lib/auth/login-throttle";
import { toPublicUser } from "@/lib/db/types";

export const POST = defineRoute({
  auth: "public",
  skipAuthLookup: true,
  handler: async ({ req }) => {
    const parsed = await readBody(req, LoginInputSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: "username and password required",
    });

    // Refuse further attempts once the caller has burned their failure budget.
    // Keep this before bootstrap so a blocked client cannot keep hitting the
    // bootstrap path on every request.
    const throttle = await checkLoginThrottle(req.headers, parsed.username);
    if (throttle.limited) {
      const blocked = fail(
        "rate_limited",
        "Too many failed sign-in attempts. Please try again later.",
        429,
      );
      blocked.headers.set("Retry-After", String(throttle.retryAfterSeconds));
      return blocked;
    }

    // A fresh deployment has no admin yet — create it from RELAY_AUTH before
    // the first login attempt so the documented bootstrap flow works.
    try {
      await ensureBootstrapped();
    } catch {
      // The internal detail can name database URLs or driver messages; never
      // return it to an unauthenticated caller and do not write it to logs.
      console.error("[auth/login] bootstrap failed");
      return fail(
        "bootstrap_failed",
        "Server is not ready. Please try again shortly.",
        503,
      );
    }

    const user = await verifyUserCredentials(parsed.username, parsed.password);
    if (!user) {
      await recordLoginFailure(req.headers, parsed.username);
      return fail("invalid_credentials", "Invalid username or password", 401);
    }

    // Successful sign-in clears the failure budget for this IP and username.
    await clearLoginFailures(req.headers, parsed.username);

    const session = await getSession();
    session.userId = user.id;
    session.username = user.username;
    session.displayName = user.displayName;
    session.role = user.role;
    session.iat = Math.floor(Date.now() / 1000);
    await session.save();
    await touchLastLogin(user.id);

    return ok({ user: toPublicUser(user) });
  },
});