import { z } from "zod";

export const OtherProviderCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.literal("local").default("local"),
  localModel: z.string().trim().min(1).max(200).optional(),
  localType: z.enum(["translation", "general"]).optional(),
  enabled: z.boolean().optional(),
  priority: z.number().int().optional(),
  pool: z.array(z.unknown()).optional(),
}).passthrough();

export const OtherProviderUpdateSchema = OtherProviderCreateSchema.partial().omit({ kind: true }).passthrough();

export const ProviderTestResultSchema = z.object({
  reachable: z.boolean(),
  httpStatus: z.number().int(),
  latencyMs: z.number().int().nonnegative(),
  detail: z.string().optional(),
});
