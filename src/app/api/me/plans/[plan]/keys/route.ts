/**
 * app/api/me/plans/[plan]/keys/route.ts
 *
 * `POST /api/me/plans/<planId>/keys` — mint a key bound to one plan.
 *
 * `allowedPlans` still gates it: minting a key is the moment an account
 * exercises its grant, so an account without the plan is refused here rather
 * than at the first request.
 */
import { PlanKeyCreateSchema } from "@/lib/api/contracts/me";
import { ApiError, defineRoute, fail, ok, zodFieldErrors } from "@/lib/http/api";
import { getUserById } from "@/lib/db/users";
import { getPlanById } from "@/lib/db/plans";
import { createApiKey, listApiKeysByUser } from "@/lib/db/keys";

export const dynamic = "force-dynamic";

async function readOptionalJson(req: Request): Promise<unknown> {
  const raw = await req.text();
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new ApiError("bad_json", "Invalid JSON body", 400);
  }
}

export const GET = defineRoute({
  auth: "user",
  handler: async ({ params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const plan = await getPlanById(params.plan);
    if (!plan || !plan.enabled) {
      return fail("plan_not_found", `No enabled plan '${params.plan}'`, 404);
    }

    const fullUser = await getUserById(me.id);
    if (!fullUser || !fullUser.allowedPlans.includes(params.plan)) {
      return fail("plan_not_allowed", "This plan is not granted to you", 403);
    }

    const { keys } = await listApiKeysByUser(me.id, { planId: params.plan, limit: 200 });
    return ok({ keys, planId: params.plan });
  },
});

export const POST = defineRoute({
  auth: "user",
  handler: async ({ req, params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const plan = await getPlanById(params.plan);
    if (!plan || !plan.enabled) {
      return fail("plan_not_found", `No enabled plan '${params.plan}'`, 404);
    }

    const fullUser = await getUserById(me.id);
    if (!fullUser) {
      return fail("user_not_found", "User no longer exists", 404);
    }

    // An empty grant is "no plans", so this refuses by default rather than
    // letting silence mint access to a paid account.
    if (!fullUser.allowedPlans.includes(params.plan)) {
      return fail(
        "plan_not_allowed",
        `This account may not use plan '${params.plan}'`,
        403,
      );
    }

    const parsed = PlanKeyCreateSchema.safeParse(await readOptionalJson(req));
    if (!parsed.success) {
      return fail(
        "bad_request",
        parsed.error.issues[0]?.message ?? "Invalid input",
        400,
        { fieldErrors: zodFieldErrors(parsed.error) },
      );
    }

    // The same cap a relay key observes. A plan key is still a key an account
    // holds, so ignoring the cap here would be a way around it.
    if (fullUser.maxActiveKeys > 0) {
      const { keys } = await listApiKeysByUser(me.id, { limit: 200 });
      if (keys.filter((key) => key.enabled).length >= fullUser.maxActiveKeys) {
        return fail(
          "max_keys_reached",
          `You have reached the limit of ${fullUser.maxActiveKeys} active keys.`,
          409,
        );
      }
    }

    const { key, plainKey } = await createApiKey({
      userId: me.id,
      label: parsed.data.label ?? plan.name,
      expiresAt: parsed.data.expiresAt ?? null,
      planId: plan.id,
    });

    // The plaintext leaves the server exactly once, as with any other key.
    return ok({ key, plainKey, planId: plan.id });
  },
});