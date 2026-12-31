/**
 * app/api/auth/password/route.ts
 *
 * POST /api/auth/password
 * Body: { currentPassword: string, newPassword: string, confirmPassword: string }
 *
 * Self-service password change for the currently authenticated user.
 * Requires the user to verify by typing their current password, then
 * type the new password twice (in `newPassword` and `confirmPassword`).
 */
import { ChangePasswordInputSchema } from "@/lib/api/contracts/auth";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { getUserById, resetUserPassword } from "@/lib/db/users";
import { verifyPassword } from "@/lib/crypto/password";

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 1024;

export const POST = defineRoute({
  auth: "user",
  handler: async ({ req, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const { currentPassword, newPassword, confirmPassword } = await readBody(
      req,
      ChangePasswordInputSchema,
      {
        badJsonMessage: "Invalid JSON body",
        badRequestMessage: (error) => error.issues[0]?.message ?? "Invalid input",
      },
    );

    // ---- 1. Two new-password fields must match ----
    if (newPassword !== confirmPassword) {
      return fail(
        "password_mismatch",
        "The two new passwords do not match. Please re-type them.",
        400,
      );
    }

    // ---- 2. Length sanity (mirrors crypto/password.ts) ----
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return fail(
        "password_too_short",
        `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
        400,
      );
    }
    if (newPassword.length > MAX_PASSWORD_LENGTH) {
      return fail(
        "password_too_long",
        `New password must be at most ${MAX_PASSWORD_LENGTH} characters.`,
        400,
      );
    }

    // ---- 3. New password must differ from old ----
    if (newPassword === currentPassword) {
      return fail(
        "password_unchanged",
        "New password must be different from the current one.",
        400,
      );
    }

    // ---- 4. Verify the CURRENT password ----
    const fullUser = await getUserById(me.id);
    if (!fullUser) {
      return fail("user_not_found", "User no longer exists", 404);
    }
    const currentOk = await verifyPassword(currentPassword, fullUser.passwordHash);
    if (!currentOk) {
      return fail(
        "wrong_current_password",
        "The current password you entered is incorrect.",
        403,
      );
    }

    // ---- 5. Commit the new password ----
    const updated = await resetUserPassword(me.id, newPassword);
    if (!updated) {
      return fail("update_failed", "Could not update password", 500);
    }

    return ok({ username: updated.username });
  },
});