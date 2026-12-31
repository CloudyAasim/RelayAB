/**
 * POST /api/assistant/refresh-models
 *
 * Re-read this deployment's own model configuration and refresh the two
 * numbers only the vendor can state: context window and output cap.
 */
import { defineRoute, fail, ok } from "@/lib/http/api";
import { listProviders, updateProvider } from "@/lib/db/providers";
import { callUpstream, extractModelEntries } from "@/lib/providers/upstream";
import type { ModelEntryFacts } from "@/lib/providers/upstream";
import { routesOf, keyCarrierOfRoutes, modelListPathOf } from "@/lib/protocol/surface-routes";

export const dynamic = "force-dynamic";

interface ProviderOutcome {
  providerId: string;
  name: string;
  ok: boolean;
  updated: number;
  seen: number;
  error?: string;
}

function applyFacts(config: Record<string, unknown>, fact: ModelEntryFacts): boolean {
  let changed = false;
  if (fact.contextLength !== undefined && config.contextLength !== fact.contextLength) {
    config.contextLength = fact.contextLength;
    changed = true;
  }
  if (fact.maxOutputTokens !== undefined && config.maxOutputTokens !== fact.maxOutputTokens) {
    config.maxOutputTokens = fact.maxOutputTokens;
    changed = true;
  }
  return changed;
}

export const POST = defineRoute({
  auth: "admin",
  handler: async ({ user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    if (me.role !== "admin") return fail("forbidden", "Admin required", 403);

    const providers = await listProviders();
    const outcomes: ProviderOutcome[] = [];

    for (const provider of providers) {
      if (!provider.enabled || !provider.baseUrl) continue;
      try {
        const routes = routesOf(provider);
        const entries = await callUpstream({
          baseUrl: provider.baseUrl,
          encryptedApiKey: provider.encryptedApiKey,
          path: modelListPathOf(routes),
          keyCarrier: keyCarrierOfRoutes(routes),
        });
        if (!entries.ok) {
          outcomes.push({
            providerId: provider.id,
            name: provider.name,
            ok: false,
            updated: 0,
            seen: 0,
            error: `HTTP ${entries.status}`,
          });
          continue;
        }

        const facts = extractModelEntries(entries.body);
        const byUpstreamId = new Map(facts.map((fact) => [fact.id, fact]));
        const configs = { ...(provider.modelConfigs ?? {}) };
        let updated = 0;
        let seen = 0;

        for (const [clientId, upstreamId] of Object.entries(provider.modelMapping ?? {})) {
          const fact = byUpstreamId.get(upstreamId) ?? byUpstreamId.get(clientId);
          if (!fact) continue;
          seen += 1;
          const current = configs[clientId] ?? {};
          const next = { ...current };
          if (applyFacts(next, fact)) {
            configs[clientId] = next;
            updated += 1;
          }
        }

        if (updated > 0) {
          await updateProvider(provider.id, { modelConfigs: configs });
        }
        outcomes.push({ providerId: provider.id, name: provider.name, ok: true, updated, seen });
      } catch (err) {
        outcomes.push({
          providerId: provider.id,
          name: provider.name,
          ok: false,
          updated: 0,
          seen: 0,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return ok({
      outcomes,
      updated: outcomes.reduce((total, outcome) => total + outcome.updated, 0),
      seen: outcomes.reduce((total, outcome) => total + outcome.seen, 0),
    });
  },
});