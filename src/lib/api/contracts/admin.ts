import { z } from "zod";
import {
  ANNOUNCEMENT_LEVELS,
  MAX_BODY_LENGTH,
  MAX_TITLE_LENGTH,
} from "@/lib/announcements/types";
import { ModelConfigPatchSchema } from "@/lib/db/types";
import { parseRoutes } from "@/lib/protocol/surface-routes";
import { validateTextSpecs } from "@/lib/protocol/text-specs";
import { MAX_QUERY_CHARS, MAX_SEARCH_RESULTS } from "@/lib/search/types";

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

// Access scope only. Quota and the key cap are account resources, never group fields.
// On the two nullable fields, `null` = unrestricted and `[]` = nothing — the
// admin UI sends null to mean "no restriction", and the schema must not eat it.
// Omitting them is not a third meaning: `createGroup` turns an absent field
// into `[]`, so a request that names no scope grants none.
const GroupScopeFields = {
  allowedModels: z.array(z.string()).nullable().optional(),
  allowedSearchProviders: z.array(z.string()).nullable().optional(),
  allowedPlans: z.array(z.string()).optional(),
};

export const GroupCreateSchema = z.object({
  name: z.string().trim().min(1).max(64),
  description: z.string().max(500).nullable().optional(),
  ...GroupScopeFields,
});

export const GroupUpdateSchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  description: z.string().max(500).nullable().optional(),
  // `null` = unrestricted; `[]` = nothing. Absent fields keep their value.
  ...GroupScopeFields,
});

export const GroupDefaultUpdateSchema = z.object({
  groupId: z.string().nullable(),
});

export const ApiKeyCreateSchema = z.object({
  userId: z.string().min(1),
  label: z.string().min(1).max(64),
  expiresAt: z.string().nullable().optional(),
  /** Optional narrowing of the owner's model whitelist for this key only. */
  allowedModels: z.array(z.string()).optional(),
});

export const ApiKeyUpdateSchema = z.object({
  label: z.string().optional(),
  expiresAt: z.string().nullable().optional(),
  allowedModels: z.array(z.string()).optional(),
  enabled: z.boolean().optional(),
}).strict();

export const ApiKeyToggleSchema = z.object({
  enabled: z.boolean().optional(),
  forceDisabled: z.boolean().optional(),
});

/**
 * Public API key shape. Secret-bearing columns (hash, prefix and plaintext)
 * are deliberately absent from this DTO.
 */
export const ApiKeyDtoSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  label: z.string().min(1).max(64),
  expiresAt: z.string().nullable(),
  forceDisabled: z.boolean(),
  enabled: z.boolean(),
  allowedModels: z.array(z.string()),
  planId: z.string().min(1).nullable(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
});

export const ApiKeyWithPlaintextSchema = z.object({
  key: ApiKeyDtoSchema,
  plainKey: z.string().min(1),
});

// `null` modes on the scope fields distinguish unrestricted (`null`) from
// nothing (`[]`); absence keeps the deployment/group default on create and
// keeps the current value on update.
const UserScopeFields = {
  allowedModels: z.array(z.string()).nullable().optional(),
  allowedSearchProviders: z.array(z.string()).nullable().optional(),
  allowedPlans: z.array(z.string()).optional(),
};

const AdminPasswordSchema = z
  .string()
  .min(1, "Password is required")
  .max(1024, "Password must be 1024 characters or fewer")
  .optional();

/** Creating with a blank optional display name means "inherit username". */
const AdminCreateDisplayNameSchema = z
  .string()
  .trim()
  .max(64, "Display name must be 64 characters or fewer")
  .transform((value) => (value.length > 0 ? value : undefined))
  .optional();

/** Updating an existing account keeps the old contract: blank is not a valid name. */
const AdminUpdateDisplayNameSchema = z
  .string()
  .trim()
  .min(1, "Display name is required")
  .max(64, "Display name must be 64 characters or fewer")
  .optional();

