import { z } from "zod";

export const IdParamSchema = z.object({ id: z.string().min(1).max(200) });

export const EmptySchema = z.object({}).strict();

export const QueryFlagSchema = z.object({
  status: z.string().max(40).optional(),
  range: z.string().max(20).optional(),
  from: z.string().max(40).optional(),
  to: z.string().max(40).optional(),
  tzOffset: z.string().max(20).optional(),
}).passthrough();

export type FieldErrors = Record<string, string[]>;
