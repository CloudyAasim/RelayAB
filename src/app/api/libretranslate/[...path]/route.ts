/**
 * app/api/libretranslate/[...path]/route.ts
 *
 * Native LibreTranslate-compatible surface for "other provider" services of
 * type `libretranslate`. Rewritten from `/libretranslate/*` by next.config.mjs;
 * authentication, key replacement and usage recording live in
 * `lib/plans/libretranslate.ts`.
 */
import { handleLibreTranslateRequest } from "@/lib/plans/libretranslate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ path: string[] }> };

export const GET = (req: Request, _ctx: Ctx) => handleLibreTranslateRequest(req);
export const POST = (req: Request, _ctx: Ctx) => handleLibreTranslateRequest(req);
export const HEAD = (req: Request, _ctx: Ctx) => handleLibreTranslateRequest(req);
