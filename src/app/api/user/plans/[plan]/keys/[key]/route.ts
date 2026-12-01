/**
 * app/api/user/plans/[plan]/keys/[key]/route.ts
 *
 * `PATCH` / `DELETE /api/user/plans/<planId>/keys/<keyId>` — manage one plan key.
 *
 * The same two operations the keys panel offers, scoped to a plan: a plan key is
 * an ordinary key with `planId` set, so it is enabled, disabled and revoked by
 * the same code. What differs is where it lives — the plans page lists and
 * manages the keys that belong to a plan, and the keys panel never shows them.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { lookupCurrentUser } from "@/lib/auth/session";
import { getUserById } from "@/lib/db/users";
import { getPlanById } from "@/lib/db/plans";
import { deleteApiKey, getApiKeyById, updateApiKey } from "@/lib/db/keys";

export const dynamic = "force-dynamic";

const PatchSchema = z.object({
  enabled: z.boolean().optional(),
  label: z.string().min(1).max(64).optional(),
});

async function resolveKey(
  meId: string,
  planId: string,
  keyId: string,
): Promise<
  | { key: NonNullable<Awaited<ReturnType<typeof getApiKeyById>>> }
  | { error: NextResponse }
> {
  const plan = await getPlanById(planId);
  if (!plan || !plan.enabled) {
    return {
      error: NextResponse.json(
        { ok: false, error: { code: "plan_not_found", message: `No enabled plan '${planId}'` } },
        { status: 404 },
      ),
    };
  }

  const fullUser = await getUserById(meId);
  if (!fullUser || !fullUser.allowedPlans.includes(planId)) {
    return {
      error: NextResponse.json(
        { ok: false, error: { code: "plan_not_allowed", message: "This plan is not granted to you" } },
        { status: 403 },
      ),
    };
  }

  const key = await getApiKeyById(keyId);
  // A key of another account, or one that selects a different plan, is
  // indistinguishable from a key that does not exist — and saying which it is
  // would let a caller enumerate other people's key ids.
  if (!key || key.userId !== meId || key.planId !== planId) {
    return {
      error: NextResponse.json(
        { ok: false, error: { code: "not_found", message: "No such key for this plan" } },
        { status: 404 },
      ),
    };
  }

  return { key };
}

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ plan: string; key: string }> },
): Promise<Response> {
  const { user: me } = await lookupCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }

  const { plan: planId, key: keyId } = await ctx.params;
  const found = await resolveKey(me.id, planId, keyId);
  if ("error" in found) return found.error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "bad_json", message: "Invalid JSON body" } },
      { status: 400 },
    );
  }
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: { code: "bad_request", message: parsed.error.issues[0]?.message ?? "Invalid input" },
      },
      { status: 400 },
    );
  }

  const updated = await updateApiKey(keyId, {
    ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
    ...(parsed.data.label ? { label: parsed.data.label } : {}),
  });
  if (!updated) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "No such key" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { key: updated } });
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ plan: string; key: string }> },
): Promise<Response> {
  const { user: me } = await lookupCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }

  const { plan: planId, key: keyId } = await ctx.params;
  const found = await resolveKey(me.id, planId, keyId);
  if ("error" in found) return found.error;

  const deleted = await deleteApiKey(keyId);
  return NextResponse.json({ ok: true, data: { deleted: deleted ? keyId : null } });
}
