/**
 * POST /api/admin/model-config
 *
 *   Body: { models?: [...], notes?: Record<clientId, ModelNote> }
 *
 * Writes the per-model configuration of the documentation page straight into
 * the provider records, plus the documentation note.
 *
 * **Merge, never replace.** A page that sent a whole `modelConfigs` record
 * would delete every model added on the providers page between the operator
 * loading this one and pressing save. So each entry is applied to the one model
 * it names, and a key nobody mentioned is left exactly as it was.
 */
import { ModelConfigBodySchema, ModelEntrySchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { getProviderById, updateProvider } from "@/lib/db/providers";
import { getSettings, updateSettings } from "@/lib/db/settings";

export { ModelEntrySchema };

export const dynamic = "force-dynamic";

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const data = await readBody(req, ModelConfigBodySchema, {
      badJsonMessage: "Invalid JSON",
      badRequestMessage: (error) => error.issues[0]?.message ?? "参数不合法",
    });

    const { models = [], notes } = data;

    // Grouped so a provider with nine models is one read and one write, and so a
    // model nobody here mentions keeps whatever it had.
    const byProvider = new Map<string, typeof models>();
    for (const entry of models) {
      const bucket = byProvider.get(entry.providerId);
      if (bucket) bucket.push(entry);
      else byProvider.set(entry.providerId, [entry]);
    }

    const problems: string[] = [];

    for (const [providerId, entries] of byProvider) {
      const provider = await getProviderById(providerId);
      if (!provider) {
        problems.push(`找不到服务商 ${providerId}`);
        continue;
      }
      const configs = { ...(provider.modelConfigs ?? {}) };
      for (const { providerId: _p, ...entry } of entries) {
        const existing = configs[entry.clientId];
        configs[entry.clientId] = {
          // A mapping-only provider has no config behind the id; a save creates
          // one rather than dropping the model on the floor.
          upstreamId: entry.upstreamId,
          clientId: entry.clientId,
          ...(entry.displayName !== undefined ? { displayName: entry.displayName } : {}),
          contextLength: entry.contextLength ?? existing?.contextLength ?? 128000,
          maxOutputTokens: entry.maxOutputTokens ?? existing?.maxOutputTokens ?? 8192,
          reasoningLevels: entry.reasoningLevels ?? existing?.reasoningLevels ?? [],
          reasoningEffortSupported:
            entry.reasoningEffortSupported ?? existing?.reasoningEffortSupported ?? true,
          thinkingSwitchSupported:
            entry.thinkingSwitchSupported ?? existing?.thinkingSwitchSupported ?? true,
          purpose: entry.purpose ?? existing?.purpose ?? "chat",
          inputCost: entry.inputCost ?? existing?.inputCost ?? 0,
          outputCost: entry.outputCost ?? existing?.outputCost ?? 0,
          enabled: entry.enabled ?? existing?.enabled ?? true,
          ...(entry.cachedInputCost === null
            ? {}
            : entry.cachedInputCost !== undefined
              ? { cachedInputCost: entry.cachedInputCost }
              : existing?.cachedInputCost !== undefined
                ? { cachedInputCost: existing.cachedInputCost }
                : {}),
          ...(entry.cacheWriteCost === null
            ? {}
            : entry.cacheWriteCost !== undefined
              ? { cacheWriteCost: entry.cacheWriteCost }
              : existing?.cacheWriteCost !== undefined
                ? { cacheWriteCost: existing.cacheWriteCost }
                : {}),
        };
        // `null` asked for the key to go. JSON.stringify drops `undefined`, so
        // it has to be deleted explicitly or the old price survives the save.
        if (entry.cachedInputCost === null) delete configs[entry.clientId].cachedInputCost;
        if (entry.cacheWriteCost === null) delete configs[entry.clientId].cacheWriteCost;
      }
      await updateProvider(providerId, { modelConfigs: configs });
    }

    if (notes !== undefined) {
      const { modelNotes } = await getSettings();
      const merged = { ...(modelNotes ?? {}) };
      for (const [clientId, note] of Object.entries(notes)) {
        if (Object.keys(note).length === 0) delete merged[clientId];
        else merged[clientId] = note;
      }
      await updateSettings({ modelNotes: merged });
    }

    if (problems.length) {
      return fail("not_found", problems.join("；"), 404);
    }

    return ok({ models: models.length, notes: notes ? Object.keys(notes).length : 0 });
  },
});