export const UserCreateSchema = z.object({
  username: z.string().min(3).max(32),
  password: AdminPasswordSchema,
  role: z.enum(["admin", "user"]).optional(),
  displayName: AdminCreateDisplayNameSchema,
  // Optional group. Omitting it applies the deployment default group; null
  // creates an ungrouped account. A group's policy overrides the fields below.
  groupId: z.string().nullable().optional(),
  // Optional initial allocation. Omit to create the account with an empty
  // pool — the admin can grant credits later from the allocation editor.
  quotaType: z.enum(["credits", "tokens"]).optional(),
  quotaLimit: z.number().int().nonnegative().optional(),
  maxActiveKeys: z.number().int().nonnegative().optional(),
  ...UserScopeFields,
});

export const UserUpdateSchema = z.object({
  displayName: AdminUpdateDisplayNameSchema,
  role: z.enum(["admin", "user"]).optional(),
  // Moving the account into a group, or out of one with null. While grouped,
  // the allocation fields below are ignored — the group is the source of truth.
  groupId: z.string().nullable().optional(),
  // Admin-controlled policy. `quotaLimit` is the size of the user's pool;
  // `quotaUsed` lets an admin top someone up or reset consumption.
  quotaType: z.enum(["credits", "tokens"]).optional(),
  quotaLimit: z.number().int().nonnegative().optional(),
  quotaUsed: z.number().int().nonnegative().optional(),
  maxActiveKeys: z.number().int().nonnegative().optional(),
  ...UserScopeFields,
});

export const DeleteUserFormSchema = z.object({
  userId: z.string().min(1),
});

/**
 * Public user shape. The password hash is deliberately absent; the route
 * still calls toPublicUser() and re-parses through this schema as defence in
 * depth.
 */
export const UserDtoSchema = z.object({
  id: z.string().min(1),
  username: z.string().min(3).max(32),
  role: z.enum(["admin", "user"]),
  displayName: z.string().min(1).max(64),
  timezone: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastLoginAt: z.string().nullable(),
  quotaType: z.enum(["credits", "tokens"]),
  quotaLimit: z.number().int().nonnegative(),
  quotaUsed: z.number().int().nonnegative(),
  maxActiveKeys: z.number().int().nonnegative(),
  allowedModels: z.array(z.string()).nullable(),
  allowedSearchProviders: z.array(z.string()).nullable(),
  allowedPlans: z.array(z.string()),
  groupId: z.string().nullable(),
});

export const PasswordResetResultSchema = z.object({
  userId: z.string().min(1),
  generatedPassword: z.string().min(1),
});

/**
 * A timestamp as the form submits it.
 *
 * `datetime-local` sends a zone-less value such as `2026-11-18T20:49`; the
 * repository resolves it against the server clock. An empty string is a
 * deliberate "no bound on this side", so it is accepted and means null.
 */
const AnnouncementInstantSchema = z
  .string()
  .max(40)
  .refine((value) => value.trim() === "" || !Number.isNaN(Date.parse(value)), {
    message: "Not a valid date and time",
  })
  .nullable();

export const AnnouncementCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH),
    body: z.string().trim().min(1).max(MAX_BODY_LENGTH),
    level: z.enum(ANNOUNCEMENT_LEVELS).optional(),
    pinned: z.boolean().optional(),
    enabled: z.boolean().optional(),
    startsAt: AnnouncementInstantSchema.optional(),
    endsAt: AnnouncementInstantSchema.optional(),
  })
  .strict();

export const AnnouncementUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
    body: z.string().trim().min(1).max(MAX_BODY_LENGTH).optional(),
    level: z.enum(ANNOUNCEMENT_LEVELS).optional(),
    pinned: z.boolean().optional(),
    enabled: z.boolean().optional(),
    startsAt: AnnouncementInstantSchema.optional(),
    endsAt: AnnouncementInstantSchema.optional(),
  })
  .strict();

/** Full admin announcement row. Public readers receive the omitted shape below. */
export const AnnouncementDtoSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  level: z.enum(ANNOUNCEMENT_LEVELS),
  pinned: z.boolean(),
  enabled: z.boolean(),
  startsAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const PublicAnnouncementDtoSchema = AnnouncementDtoSchema.omit({
  enabled: true,
  updatedAt: true,
});

const MAX_SEARCH_CREDITS_PER_CALL = 1_000_000;

