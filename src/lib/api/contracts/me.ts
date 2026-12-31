import { z } from "zod";
import { TimezoneSchema } from "@/lib/db/types";
import { MAX_QUERY_CHARS, MAX_SEARCH_RESULTS } from "@/lib/search/types";

export const ProfileUpdateSchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(1, "Display name is required")
      .max(64, "Display name must be 64 characters or fewer")
      .optional(),
    timezone: TimezoneSchema.optional(),
  })
  .strict()
  .refine(
    (value) => value.displayName !== undefined || value.timezone !== undefined,
    { message: "Nothing to update" },
  );
export type ProfileUpdate = z.infer<typeof ProfileUpdateSchema>;

export const SearchTestInputSchema = z
  .object({
    query: z.string().trim().min(1).max(MAX_QUERY_CHARS),
    limit: z.number().int().min(1).max(MAX_SEARCH_RESULTS).optional(),
    service: z.string().trim().max(64).optional(),
  })
  .strict();
export type SearchTestInput = z.infer<typeof SearchTestInputSchema>;

/** The fields an account may set on one of its own relay keys. */
export const UserApiKeyCreateSchema = z.object({
  label: z.string().min(1).max(64),
  expiresAt: z.string().nullable().optional(),
  allowedModels: z.array(z.string()).optional(),
});
export type UserApiKeyCreateInput = z.infer<typeof UserApiKeyCreateSchema>;

export const UserApiKeyUpdateSchema = z.object({
  label: z.string().min(1).max(64).optional(),
  enabled: z.boolean().optional(),
  expiresAt: z.string().nullable().optional(),
  allowedModels: z.array(z.string()).optional(),
});
export type UserApiKeyUpdateInput = z.infer<typeof UserApiKeyUpdateSchema>;

/** A plan key may be minted without a body, so every field is optional. */
export const PlanKeyCreateSchema = z.object({
  label: z.string().min(1).max(64).optional(),
  expiresAt: z.string().nullable().optional(),
});
export type PlanKeyCreateInput = z.infer<typeof PlanKeyCreateSchema>;