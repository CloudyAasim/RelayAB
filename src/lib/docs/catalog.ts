/**
 * src/lib/docs/catalog.ts
 *
 * The deployment's model catalogue, as the docs page shows it.
 *
 * One rule shapes the split here, and it is the whole point of the feature:
 *
 *   **Facts come from the gateway. Prose comes from the operator.**
 *
 * A model that exists, its context window, its price and which provider
 * serves it are read live from the provider tables on every request. They
 * cannot be typed into the docs, because a doc that disagrees with the
 * gateway is worse than no doc — a user reads a 1M context window there and
 * then gets a 400 from a 200k model.
 *
 * What an operator *can* set is everything around those numbers: a friendlier
 * display name, a note about when to pick the model, capability tags, and
 * whether to advertise it at all. That is the part no amount of querying the
 * database could ever produce, and the part a reader actually needs.
 */
import { listProviders, getModelCreditCost } from "@/lib/db/providers";
import { listMediaProviders } from "@/lib/db/media-providers";
import { listPlans } from "@/lib/db/plans";
import { providerFaces } from "@/lib/db/types";
import { listSearchProviders } from "@/lib/db/search-providers";
import { searchServices } from "@/lib/search/resolve";
import { isLocalPlan, localPlanTypeOf } from "@/lib/plans/types";
import { getSettings, type ModelNote } from "@/lib/db/settings";
import { siteNameFromSettings } from "@/lib/site";
import { isSpecMode, type MediaProvider } from "@/lib/media/spec";

export interface CatalogModel {
  /** The client-visible id, exactly as it goes on the wire. */
  id: string;
  kind: "chat" | "media";
  displayName: string;
  provider: string;
  /** Which surface serves it. Media rows name their capability instead. */
  capability: string | null;
  /** Chat only; null when the model is configured but has no declared window. */
  contextLength: number | null;
  maxOutputTokens: number | null;
  /** Credits per 1M tokens, in the same 0.001-credit unit as the rest of the app. */
  inputCost: number | null;
  outputCost: number | null;
  /**
   * Credits per 1M tokens served from the upstream's prompt cache, or null
   * when the rate was never set — which means the cache is charged the input
   * price and there is nothing cheaper to advertise.
   */
  cachedInputCost: number | null;
  /**
   * The thinking levels this model takes, as the vendor published them.
   *
   * Empty for most models, and empty is the honest answer: a vendor publishes
   * levels only for models that think. Carried so the assistant's picker can
   * offer this model's own words instead of a list of four that is wrong for
   * most of them — and a model with none still takes something typed.
   */
  reasoningLevels: string[];
  /**
   * Whether the model acts on `reasoning_effort`, or null when nobody has said.
   *
   * Three states on purpose, because the empty `reasoningLevels` above collapses
   * two of them: "we have not written the levels down yet" and "this model has
   * none, the vendor ignores the parameter" both read as an empty list, and only
   * the second deserves a control that is switched off. `null` keeps the unknown
   * case open; `false` is a claim somebody made about the vendor.
   */
  reasoningEffortSupported: boolean | null;
  /** Whether the model acts on the thinking switch. Null = never declared. */
  thinkingSwitchSupported: boolean | null;
  /**
   * Credits per 1M tokens charged for writing a prompt into the upstream cache,
   * under the same rule as `cachedInputCost`: null means the write is charged the
   * input price and there is no separate number worth showing.
   */
  cacheWriteCost: number | null;
  /** Protocol faces this model is reachable through. */
  faces: string[];
  tags: string[];
  note: string | null;
  /** Operator-configured extras, passed through from the spec's `metadata`. */
  meta: Record<string, unknown>;
  /**
   * The provider that serves this model, in more than its name.
   *
   * A reader picking between two models cannot tell them apart by provider
   * name, which is often the same string twice — `MiniMax` serves the chat
   * models and the media ones, and neither says which base URL, which face, or
   * which of the two is even reachable.
   */
  source: {
    name: string;
    kind: "chat" | "media";
    baseUrl: string | null;
    priority: number | null;
    enabled: boolean;
    /** Chat only: which upstream format the provider speaks. */
    upstreamFormat: string | null;
    /** Media only: the endpoint path the spec posts to. */
    endpoint: string | null;
  };
  /** Media only: the upstream model name, which is rarely the client id. */
  upstreamId: string | null;
  /** Chat only: the display label an operator set for this model. */
  displayLabel: string | null;
  /**
   * Set when this row is a local plan ("其它服务商") model rather than a
   * provider mapping. Consumers that scope by account use it to apply
   * `allowedPlans` instead of the provider model whitelist.
   */
  planId?: string;
}

