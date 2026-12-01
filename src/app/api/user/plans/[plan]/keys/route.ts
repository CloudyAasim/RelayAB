/**
 * app/api/user/plans/[plan]/keys/route.ts
 *
 * `POST /api/user/plans/<planId>/keys` — mint a key bound to one plan.
 *
 * A plan key is a separate credential from a relay key, not a relay key with
 * extra rights. It is created here, next to the plan it names, so the two facts
 * that make it work — which upstream answers, and what secret selects it —
 * are decided in one place.
 *
 * `allowedPlans` still gates it: minting a key is the moment an account
 * exercises its grant, so an account without the plan is refused here rather
 * than at the first request.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { lookupCurrentUser } from "@/lib/auth/session";
import { getUserById } from "@/lib/db/users";
import { getPlanById } from "@/lib/db/plans";
import { createApiKey, listApiKeysByUser } from "@/lib/db/keys";

export const dynamic = "force-dynamic";

const PostSchema = z.object({
  label: z.string().min(1).max(64).optional(),
  expiresAt: z.string().nullable().optional(),
});

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ plan: string }> },
): Promise<Response> {
  const { user: me } = await lookupCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }

  const { plan: planId } = await ctx.params;
  const plan = await getPlanById(planId);
  if (!plan || !plan.enabled) {
    return NextResponse.json(
      { ok: false, error: { code: "plan_not_found", message: `No enabled plan '${planId}'` } },
      { status: 404 },
    );
  }

  const fullUser = await getUserById(me.id);
  if (!fullUser || !fullUser.allowedPlans.includes(planId)) {
    return NextResponse.json(
      { ok: false, error: { code: "plan_not_allowed", message: "This plan is not granted to you" } },
      { status: 403 },
    );
  }

  const { keys } = await listApiKeysByUser(me.id, { planId, limit: 200 });
  return NextResponse.json({ ok: true, data: { keys, planId } });
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ plan: string }> },
): Promise<Response> {
  const { user: me } = await lookupCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }

  const { plan: planId } = await ctx.params;
  const plan = await getPlanById(planId);
  if (!plan || !plan.enabled) {
    return NextResponse.json(
      { ok: false, error: { code: "plan_not_found", message: `No enabled plan '${planId}'` } },
      { status: 404 },
    );
  }

  const fullUser = await getUserById(me.id);
  if (!fullUser) {
    return NextResponse.json(
      { ok: false, error: { code: "user_not_found", message: "User no longer exists" } },
      { status: 404 },
    );
  }

  // An empty grant is "no plans", so this refuses by default rather than
  // letting silence mint access to a paid account.
  if (!fullUser.allowedPlans.includes(planId)) {
    return NextResponse.json(
      { ok: false, error: { code: "plan_not_allowed", message: `This account may not use plan '${planId}'` } },
      { status: 403 },
    );
  }

  let body: unknown = {};
  const raw = await req.text();
  if (raw.trim()) {
    try {
      body = JSON.parse(raw);
    } catch {
      return NextResponse.json(
        { ok: false, error: { code: "bad_json", message: "Invalid JSON body" } },
        { status: 400 },
      );
    }
  }
  const parsed = PostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: { code: "bad_request", message: parsed.error.issues[0]?.message ?? "Invalid input" },
      },
      { status: 400 },
    );
  }

  // The same cap a relay key observes. A plan key is still a key an account
  // holds, so ignoring the cap here would be a way around it.
  if (fullUser.maxActiveKeys > 0) {
    const { keys } = await listApiKeysByUser(me.id, { limit: 200 });
    if (keys.filter((k) => k.enabled).length >= fullUser.maxActiveKeys) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "max_keys_reached",
            message: `You have reached the limit of ${fullUser.maxActiveKeys} active keys.`,
          },
        },
        { status: 409 },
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
  return NextResponse.json({ ok: true, data: { key, plainKey, planId: plan.id } });
}
