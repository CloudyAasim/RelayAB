/**
 * app/api/admin/providers/[id]/route.ts
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { updateProvider, deleteProvider, getProviderById } from "@/lib/db/providers";
import { toPublicProvider, ModelConfigPatchSchema } from "@/lib/db/types";
import { getCurrentUser } from "@/lib/auth/session";
import { validateTextSpecs } from "@/lib/protocol/text-specs";
import { parseRoutes } from "@/lib/protocol/surface-routes";
import { realtimeUrlProblem } from "@/lib/realtime/url";

export const PatchSchema = z.object({
  name: z.string().optional(),
  kind: z.enum(["openai", "anthropic", "custom-openai", "azure", "gemini"]).optional(),
  baseUrl: z.string().nullable().optional(),
  apiKey: z.string().optional(),
  modelMapping: z.record(z.string(), z.string()).optional(),
  modelConfigs: z.record(z.string(), ModelConfigPatchSchema).optional(),
  enabled: z.boolean().optional(),
  priority: z.number().int().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  anthropicBaseUrl: z.string().nullable().optional(),
  /**
   * The wire protocols, one JSON document per compatibility interface.
   *
   * Validated here rather than on read, so a spec that is wrong is refused at
   * the moment the operator writes it — a spec that parses on the way in and
   * then does nothing on the way out is the worst of both. An empty list is the
   * documented "forward everything as sent" state, so this is also how a
   * protocol is removed.
   */
  textSpecs: z
    .array(z.string().max(200_000))
    .max(12)
    .optional()
    .superRefine((value, ctx) => {
      const result = validateTextSpecs(value ?? []);
      if (result.ok) return;
      for (const message of result.errors) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message });
      }
    }),
  /**
   * How each client surface reaches this provider — the canonical answer.
   *
   * Validated here rather than on read, for the same reason the specs are: a
   * route that does not parse is a configuration that looks set and is not.
   */
  surfaceRoutes: z
    .array(z.string().max(20_000))
    .max(8)
    .optional()
    .superRefine((value, ctx) => {
      if (value === undefined) return;
      if (parseRoutes(value)) return;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "接口路由表里有一条读不出来",
      });
    }),
  /**
   * Which configuration is in effect. Absent leaves the stored choice alone;
   * `null` hands the row back to the columns that came before it.
   */
  protocolMode: z.enum(["preset", "custom", "passthrough"]).optional(),
  /** The dialects the vendor's own API speaks. Preset mode reads it. */
  upstreamDialects: z
    .array(z.enum(["chat", "responses", "anthropic", "gemini"]))
    .max(4)
    .optional(),
  realtimeUrl: z
    .string()
    .max(500)
    .nullable()
    .optional()
    .refine((value) => realtimeUrlProblem(value) === null, {
      message: "realtimeUrl must be a ws://, wss://, http:// or https:// URL",
    }),
  })
  .strict();

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const me = await getCurrentUser();
  if (!me || me.role !== "admin") {
    return NextResponse.json(
      { ok: false, error: { code: "forbidden", message: "Admin required" } },
      { status: 403 },
    );
  }
  const { id } = await context.params;
  const provider = await getProviderById(id);
  if (!provider) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "Provider not found" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { provider: toPublicProvider(provider) } });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const me = await getCurrentUser();
  if (!me || me.role !== "admin") {
    return NextResponse.json(
      { ok: false, error: { code: "forbidden", message: "Admin required" } },
      { status: 403 },
    );
  }
  const { id } = await context.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "bad_json", message: "Invalid JSON" } },
      { status: 400 },
    );
  }
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "bad_request", message: parsed.error.message } },
      { status: 400 },
    );
  }

  const updated = await updateProvider(id, parsed.data);
  if (!updated) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "Provider not found" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { provider: toPublicProvider(updated) } });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const me = await getCurrentUser();
  if (!me || me.role !== "admin") {
    return NextResponse.json(
      { ok: false, error: { code: "forbidden", message: "Admin required" } },
      { status: 403 },
    );
  }
  const { id } = await context.params;
  const ok = await deleteProvider(id);
  if (!ok) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "Provider not found" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { deletedProviderId: id } });
}
