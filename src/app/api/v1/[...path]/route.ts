/**
 * app/api/v1/[...path]/route.ts
 *
 * The catch-all behind the public `/v1/*` surface.
 *
 * Every relay endpoint with a meaning of its own — `/v1/chat/completions`,
 * `/v1/models`, `/v1/embeddings` … — has a static route, and Next gives a
 * static segment priority over a catch-all, so those never reach this file.
 * What does reach it is the vendor path a plan client spoke: `/v1/t2a_v2`,
 * `/v1/files`, whatever the subscription's own docs say.
 *
 * That is the point. A plan is forwarded, not translated, so the gateway must
 * accept paths it has never heard of — otherwise a client could only use the
 * handful of surfaces this relay happens to implement, which is the opposite of
 * "the whole subscription account, verbatim".
 *
 * A key that is not bound to a plan has no business here: this route is not a
 * relay endpoint, and answering it with a vendor call would be inventing one.
 * A local plan has no vendor to forward an unknown path to either; its
 * forwarder answers 404 for anything outside the surfaces it serves.
 */
import { authenticateBearer, reasonToHttp, resolveAuthHeader } from "@/lib/auth/apikey";
import { proxyError } from "@/lib/proxy/errors";
import { forwardIfPlanKey } from "@/lib/plans/forward";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(req: Request): Promise<Response> {
  const auth = await authenticateBearer({
    authHeader: resolveAuthHeader(req),
    allowPlanKey: true,
  });
  if (!auth.ok || !auth.key) {
    const http = reasonToHttp(auth.reason);
    return proxyError(http.status, http.code, http.message);
  }

  const forwarded = await forwardIfPlanKey(req, auth.key);
  if (forwarded) return forwarded;

  return proxyError(
    404,
    "not_found",
    "No such endpoint. This path only serves keys bound to a plan.",
  );
}

type Ctx = { params: Promise<{ path: string[] }> };
export const GET = (req: Request, _ctx: Ctx) => handle(req);
export const POST = (req: Request, _ctx: Ctx) => handle(req);
export const PUT = (req: Request, _ctx: Ctx) => handle(req);
export const PATCH = (req: Request, _ctx: Ctx) => handle(req);
export const DELETE = (req: Request, _ctx: Ctx) => handle(req);
export const HEAD = (req: Request, _ctx: Ctx) => handle(req);