export interface ModelCatalog {
  models: CatalogModel[];
  chatCount: number;
  mediaCount: number;
  providers: Array<{
    name: string;
    kind: "chat" | "media";
    baseUrl: string | null;
    enabled: boolean;
    modelCount: number;
  }>;
  /** Search services the reader may name on /v1/search. */
  searchServices: Array<{
    id: string;
    name: string;
    kind: string;
    creditsPerCall: number;
  }>;
  /** Local plans ("其它服务商") the reader may use, shown separately from chat. */
  otherProviders: Array<{
    id: string;
    name: string;
    localModel: string;
    localType: string;
  }>;
  /** Subscription plans the reader may use; presence only, never bundled models. */
  plans: Array<{
    id: string;
    name: string;
    kind: string;
  }>;
  site: {
    name: string;
    description: string;
    supportContact: string;
  };
}

function specFor(provider: MediaProvider, modelId: string) {
  return (
    provider.specs.find((s) => s.models?.includes(modelId)) ??
    provider.specs.find((s) => !s.models || s.models.length === 0) ??
    provider.specs[0]
  );
}

/**
 * Build the catalogue.
 *
 * Read live on every call. A cached catalogue is exactly the failure this
 * feature exists to prevent: an operator adds a model at 10:00 and the docs
 * still say it is not available at 11:00.
 *
 * `visible` narrows the catalogue to what one credential may call. A model the
 * caller cannot invoke must not appear by name here, because every consumer of
 * this list is presenting it as "what you can call": a name the proxy then
 * refuses turns the list into a lie. Left out, the catalogue is the whole
 * deployment — the anonymous public docs and the admin settings page ask for
 * exactly that.
 */