export const ProviderCreateSchema = z.object({
  name: z.string().min(1).max(64),
  kind: z.enum(["openai", "anthropic", "custom-openai", "azure", "gemini"]),
  baseUrl: z.string().nullable().optional(),
  apiKey: z.string().min(1),
  modelMapping: z.record(z.string(), z.string()).optional(),
  modelConfigs: z.record(z.string(), ModelConfigPatchSchema).optional(),
  enabled: z.boolean().optional(),
  priority: z.number().int().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  anthropicBaseUrl: z.string().nullable().optional(),
  /**
   * The wire protocols, one JSON document per compatibility interface.
   *
   * Validated here rather than on read: a spec that parses on the way in and
   * then does nothing on the way out is a configuration that looks set and is
   * not, and the operator is the only one who can tell.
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
      const parsed = parseRoutes(value);
      if (parsed) return;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "接口路由表里有一条读不出来",
      });
    }),
  /**
   * Which configuration is in effect.
   *
   * `null` is accepted and means "no opinion" — the row then follows the
   * columns that came before it, which is what every row created before this
   * field existed should keep doing.
   */
  protocolMode: z.enum(["preset", "custom", "passthrough"]).optional(),
  /** The dialects the vendor's own API speaks. Preset mode reads it. */
  upstreamDialects: z
    .array(z.enum(["chat", "responses", "anthropic", "gemini"]))
    .max(4)
    .optional(),
});

export const ProviderUpdateSchema = z.object({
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
  })
  .strict();

export const ModelEntrySchema = ModelConfigPatchSchema.extend({
  providerId: z.string().min(1),
  clientId: z.string().min(1).max(200),
  upstreamId: z.string().min(1).max(200),
  displayName: z.string().max(120).optional(),
  contextLength: z.number().int().positive().max(100_000_000).optional(),
  maxOutputTokens: z.number().int().positive().max(100_000_000).optional(),
  inputCost: z.number().nonnegative().max(1_000_000).optional(),
  outputCost: z.number().nonnegative().max(1_000_000).optional(),
  cachedInputCost: z.number().nonnegative().max(1_000_000).nullable().optional(),
  cacheWriteCost: z.number().nonnegative().max(1_000_000).nullable().optional(),
});

const NoteSchema = z
  .object({
    displayName: z.string().max(120).optional(),
    note: z.string().max(2000).optional(),
    tags: z.array(z.string().max(40)).max(8).optional(),
    hidden: z.boolean().optional(),
  })
  .strict();

export const ModelConfigBodySchema = z
  .object({
    models: z.array(ModelEntrySchema).max(500).optional(),
    notes: z.record(z.string().min(1).max(200), NoteSchema).optional(),
  })
  .strict();

export const SearchSettingsUpdateSchema = z
  .object({
    // Whole credits. The ceiling is a sanity bound, not a pricing opinion: a
    // typo that adds three zeros should be refused rather than billed.
    creditsPerCall: z.number().int().min(0).max(100_000).optional(),
    /**
     * The service that answers when a caller names none.
     *
     * `null` clears it, which puts the deployment back to "the only service
     * that can answer answers, and a refusal when several can".
     */
    defaultServiceId: z.string().trim().min(1).max(64).nullable().optional(),
  })
  .strict()
  .refine((v) => v.creditsPerCall !== undefined || v.defaultServiceId !== undefined, {
    message: "nothing to update",
  });

export const SearchProviderCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    /**
     * The vendor tag.
     *
     * A free string rather than an enum: a row that carries its own spec may
     * name any vendor, and that is the whole point of the protocol. The three
     * built-ins are what the panel offers as a starting point.
     */
    kind: z.string().trim().min(1).max(60),
    baseUrl: z.string().max(500).optional(),
    apiKey: z.string().max(500).optional(),
    enabled: z.boolean().optional(),
    priority: z.number().int().min(0).max(10_000).optional(),
    creditsPerCall: z.number().int().min(0).max(MAX_SEARCH_CREDITS_PER_CALL).optional(),
    /** The row's own search spec. Omitted = use the built-in template named by `kind`. */
    spec: z.unknown().optional(),
    /** The name clients use to ask for this service. Derived from the name if absent. */
    serviceId: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

