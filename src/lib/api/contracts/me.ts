import { z } from "zod";

export const ProfileUpdateSchema = z.object({
  displayName: z.string().max(80).optional(),
  timezone: z.string().max(64).optional(),
}).strict();
export type ProfileUpdate = z.infer<typeof ProfileUpdateSchema>;

export const SearchTestInputSchema = z.object({
  query: z.string().trim().min(1).max(512),
  limit: z.number().int().min(1).max(20).optional(),
  service: z.string().trim().max(64).optional(),
}).strict();
export type SearchTestInput = z.infer<typeof SearchTestInputSchema>;