export async function buildModelCatalog(
  options: {
    visible?: (modelId: string) => boolean;
    /**
     * Local plans ("其它服务商") the caller may use. Omitted means the whole
     * deployment (public docs / admin settings); an array scopes the list to
     * those plan ids, which is how a signed-in caller's `allowedPlans` is
     * applied without running the provider model whitelist over it.
     */
    allowedPlanIds?: readonly string[];
    /**
     * Search services the caller may use (`allowedSearchProviders`): null or
     * omitted means unrestricted, an array narrows to those service ids.
     */
    allowedSearchProviders?: readonly string[] | null;
  } = {},
): Promise<ModelCatalog> {
  const visible = options.visible;
  const allowedPlanIds = options.allowedPlanIds;
  const [providers, mediaProviders, settings, plans, searchRows] = await Promise.all([
    listProviders(),
    listMediaProviders(),
    getSettings(),
    listPlans({ enabledOnly: true }),
    listSearchProviders(),
  ]);
  const notes = settings.modelNotes ?? {};
  const searchRowsByServiceId = new Map(searchRows.map((row) => [row.serviceId, row]));
  const searchServiceRows = searchServices(
    searchRows,
    options.allowedSearchProviders ?? null,
  ).map((service) => ({
    id: service.id,
    name: service.name,
    kind: service.kind,
    creditsPerCall: searchRowsByServiceId.get(service.id)?.creditsPerCall ?? 1,
  }));

  const applyNote = (id: string, fallback: string): Pick<CatalogModel, "displayName" | "note" | "tags"> => {
    const n: ModelNote = notes[id] ?? {};
    return {
      displayName: n.displayName?.trim() || fallback,
      note: n.note?.trim() || null,
      tags: (n.tags ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 8),
    };
  };

  const isHidden = (id: string): boolean => notes[id]?.hidden === true;

  const models: CatalogModel[] = [];
  /**
   * How many models each provider contributed **to this build**. Only consulted
   * when `visible` is set — an unfiltered catalogue's provider counts are the
   * configured totals (`modelCount` there includes models hidden from the
   * docs), and changing that would change the admin page's numbers.
   */
  const contributed = new Map<string, number>();
  const count = (kind: "chat" | "media", providerId: string): void => {
    const id = `${kind}:${providerId}`;
    contributed.set(id, (contributed.get(id) ?? 0) + 1);
  };

  for (const provider of providers) {
    const faces = providerFaces(provider);
    /**
     * The protocol the vendor actually speaks.
     *
     * A row created for Anthropic stores `upstreamFormat: "responses"` — the
     * OpenAI face's dialect — while its upstream answers in Anthropic's shape.
     * Printing the stored value there told the reader "this model speaks
     * Responses" about a model that cannot.
     */
    const nativeAnthropic =
      provider.kind === "anthropic" || provider.upstreamFormat === "anthropic";
    const faceNames: string[] = [
      ...(faces.openai ? ["openai"] : []),
      ...(faces.anthropic ? ["anthropic"] : []),
    ];
    // A provider with every face off serves nothing, so listing its models
    // would advertise something that cannot be called.
    if (!provider.enabled || faceNames.length === 0) continue;

    for (const clientId of Object.keys(provider.modelMapping)) {
      if (isHidden(clientId)) continue;
      if (visible && !visible(clientId)) continue;
      const cfg = provider.modelConfigs?.[clientId];
      const note = applyNote(clientId, clientId);
      // Read the raw config rather than `getModelContextLength()`, which
      // answers 128_000 for a model that has *declared* nothing. The docs must
      // be able to say "not configured" — printing a guessed window as a fact
      // is precisely the failure this page exists to prevent.
      const cost = cfg ? getModelCreditCost(provider, clientId) : null;
      models.push({
        id: clientId,
        kind: "chat",
        provider: provider.name,
        capability: null,
        contextLength: cfg?.contextLength ?? null,
        maxOutputTokens: cfg?.maxOutputTokens ?? null,
        reasoningLevels: cfg?.reasoningLevels ?? [],
        // The stored state, all three of it. This used to read `=== false ?
        // false : null`, which was true to itself for as long as nobody had
        // reason to write `true` — but `true` is a real answer, and folding it
        // into "nobody said" is how a model with a working switch came to be
        // described as having no switch at all.
        reasoningEffortSupported: cfg?.reasoningEffortSupported ?? null,
        thinkingSwitchSupported: cfg?.thinkingSwitchSupported ?? null,
        inputCost: cost ? cost.inputCost : null,
        outputCost: cost ? cost.outputCost : null,
        // Resolved, not raw: unset means "the input price", and the reader
        // needs to know whether there is a cheaper number to show, not
        // whether the field happened to be blank.
        cachedInputCost:
          cost && cost.cachedInputCost !== undefined && cost.cachedInputCost !== cost.inputCost
            ? cost.cachedInputCost
            : null,
        // Same rule, and it needs saying because the two are charged differently
        // by most vendors: a read is usually a tenth of the input price, a write
        // is usually a premium on it. Collapsing them would understate the write.
        cacheWriteCost:
          cost && cost.cacheWriteCost !== undefined && cost.cacheWriteCost !== cost.inputCost
            ? cost.cacheWriteCost
            : null,
        faces: faceNames,
        ...note,
        meta: {},
        source: {
          name: provider.name,
          kind: "chat",
          baseUrl: provider.baseUrl ?? null,
          priority: provider.priority,
          enabled: provider.enabled,
          upstreamFormat: nativeAnthropic ? "anthropic" : provider.upstreamFormat,
          endpoint: null,
        },
        // Chat models are their own upstream name unless a mapping says
        // otherwise, so the client id is the honest answer and the mapped one
        // is the useful one.
        upstreamId: provider.modelMapping[clientId] ?? null,
        displayLabel: cfg?.displayName?.trim() || null,
      });
      count("chat", provider.id);
    }
  }

  for (const provider of mediaProviders) {
    if (!provider.enabled) continue;
    // A passthrough provider is reachable through /v1/raw, not through the
    // OpenAI-shaped media routes, so it does not belong in this catalogue.
    if (!isSpecMode(provider.mode)) continue;
    for (const [clientId, model] of Object.entries(provider.models)) {
      if (model.enabled === false) continue;
      if (isHidden(clientId)) continue;
      if (visible && !visible(clientId)) continue;
      const spec = specFor(provider, clientId);
      const note = applyNote(clientId, clientId);
      models.push({
        id: clientId,
        kind: "media",
        provider: provider.name,
        capability: spec?.capability ?? null,
        // Media endpoints have no token window; the interesting parameters are
        // the ones the spec advertises (sizes, modes, max_n).
        contextLength: null,
        maxOutputTokens: null,
        cachedInputCost: null,
        cacheWriteCost: null,
        reasoningLevels: [],
        // Not "unknown" here: a media endpoint does not take a token parameter at
        // all, so nothing would work whatever were typed. Declared rather than
        // left open, because the alternative is a free-text field for a
        // parameter this surface has never had.
        reasoningEffortSupported: false,
        // A media endpoint has no token parameters at all, so nothing typed into
        // either of these would ever reach one. Declared rather than left open.
        thinkingSwitchSupported: false,
        inputCost:
          typeof (model as { pricePerItem?: unknown }).pricePerItem === "number"
            ? (model as { pricePerItem: number }).pricePerItem
            : null,
        outputCost: null,
        faces: spec ? [spec.capability] : [],
        ...note,
        meta: (spec?.metadata ?? {}) as Record<string, unknown>,
        source: {
          name: provider.name,
          kind: "media",
          baseUrl: provider.baseUrl ?? null,
          priority: provider.priority,
          enabled: provider.enabled,
          upstreamFormat: null,
          // The path the spec posts to. For a reader choosing between two
          // providers this is the difference between "same vendor" and "one
          // speaks /v1/image_generation, the other something else".
          endpoint: spec?.transport?.path ?? null,
        },
        upstreamId: (model as { upstreamId?: string }).upstreamId ?? null,
        displayLabel: null,
      });
      count("media", provider.id);
    }
  }

  // Plans ("其它服务商" local plans and subscription plans): gated by
  // `allowedPlanIds`, not by the provider model whitelist, because the account
  // holder reaches them through the plan grant.
  const otherProviders: ModelCatalog["otherProviders"] = [];
  const planRows: ModelCatalog["plans"] = [];
  for (const plan of plans) {
    if (allowedPlanIds !== undefined && !allowedPlanIds.includes(plan.id)) continue;
    if (!isLocalPlan(plan)) {
      if (plan.enabled) planRows.push({ id: plan.id, name: plan.name, kind: plan.kind });
      continue;
    }
    if (!plan.enabled || !plan.localModel) continue;
    otherProviders.push({
      id: plan.id,
      name: plan.name,
      localModel: plan.localModel,
      localType: localPlanTypeOf(plan.localType),
    });
    if (isHidden(plan.localModel)) continue;
    const note = applyNote(plan.localModel, plan.localModel);
    models.push({
      id: plan.localModel,
      kind: "chat",
      provider: plan.name,
      capability: null,
      contextLength: null,
      maxOutputTokens: null,
      inputCost: null,
      outputCost: null,
      cachedInputCost: null,
      cacheWriteCost: null,
      reasoningLevels: [],
      reasoningEffortSupported: null,
      thinkingSwitchSupported: null,
      faces: ["openai", "anthropic"],
      ...note,
      meta: {},
      source: {
        name: plan.name,
        kind: "chat",
        baseUrl: null,
        priority: plan.priority ?? null,
        enabled: plan.enabled,
        upstreamFormat: null,
        endpoint: null,
      },
      upstreamId: null,
      displayLabel: null,
      planId: plan.id,
    });
  }

  // Newest and longest-context first, so the page opens on what matters.
  models.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "chat" ? -1 : 1;
    const byContext = (b.contextLength ?? 0) - (a.contextLength ?? 0);
    if (byContext !== 0) return byContext;
    return a.id.localeCompare(b.id);
  });

  /**
   * A provider row, or null when a filtered build left it with nothing to show.
   *
   * Without `visible` the count is the configured total, hidden models included:
   * that is the admin page's number, and it answers "how many models did I
   * configure". With `visible` it has to answer the reader's question instead —
   * "how many of these can I call" — so it is the number this build actually
   * emitted, and a provider that emitted none cannot stay on screen claiming
   * zero, because its name is itself a hint about what the deployment serves.
   */
  const providerRow = (
    id: string,
    name: string,
    kind: "chat" | "media",
    baseUrl: string | null,
    enabled: boolean,
    configured: number,
  ): ModelCatalog["providers"][number] | null => {
    const modelCount = visible ? (contributed.get(`${kind}:${id}`) ?? 0) : configured;
    if (visible && modelCount === 0) return null;
    return { name, kind, baseUrl, enabled, modelCount };
  };

  return {
    models,
    chatCount: models.filter((m) => m.kind === "chat").length,
    mediaCount: models.filter((m) => m.kind === "media").length,
    providers: [
      ...providers.map((p) =>
        // The kind is what lets the docs list "MiniMax" twice — once for the
        // chat models, once for the media ones. Merged, they are two different
        // things behind one name, and a reader cannot tell which serves what.
        providerRow(
          p.id,
          p.name,
          "chat",
          p.baseUrl ?? null,
          p.enabled,
          Object.keys(p.modelMapping ?? {}).length,
        ),
      ),
      ...mediaProviders.map((p) =>
        providerRow(p.id, p.name, "media", p.baseUrl ?? null, p.enabled, Object.keys(p.models ?? {}).length),
      ),
    ].filter((row): row is ModelCatalog["providers"][number] => row !== null),
    searchServices: searchServiceRows,
    otherProviders,
    plans: planRows,
    site: {
      name: siteNameFromSettings(settings),
      description: settings.siteDescription?.trim() || "",
      supportContact: settings.supportContact?.trim() || "",
    },
  };
}