export const SearchProviderUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    /**
     * The vendor tag.
     *
     * A free string rather than an enum: a row that carries its own spec may
     * name any vendor, and that is the whole point of the protocol. The three
     * built-ins are what the panel offers as a starting point.
     */
    kind: z.string().trim().min(1).max(60).optional(),
    baseUrl: z.string().max(500).optional(),
    apiKey: z.string().max(500).optional(),
    enabled: z.boolean().optional(),
    priority: z.number().int().min(0).max(10_000).optional(),
    creditsPerCall: z.number().int().min(0).max(MAX_SEARCH_CREDITS_PER_CALL).optional(),
    /** The row's own search spec. Required; `null` is refused. */
    spec: z.unknown().optional(),
    /** The name clients use to ask for this service. */
    serviceId: z.string().trim().max(64).optional(),
  })
  .strict();

export const SearchProviderTestSchema = z
  .object({
    query: z.string().trim().min(1).max(MAX_QUERY_CHARS),
    limit: z.number().int().min(1).max(MAX_SEARCH_RESULTS).optional(),
  })
  .strict();

export const AdminModelNoteSchema = z
  .object({
    displayName: z.string().max(120).optional(),
    note: z.string().max(2000).optional(),
    tags: z.array(z.string().max(40)).max(8).optional(),
    hidden: z.boolean().optional(),
  })
  .strict();

/** A slug: lowercase, dashes, nothing a reader could mistake for a route. */
const DocPageIdSchema = z
  .string()
  .min(1)
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "页面标识只能用小写字母、数字和中划线");

const DocPageSchema = z
  .object({
    id: DocPageIdSchema,
    title: z.string().min(1).max(120),
    // Markdown, capped. It is rendered by the same escaping path as the built-in
    // docs, so it is text — but it is still a body of prose typed by a human, and
    // an unbounded one would be a body of prose nobody can finish reading.
    body: z.string().max(60_000),
    hidden: z.boolean().optional(),
    order: z.number().int().min(0).max(10_000).optional(),
  })
  .strict();

const SiteIconSchema = z
  .object({
    id: z.string().min(1).max(80).regex(/^[A-Za-z0-9_-]+$/, "图标标识只能包含字母、数字、下划线和短横线"),
    kind: z.enum(["app", "favicon"]),
    type: z.enum([
      "image/svg+xml",
      "image/png",
      "image/x-icon",
      "image/vnd.microsoft.icon",
      "image/jpeg",
      "image/webp",
      "image/gif",
    ]),
    // A data URL, base64-encoded. The cap keeps one row from growing past a
    // few hundred kilobytes; the regex is what makes serving it as an image
    // safe rather than trusting an arbitrary string.
    data: z
      .string()
      .min(1)
      .max(400_000)
      .regex(
        /^data:image\/(?:svg\+xml|png|x-icon|vnd\.microsoft\.icon|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/,
        "图标必须是 base64 编码的 SVG、PNG、ICO、JPEG、WebP 或 GIF",
      ),
    sizes: z.string().max(64).optional(),
    label: z.string().max(120).optional(),
    priority: z.number().int().min(0).max(10_000),
  })
  .strict();

export const AdminSettingsUpdateSchema = z
  .object({
    publicUrl: z.union([z.string().url(), z.literal("")]).optional(),
    consoleUrl: z.union([z.string().url(), z.literal("")]).optional(),
    siteName: z.string().max(120).optional(),
    siteDescription: z.string().max(500).optional(),
    supportContact: z.string().max(500).optional(),
    publicCatalog: z.boolean().optional(),
    siteIcons: z.array(SiteIconSchema).max(16).optional(),
    modelNotes: z.record(z.string().min(1).max(200), AdminModelNoteSchema).optional(),
    // Capped as a whole as well as per page: the list is rendered into the
    // reader's navigation, and a hundred entries there is a hundred entries
    // nobody scrolls past.
    docPages: z.array(DocPageSchema).max(30).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // Two pages with one id would render two chapters at the same anchor, and
    // the second would silently never be reachable.
    const seen = new Set<string>();
    for (const [i, page] of (value.docPages ?? []).entries()) {
      if (seen.has(page.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["docPages", i, "id"],
          message: `页面标识「${page.id}」重复了`,
        });
      }
      seen.add(page.id);
    }
    const iconIds = new Set<string>();
    for (const [i, icon] of (value.siteIcons ?? []).entries()) {
      if (iconIds.has(icon.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["siteIcons", i, "id"],
          message: `图标标识「${icon.id}」重复了`,
        });
      }
      iconIds.add(icon.id);
    }
  });
