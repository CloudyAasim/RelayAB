import { z } from "zod";

export const ProbeTargetSchema = z.object({
  baseUrl: z.string().url().max(500),
  apiKey: z.string().min(1).max(500),
  model: z.string().max(200).optional(),
  prompt: z.string().max(4000).optional(),
  mode: z.enum(["list", "chat"]).default("list"),
  extraHeaders: z.record(z.string(), z.string()).optional(),
});
export type ProbeTargetInput = z.infer<typeof ProbeTargetSchema>;

export const ProbeResultSchema = z.object({
  reachable: z.boolean(),
  httpStatus: z.number().int(),
  latencyMs: z.number().int().nonnegative(),
  detail: z.string().optional(),
}).passthrough();
export type ProbeResult = z.infer<typeof ProbeResultSchema>;
