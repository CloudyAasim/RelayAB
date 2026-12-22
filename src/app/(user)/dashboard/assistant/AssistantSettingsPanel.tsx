"use client";

/**
 * app/(user)/dashboard/assistant/AssistantSettingsPanel.tsx
 *
 * The assistant's configuration, in one form.
 *
 * **Why this is one form and not a switch plus two panels.** It used to be a
 * mode switch in the chat, a model dropdown beside it, and a settings form that
 * was only rendered on the key path — three controls for two settings, two of
 * them never saved, and the account path with no way to configure it at all.
 * Every one of them is here now: pick how the assistant is paid for, say which
 * model answers, say what that model's parameters are, and it survives a
 * refresh because the server stores it.
 *
 * **Narrow by design.** This lives in a 384px drawer. The parameter group used
 * to be a four-column grid, which at this width is four ~80px inputs with their
 * labels wrapping onto three lines each. It is two columns here, and the wire
 * name of each parameter sits under its Chinese name rather than beside it, so
 * the reader gets a consistent language and still learns what to look for in
 * their vendor's documentation.
 */
import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { ChevronDown } from "lucide-react";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { InfoHint } from "@/components/ui/InfoHint";
import { MarkdownText } from "@/components/i18n/MarkdownText";
import { ModelCombobox } from "./ModelCombobox";
import { Select } from "@/components/ui/Select";
import { EndpointLine } from "@/components/ui/EndpointLine";
import { cn } from "@/lib/utils";
import {
  MediaProvidersEditor,
  defaultGatewayMediaProviderDraft,
  mediaProvidersPayload,
  syncAutoMediaProviders,
  type GatewayMediaModelOption,
  type MediaProviderDraft,
} from "./AssistantMediaSettings";
import { CredentialNotice } from "./AssistantCredentialNotice";
import {
  RealtimeSettingsFields,
  realtimePayload,
  type RealtimeDraft,
} from "./AssistantRealtimeSettings";
import type { AssistantMediaProviderPublic } from "@/lib/assistant/media-config";
import type { AssistantRealtimePublic } from "@/lib/assistant/realtime-config";
import {
  ASSISTANT_REASONING_SUGGESTIONS,
  type AssistantCredentialMode,
  type AssistantReasoningEffort,
  type AssistantThinkingType,
} from "@/lib/assistant/config";
import { useCredentialStore } from "@/lib/assistant/credential-store";

const CUSTOM_EFFORT = "__custom_effort__";

/** What the refresh endpoint answers, and what the error shape is. */
type RefreshResponse =
  | {
      ok: boolean;
      data?: {
        updated: number;
        seen?: number;
        outcomes: Array<{
          name: string;
          ok: boolean;
          updated: number;
          seen?: number;
          error?: string;
        }>;
      };
      error?: { code?: string; message?: string };
    }
  | null;

/**
 * Empty box → null ("do not send"), and never NaN.
 *
 * `Number("")` is 0, which here would be a temperature of zero — a real and
 * very different setting from "unset". Every one of these four treats a blank
 * as an instruction, not as a value.
 */
function blankToNull(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

export interface AssistantModelFacts {
  contextLength: number | null;
  maxOutputTokens: number | null;
  /** The thinking levels this model's vendor publishes. Empty = said nothing. */
  reasoningLevels: string[];
  /**
   * Whether this model acts on `reasoning_effort`, or null when nobody has said.
   *
   * Null leaves the control live with a free-text field, because an empty
   * `reasoningLevels` is genuinely ambiguous. `false` is a declaration that the
   * vendor ignores the parameter, and a live picker in that case is a control
   * that takes a value, stores it, and does nothing.
   */
  reasoningEffortSupported?: boolean | null;
  /** Whether the model obeys a request to stop thinking. Null = never declared. */
  thinkingSwitchSupported?: boolean | null;
}

export interface AssistantSettingsView {
  baseUrl: string;
  model: string;
  accountModel: string | null;
  credentialMode: AssistantCredentialMode | null;
  hasApiKey: boolean;
  /** The model's own parameters. `null` is "not configured" and is sent as such. */
  contextLength?: number | null;
  maxOutputTokens?: number | null;
  temperature?: number | null;
  topP?: number | null;
  reasoningEffort?: AssistantReasoningEffort | null;
  /**
   * Whether the model thinks. Separate from the level because the vendor keeps
   * them in different parameters, and a form with only the level cannot express
   * "do not think" at all.
   */
  thinkingType?: AssistantThinkingType | null;
  /** Extra system instructions appended after the built-in prompt. */
  systemPrompt?: string | null;
  /** Extra headers sent to the user's own upstream. */
  extraHeaders?: Record<string, string>;
  /** Free-form fields merged into every Chat Completions request body. */
  extraParams?: Record<string, unknown>;
  /** New conversations start with search on/off. Null means the default. */
  webSearchDefault?: boolean | null;
  /** Results per search; null means six. */
  webSearchLimit?: number | null;
  /**
   * The user's own search service, as one complete endpoint URL.
   *
   * Their own address, so it is theirs to see — and it is not the
   * deployment's business.
   */
  searchBaseUrl?: string | null;
  /**
   * Which search backend the assistant uses, as stored.
   *
   * Null is the automatic rule (own service when there is an address, the
   * deployment's otherwise) — every row written before the choice existed is in
   * that state.
   */
  searchSource?: "deployment" | "own" | null;
  /**
   * Which of the deployment's search services, by its client-visible name.
   *
   * Null is "the one the deployment serves by default".
   */
  searchServiceId?: string | null;
  /** Whether a key is stored for it. The key itself is never echoed back. */
  hasSearchApiKey?: boolean;
  /** Per-user media providers configured in the assistant settings. */
  mediaProviders?: AssistantMediaProviderPublic[];
  /** Per-user Realtime configuration for the assistant's voice mode. */
  realtime?: AssistantRealtimePublic | null;
}

function mediaDraftsFromPublic(
  providers: AssistantMediaProviderPublic[] | undefined,
  gatewayName: string,
  gatewayMediaModels: readonly GatewayMediaModelOption[],
): MediaProviderDraft[] {
  const list = providers && providers.length > 0 ? providers : null;
  const drafts: MediaProviderDraft[] = list
    ? list.map((provider) => ({
        id: provider.id,
        name: provider.name,
        authMode: provider.authMode ?? "key",
        autoSelectAll: provider.autoSelectAll ?? false,
        templateId: provider.templateId,
        baseUrl: provider.baseUrl,
        apiKey: "",
        hasApiKey: provider.hasApiKey,
        models: provider.models.map((model) => ({ ...model })),
      }))
    : [defaultGatewayMediaProviderDraft(gatewayName, gatewayMediaModels)];
  return syncAutoMediaProviders(drafts, gatewayMediaModels);
}

function realtimeDraftFromPublic(config: AssistantRealtimePublic | null | undefined): RealtimeDraft {
  return {
    enabled: config?.enabled ?? false,
    mode: config?.mode ?? "account",
    baseUrl: config?.baseUrl ?? "",
    apiKey: "",
    hasApiKey: config?.hasApiKey ?? false,
    model: config?.model ?? "",
    voice: config?.voice ?? "",
  };
}

export interface WebSearchSettings {
  /** The deployment can search: the feature is on and a backend exists. */
  available: boolean;
  defaultOn: boolean;
  limit: number;
  maxResults: number;
  /**
   * The deployment's backend name.
   *
   * Administrators only: it is an operator's own row name, and a regular
   * user has no business knowing which vendor the operator buys search from.
   */
  backendName: string | null;
  backendSource: "db" | "env" | "user" | null;
  /** The user's own search service, as one complete endpoint URL. */
  ownBaseUrl: string | null;
  /** Whether a key is stored for the user's own service. */
  ownHasKey: boolean;
  /**
   * Whether the user's own service is the one the assistant searches with.
   *
   * The server's answer, not the form's: the rule is "own when the source says
   * so, otherwise own when there is an address", and a form that re-derived it
   * could disagree with the assistant about which one is live.
   */
  ownInUse: boolean;
  /**
   * The deployment's search services, by their client-visible name.
   *
   * Empty for a deployment that has only one: there is nothing to choose
   * between, and a picker with one entry is a question nobody asked.
   *
   * The names are public — they are in the published catalogue at
   * `GET /v1/search/services`, the way the model names are in `/v1/models` —
   * so this is not the operator's setup being shown to a stranger, it is the
   * catalogue being read from the form.
   */
  services: Array<{ id: string; name: string; kind: string }>;
  /**
   * The service the operator marked as the deployment's default.
   *
   * By its client-visible name, because that is what a client would name. Null
   * when nobody marked one — and then the deployment answers with the only
   * service it has, or refuses when it has several.
   *
   * The panel needs it to say which service is actually in effect for an
   * account that has not chosen one: the search is answered by the default,
   * and a panel that claimed otherwise would be wrong.
   */
  defaultServiceId: string | null;
}

type SettingsGroupKey = "text" | "media" | "realtime" | "search";

/**
 * One folded group of the settings form. The body stays mounted while closed
 * so form state and server-rendered fields survive a collapse.
 */
function SettingsGroup({
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  title: string;
  summary?: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const contentId = useId();
  return (
    <section className="rounded-md border border-border">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={contentId}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-muted/40"
      >
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
            !open && "-rotate-90",
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-foreground">{title}</span>
          {summary ? (
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">{summary}</span>
          ) : null}
        </span>
      </button>
      <div
        id={contentId}
        hidden={!open}
        className="space-y-3 border-t border-border p-3"
      >
        {children}
      </div>
    </section>
  );
}

export function AssistantSettingsPanel({
  initial,
  suggestedModels = [],
  accountModels = [],
  accountFacts = {},
  publicUrl = "",
  gatewayName = "",
  gatewayMediaModels = [],
  webSearch = {
    available: false,
    defaultOn: true,
    limit: 6,
    maxResults: 8,
    backendName: null,
    backendSource: null,
    ownBaseUrl: null,
    ownHasKey: false,
    ownInUse: false,
    services: [],
    defaultServiceId: null,
  },
}: {
  initial: AssistantSettingsView | null;
  /** Admins additionally see where the backend comes from and how to manage it. */
  webSearch?: WebSearchSettings;
  /**
   * Models to offer on the key path before anything is probed.
   *
   * Without these the field has a datalist and no entries, which looks exactly
   * like no dropdown at all. The probe's own list replaces them when it runs —
   * it is the authoritative answer for this key, these are only a starting
   * list.
   */
  suggestedModels?: string[];
  /** This deployment's own chat models: the only choices on the account path. */
  accountModels?: string[];
  /**
   * What this deployment has configured for each of its own models.
   *
   * The account path runs on models whose window and output cap are already
   * known — the operator typed them into the provider table when they added the
   * model. Asking the user to type the same two numbers again is the form
   * treating a fact it has as a blank.
   */
  accountFacts?: Record<string, AssistantModelFacts>;
  /** This deployment's own base URL, for the 服务密钥 path. */
  publicUrl?: string;
  /** The gateway's configured display name, used when a media provider calls it. */
  gatewayName?: string;
  /** Media models the deployment currently serves, for gateway media providers. */
  gatewayMediaModels?: GatewayMediaModelOption[];
}) {
  const t = useT();
  const router = useRouter();

  /**
   * Whether the account path can actually spend anything.
   *
   * Read from the same store the settings screen writes, so the two cannot
   * disagree about whether the switch is on. The state arrives after mount, so
   * "not loaded yet" is its own answer and says so rather than flashing a
   * warning at somebody whose credential is fine.
   */
  const {
    data: credentialState,
    loaded: credentialLoaded,
    busy: credentialBusy,
    mutate: mutateCredential,
  } = useCredentialStore();
  const accountUsable = credentialState.created && credentialState.enabled;

  /**
   * Create or switch on the assistant credential from the wall itself.
   *
   * Creating one switches it on from the start on the server, so one press is
   * all a new account needs; the reader does not have to find the dashboard's
   * key row to finish setting up the assistant they are already configuring.
   */
  function activateCredential(action: "create" | "enable") {
    void mutateCredential(action).then((ok) => {
      if (ok) router.refresh();
    });
  }

  // The mode comes from the stored row, through the same rule the page and the
  // chat route use. No row at all means the account path, because that is the
  // one that needs nothing but a model.
  /**
   * Three ways to call, two ways to store them.
   *
   * 本账号 is the account path. 服务密钥 calls this deployment with a key it
   * issued; 其他服务商 calls a vendor directly. The last two are both the stored
   * `key` mode — the difference is only which address the key belongs to — so
   * the database does not grow a third value and the proxy keeps one rule.
   */
  const [mode, setMode] = useState<"account" | "gateway" | "other">(() =>
    initial?.credentialMode === "account"
      ? "account"
      : initial?.baseUrl && publicUrl && initial.baseUrl === publicUrl
        ? "gateway"
        : "other",
  );
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? "");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(initial?.model ?? "");
  const [accountModel, setAccountModel] = useState(initial?.accountModel ?? "");
  // Seeded from the stored row as `null`, never `0`: a blank box means "do not
  // send this", and a 0 would be a temperature somebody chose.
  const [contextLength, setContextLength] = useState<number | null>(initial?.contextLength ?? null);
  const [maxOutputTokens, setMaxOutputTokens] = useState<number | null>(initial?.maxOutputTokens ?? null);
  const [temperature, setTemperature] = useState<number | null>(initial?.temperature ?? null);
  const [topP, setTopP] = useState<number | null>(initial?.topP ?? null);
  const [reasoningEffort, setReasoningEffort] = useState<AssistantReasoningEffort | null>(
    initial?.reasoningEffort ?? null,
  );
  const [thinkingType, setThinkingType] = useState<AssistantThinkingType | null>(
    initial?.thinkingType ?? null,
  );
  const [systemPrompt, setSystemPrompt] = useState(initial?.systemPrompt ?? "");
  const [extraHeadersJson, setExtraHeadersJson] = useState(
    initial?.extraHeaders && Object.keys(initial.extraHeaders).length > 0
      ? JSON.stringify(initial.extraHeaders, null, 2)
      : "",
  );
  const [extraParamsJson, setExtraParamsJson] = useState(
    initial?.extraParams && Object.keys(initial.extraParams).length > 0
      ? JSON.stringify(initial.extraParams, null, 2)
      : "",
  );
  const [webSearchDefault, setWebSearchDefault] = useState<boolean>(
    initial?.webSearchDefault ?? webSearch.defaultOn,
  );
  const [webSearchLimit, setWebSearchLimit] = useState<number>(
    initial?.webSearchLimit ?? webSearch.limit,
  );
  /**
   * The user's own search service.
   *
   * A separate pair of boxes from the deployment's, because they are two
   * different things: the deployment's providers are the operator's, and this
   * one is the user's — their address, their key, their bill.
   */
  const [searchBaseUrl, setSearchBaseUrl] = useState<string>(
    initial?.searchBaseUrl ?? webSearch.ownBaseUrl ?? "",
  );
  const [searchApiKey, setSearchApiKey] = useState("");
  /** Whether the stored key is to be deleted rather than kept. */
  const [clearSearchKey, setClearSearchKey] = useState(false);
  /**
   * Which of the two the assistant searches with.
   *
   * The choice is explicit because "the address is filled in" is not an answer
   * a person can read on the page: a stored address with the deployment's
   * provider in use looks exactly like the opposite. And it is a choice worth
   * making, because a user's own service being down for a while should not
   * mean the assistant cannot search.
   */
  const [searchSource, setSearchSource] = useState<"deployment" | "own">(
    initial?.searchSource ?? (webSearch.ownInUse ? "own" : "deployment"),
  );
  /**
   * 本账号 / 服务密钥 / 其他服务商, derived from what is stored.
   *
   * 服务密钥 is the deployment's own /v1/search called with a key this
   * deployment issued: stored as `own` + the deployment URL, so the server
   * needs no third value and the proxy keeps one rule. A stored own address that
   * is not that endpoint is a vendor, which is the third option.
   */
  const serviceKeyUrl = publicUrl ? `${publicUrl.replace(/\/+$/, "")}/v1/search` : "";
  const searchMode: "account" | "serviceKey" | "other" =
    searchSource === "deployment"
      ? "account"
      : serviceKeyUrl && searchBaseUrl.trim() === serviceKeyUrl
        ? "serviceKey"
        : "other";
  /**
   * Which of the deployment's search services, when there is more than one.
   *
   * Empty means "the one the deployment serves by default" — the state every
   * account was in before the services could be named, and the one that
   * keeps working when the administrator changes which one is the default.
   */
  const [searchServiceId, setSearchServiceId] = useState<string>(
    initial?.searchServiceId ?? "",
  );
  /**
   * The service this account's assistant will search with: the one they chose,
   * the one the operator marked as the default, or the only one the deployment
   * offers.
   *
   * The default is the deployment's own answer to "which one runs when nobody
   * says" — a client that speaks the other search APIs has no field for it, so
   * the operator has to. It is only in effect for an account that has not
   * chosen one; a choice always wins.
   *
   * Null when there are several, none is chosen and the deployment has no
   * default — and then the search is refused by name rather than quietly going
   * somewhere, which is what the panel has to say.
   */
  const defaultService = webSearch.defaultServiceId
    ? webSearch.services.find((service) => service.id === webSearch.defaultServiceId) ?? null
    : null;
  /**
   * The default is marked but cannot answer.
   *
   * The operator can switch the marked service off afterwards, and then a
   * request that names no service is refused **by the default's name** — not
   * quietly answered by another one. So the panel must not say that some other
   * service is in effect: the truth is that the assistant's search will fail
   * until the account picks one.
   */
  const defaultBroken =
    Boolean(webSearch.defaultServiceId) &&
    !defaultService &&
    webSearch.services.length > 0;
  const effectiveService =
    webSearch.services.find((service) => service.id === searchServiceId) ??
    defaultService ??
    (webSearch.services.length === 1 ? webSearch.services[0] : null);
  const [searchProbe, setSearchProbe] = useState<{ ok: boolean; text: string } | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);
  const [mediaProviders, setMediaProviders] = useState<MediaProviderDraft[]>(() =>
    mediaDraftsFromPublic(initial?.mediaProviders, gatewayName, gatewayMediaModels),
  );
  const [realtime, setRealtime] = useState<RealtimeDraft>(() =>
    realtimeDraftFromPublic(initial?.realtime),
  );
  const [busy, setBusy] = useState<"probe" | "save" | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  /** Advanced request settings start folded; a validation failure opens them. */
  const [advancedOpen, setAdvancedOpen] = useState(false);
  /** The four top-level groups all start folded. */
  const [openGroups, setOpenGroups] = useState<Record<SettingsGroupKey, boolean>>({
    text: false,
    media: false,
    realtime: false,
    search: false,
  });
  function setGroupOpen(key: SettingsGroupKey, open: boolean) {
    setOpenGroups((current) => ({ ...current, [key]: open }));
  }
  function openGroup(key: SettingsGroupKey) {
    setOpenGroups((current) => ({ ...current, [key]: true }));
  }

  /**
   * What the upstream last said it serves, as suggestions for the model field.
   *
   * The probe was already fetching these and then dropping them on the floor
   * bar one: it set the field to the first id and kept nothing else, so a
   * vendor with twelve models gave the operator one choice and no way to see
   * the other eleven.
   */
  const [knownModels, setKnownModels] = useState<string[]>(suggestedModels);

  /**
   * Re-seed from the server after a save.
   *
   * Without this the form keeps whatever it last held, which is how a value the
   * server rejected or normalised stays on screen looking saved. `initial` is
   * only read when it is a genuinely different object, so typing is not fought
   * over by an effect.
   */
  const [seed, setSeed] = useState(initial);
  useEffect(() => {
    if (seed === initial) return;
    setSeed(initial);
    if (!initial) return;
    setMode(
      initial.credentialMode === "account"
        ? "account"
        : initial.baseUrl && publicUrl && initial.baseUrl === publicUrl
          ? "gateway"
          : "other",
    );
    setBaseUrl(initial.baseUrl ?? "");
    setModel(initial.model ?? "");
    setAccountModel(initial.accountModel ?? "");
    setContextLength(initial.contextLength ?? null);
    setMaxOutputTokens(initial.maxOutputTokens ?? null);
    setTemperature(initial.temperature ?? null);
    setTopP(initial.topP ?? null);
    setSystemPrompt(initial.systemPrompt ?? "");
    setExtraHeadersJson(
      initial.extraHeaders && Object.keys(initial.extraHeaders).length > 0
        ? JSON.stringify(initial.extraHeaders, null, 2)
        : "",
    );
    setExtraParamsJson(
      initial.extraParams && Object.keys(initial.extraParams).length > 0
        ? JSON.stringify(initial.extraParams, null, 2)
        : "",
    );
    setWebSearchDefault(initial.webSearchDefault ?? webSearch.defaultOn);
    setWebSearchLimit(initial.webSearchLimit ?? webSearch.limit);
    setSearchBaseUrl(initial.searchBaseUrl ?? webSearch.ownBaseUrl ?? "");
    setMediaProviders(
      mediaDraftsFromPublic(initial.mediaProviders, gatewayName, gatewayMediaModels),
    );
    setRealtime(realtimeDraftFromPublic(initial.realtime));
    // `webSearch` is intentionally not a dependency: it is a server-rendered
    // fact, and re-seeding on every object identity would fight the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial, seed]);

  /**
   * Parse one of the advanced JSON boxes. An empty box is `{}`; anything that
   * is not a JSON object — or a header whose value could inject a line break —
   * is refused here, before a request goes out.
   */
  function parseAdvancedJson(
    raw: string,
    kind: "headers" | "params",
  ): { ok: true; value: Record<string, unknown> } | { ok: false; text: string } {
    if (!raw.trim()) return { ok: true, value: {} };
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ok: false, text: t("assistant.settings.jsonObjectInvalid") };
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false, text: t("assistant.settings.jsonObjectInvalid") };
    }
    const value = parsed as Record<string, unknown>;
    if (kind === "headers") {
      for (const [name, headerValue] of Object.entries(value)) {
        if (
          typeof headerValue !== "string" ||
          !/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(name) ||
          /[\r\n]/.test(headerValue)
        ) {
          return { ok: false, text: t("assistant.settings.jsonHeadersInvalid") };
        }
      }
    }
    return { ok: true, value };
  }

  /** Everything the form knows, in the shape the route takes. */
  function payload() {
    return {
      credentialMode: mode === "account" ? "account" : "key",
      baseUrl: mode === "gateway" ? publicUrl : baseUrl.trim(),
      model: model.trim(),
      accountModel: mode === "account" ? (accountModel.trim() || null) : null,
      // Omitted entirely when blank: the server keeps the stored key.
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      // Always sent, `null` included. Omitting a cleared box would leave the
      // stored value in place, so the form would look like it had forgotten
      // rather than cleared.
      contextLength,
      maxOutputTokens,
      temperature,
      topP,
      reasoningEffort,
      thinkingType,
      systemPrompt: systemPrompt.trim() || null,
      extraHeaders: (() => {
        const parsed = parseAdvancedJson(extraHeadersJson, "headers");
        return parsed.ok ? (parsed.value as Record<string, string>) : {};
      })(),
      extraParams: (() => {
        const parsed = parseAdvancedJson(extraParamsJson, "params");
        return parsed.ok ? parsed.value : {};
      })(),
      // Sent explicitly rather than omitted when unchanged: the form is the
      // place the choice is made, and an omitted field means "leave the stored
      // value", which would make unchecking the box a no-op.
      webSearchDefault,
      webSearchLimit,
      // The user's own search service. The address is sent explicitly, blank
      // included, because a cleared box has to mean "I have none" rather than
      // "leave whatever was there". The key is sent only when it was typed —
      // a blank box must not overwrite a stored key — and `null` is the
      // explicit "delete it", which a blank box cannot express.
      searchBaseUrl: searchSource === "deployment" ? null : searchBaseUrl.trim() || null,
      searchSource,
      // Which of the deployment's services, when the user picked one. Empty
      // means the deployment's default, so it is sent as null rather than
      // omitted — an omitted field means "leave the stored one", and clearing
      // the choice has to actually clear it.
      searchServiceId: searchServiceId.trim() || null,
      ...(searchApiKey.trim() ? { searchApiKey: searchApiKey.trim() } : {}),
      ...(clearSearchKey ? { searchApiKey: null } : {}),
      mediaProviders: mediaProvidersPayload(mediaProviders),
      realtime: realtimePayload(realtime),
    };
  }

  /**
   * Try the user's own search service, without saving it.
   *
   * The same reason the chat upstream has one: the difference between "this
   * works" and "this is what I typed" is one click, and finding out after
   * saving leaves a broken assistant behind.
   */
  async function probeSearch() {
    if (!searchBaseUrl.trim()) {
      setSearchProbe({ ok: false, text: t("assistant.settings.searchService.needsUrl") });
      return;
    }
    setSearchBusy(true);
    setSearchProbe(null);
    try {
      const res = await fetch("/api/assistant/search-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl: searchBaseUrl.trim(),
          ...(searchApiKey.trim() ? { apiKey: searchApiKey.trim() } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | {
            ok: boolean;
            data?: {
              results?: unknown[];
              latencyMs?: number;
              shapeOk?: boolean;
              itemCount?: number;
            };
            error?: { code?: string; message?: string };
          }
        | null;
      if (json?.ok) {
        /**
         * Three answers, not one.
         *
         * "Reachable" and "reachable, and the answer was a search result" are
         * different, and "reachable, and the answer was something else" is the
         * one that would otherwise look like a working service that found
         * nothing.
         */
        const shapeOk = json.data?.shapeOk !== false;
        const count = json.data?.itemCount ?? json.data?.results?.length ?? 0;
        setSearchProbe({
          ok: true,
          text: shapeOk
            ? count > 0
              ? t("assistant.settings.searchService.probeOk", {
                  n: count,
                  ms: json.data?.latencyMs ?? 0,
                })
              : t("assistant.settings.searchService.probeEmpty", { ms: json.data?.latencyMs ?? 0 })
            : t("assistant.settings.searchService.probeWrongShape"),
        });
      } else {
        // `search_failed` carries the upstream's own words, and they say why the
        // service refused — so they are the fallback rather than something a
        // key here could replace. Only the codes with a fixed sentence are
        // translated by `apiErrorMessage`.
        setSearchProbe({
          ok: false,
          text: apiErrorMessage(
            t,
            json?.error?.code,
            json?.error?.message ?? t("assistant.settings.searchService.probeFail"),
          ),
        });
      }
    } catch {
      setSearchProbe({ ok: false, text: t("common.networkError") });
    } finally {
      setSearchBusy(false);
    }
  }

  async function probe() {
    if (!baseUrl.trim() || !apiKey.trim()) {
      setMessage({ ok: false, text: t("assistant.settings.probeNeedsKey") });
      return;
    }
    const headers = parseAdvancedJson(extraHeadersJson, "headers");
    if (!headers.ok) {
      setAdvancedOpen(true);
      setMessage({ ok: false, text: headers.text });
      return;
    }
    setBusy("probe");
    setMessage(null);
    try {
      const res = await fetch("/api/assistant/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim(),
          ...(Object.keys(headers.value).length > 0 ? { extraHeaders: headers.value } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | { data?: { probe?: { ok: boolean; models: string[]; status: number; error?: string } } }
        | { error?: { code?: string; message?: string } }
        | null;

      const probe = (json as { data?: { probe?: { ok: boolean; models: string[]; status: number; error?: string } } })?.data?.probe;
      if (probe) {
        setMessage(
          probe.ok
            ? { ok: true, text: `${t("assistant.settings.probeOk")} (${probe.models.length})` }
            : { ok: false, text: `${t("assistant.settings.probeFail")} HTTP ${probe.status}: ${probe.error ?? ""}` },
        );
        if (probe.ok && probe.models.length > 0) {
          setKnownModels(probe.models);
          if (!model.trim()) setModel(probe.models[0]);
        }
      } else {
        // `probe.error` above is the upstream's answer by design; this branch is
        // the route refusing the request, which is ours to phrase.
        const failure = (json as { error?: { code?: string; message?: string } })?.error;
        setMessage({
          ok: false,
          text: apiErrorMessage(
            t,
            failure?.code,
            failure?.message ?? t("assistant.settings.probeFail"),
          ),
        });
      }
    } catch {
      setMessage({ ok: false, text: t("common.networkError") });
    } finally {
      setBusy(null);
    }
  }

  /**
   * Ask the deployment to re-read every enabled provider's model list.
   *
   * Per provider, not one verdict: a vendor that is down is a fact about that
   * vendor, and the others were still refreshed. Reporting only the successes
   * would leave somebody believing a stale list is a current one.
   */
  async function refreshModels() {
    setRefreshing(true);
    setRefreshNote(null);
    try {
      const res = await fetch("/api/assistant/refresh-models", { method: "POST" });
      const json = (await res.json().catch(() => null)) as RefreshResponse;
      if (!json?.ok) {
        setRefreshNote(
          apiErrorMessage(t, json?.error?.code, json?.error?.message ?? t("common.failed")),
        );
        return;
      }
      const { updated, seen, outcomes } = json.data ?? { updated: 0, seen: 0, outcomes: [] };
      const failed = outcomes.filter((o) => !o.ok);
      const names = failed
        .map((o) => t("assistant.settings.refreshFailedItem", { name: o.name, error: o.error ?? "—" }))
        .join(t("common.listSeparator"));
      setRefreshNote(
        failed.length > 0
          ? t("assistant.settings.refreshPartial", { n: updated, names })
          : (seen ?? 0) > 0
            ? t("assistant.settings.refreshDone", { n: updated })
            : t("assistant.settings.refreshNone"),
      );
      // The refreshed numbers are what the fields above should show, so the
      // server has to send them again rather than this form re-reading its own
      // state — which still holds what it was told an hour ago.
      router.refresh();
    } catch {
      setRefreshNote(t("common.networkError"));
    } finally {
      setRefreshing(false);
    }
  }

  async function save() {
    const headers = parseAdvancedJson(extraHeadersJson, "headers");
    if (!headers.ok) {
      openGroup("text");
      setAdvancedOpen(true);
      setMessage({ ok: false, text: headers.text });
      return;
    }
    const params = parseAdvancedJson(extraParamsJson, "params");
    if (!params.ok) {
      openGroup("text");
      setAdvancedOpen(true);
      setMessage({ ok: false, text: params.text });
      return;
    }
    setBusy("save");
    setMessage(null);
    try {
      const res = await fetch("/api/assistant/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload()),
      });
      const json = (await res.json().catch(() => null)) as
        | {
            ok: boolean;
            data?: { settings: AssistantSettingsView | null };
            error?: { code?: string; message?: string };
          }
        | null;
      if (json?.ok) {
        setMessage({ ok: true, text: t("assistant.settings.saved") });
        setApiKey("");
        // The key deletion was a one-off request, not a state: once it is
        // saved, the box is an empty box again.
        setClearSearchKey(false);
        // The server's own answer, not the form's: a value it normalised or a
        // field it filled in should be what the next render shows.
        setSeed(json.data?.settings ?? null);
        // The chat's model label and send button are rendered from the same row
        // on the server, so a refresh is what makes them move.
        router.refresh();
      } else {
        const code = json?.error?.code ?? "";
        if (code.includes("media")) openGroup("media");
        else if (code.includes("realtime")) openGroup("realtime");
        else if (code.includes("search")) openGroup("search");
        else openGroup("text");
        setMessage({
          ok: false,
          text: apiErrorMessage(t, json?.error?.code, json?.error?.message ?? t("common.failed")),
        });
      }
    } catch {
      setMessage({ ok: false, text: t("common.networkError") });
    } finally {
      setBusy(null);
    }
  }

  const missingModel =
    mode === "account"
      ? !accountModel.trim()
      : mode === "gateway"
        ? !model.trim()
        : !model.trim() || !baseUrl.trim();
  const canSave = busy === null && !missingModel;

  /**
   * Fill the two numbers this deployment already knows about the chosen model.
   *
   * The account path runs on this deployment's own models, and the operator
   * typed their window and output cap into the provider table when they added
   * them. Asking the user for the same two numbers again is a form treating a
   * fact it is holding as a blank — and a mistyped window is not a harmless
   * mistake, it silently truncates the conversation.
   *
   * Only on the account path, and only for the two fields the catalogue knows.
   * The sampling parameters stay blank on purpose: those are the user's choice
   * and no deployment has an opinion about them.
   */
  const facts = accountFacts[accountModel.trim()];
  /**
   * Whether the effort control is switched off for the selected model.
   *
   * Only an explicit `false`. `null` — nobody has declared anything, which is
   * every row written before the flag existed and every model the vendor has not
   * been asked about — leaves the control alone, because an open question and a
   * closed one must not look the same on screen.
   */
  const effortUnsupported = facts?.reasoningEffortSupported === false;
  /**
   * The same question about the switch, and it has a different answer per model:
   * one refuses a disable with an error, another accepts it and thinks anyway.
   * Both look identical from the request side — a value stored, sent, and
   * ignored — so both get the same treatment, and the explanation points at the
   * level field instead because that is the one that does work.
   */
  const switchUnsupported = facts?.thinkingSwitchSupported === false;
  function chooseAccountModel(next: string) {
    setAccountModel(next);
    const known = accountFacts[next.trim()];
    if (!known) return;
    setContextLength(known.contextLength);
    setMaxOutputTokens(known.maxOutputTokens);
  }

  const modeLabel =
    mode === "account"
      ? t("assistant.settings.wayAccount")
      : mode === "gateway"
        ? t("assistant.settings.wayGateway")
        : t("assistant.settings.wayOther");
  const textModel = (mode === "account" ? accountModel : model).trim();
  const textSummary = textModel
    ? `${modeLabel} · ${textModel}`
    : t("assistant.settings.group.notConfigured");
  const enabledMediaModels = mediaProviders.reduce(
    (sum, provider) => sum + provider.models.filter((entry) => entry.enabled).length,
    0,
  );
  const mediaSummary =
    mediaProviders.length > 0
      ? t("assistant.settings.group.mediaSummary", {
          providers: mediaProviders.length,
          models: enabledMediaModels,
        })
      : t("assistant.settings.group.notConfigured");
  const realtimeModeLabel =
    realtime.mode === "account"
      ? t("assistant.settings.wayAccount")
      : realtime.mode === "gateway"
        ? t("assistant.settings.wayGateway")
        : t("assistant.settings.wayOther");
  const realtimeSummary = !realtime.enabled
    ? t("assistant.settings.group.disabled")
    : realtime.model.trim()
      ? `${realtimeModeLabel} · ${realtime.model.trim()}`
      : t("assistant.settings.group.notConfigured");
  const searchSummary = t(
    webSearchDefault
      ? "assistant.settings.group.searchOn"
      : "assistant.settings.group.searchOff",
    { n: webSearchLimit },
  );

  return (
    // No Card wrapper: this lives inside a drawer that already has a title and
    // a description, so a card around it would just be a box in a box.
    <div className="space-y-4">
      <SettingsGroup
        title={t("assistant.settings.group.text")}
        summary={textSummary}
        open={openGroups.text}
        onToggle={() => setGroupOpen("text", !openGroups.text)}
      >
      <Select
        label={t("assistant.settings.wayTitle")}
        labelHint={
          <>
            <span className="block">{t("assistant.settings.wayAccountHint")}</span>
            <span className="mt-1 block">{t("assistant.settings.wayGatewayHint")}</span>
            <span className="mt-1 block">{t("assistant.settings.wayKeyHint")}</span>
          </>
        }
        value={mode}
        onChange={(e) => setMode(e.target.value as "account" | "gateway" | "other")}
      >
        <option value="account">{t("assistant.settings.wayAccount")}</option>
        <option value="gateway">{t("assistant.settings.wayGateway")}</option>
        <option value="other">{t("assistant.settings.wayOther")}</option>
      </Select>
        {/*
          The one thing that made "use my account identity" look like it needed a
          key.

          That path spends no secret at any point — it runs through this
          deployment with a credential the system issues and the user never
          sees. But it does need a switch turned on, and that switch is in the
          settings screen, not here. The form offered the option silently, so
          choosing it appeared to do nothing and the only configuration that
          worked was somebody else's key. So the state is read here and said out
          loud, with the place that changes it.
        */}
        {mode === "account" && !accountUsable && (
          <CredentialNotice
            loading={!credentialLoaded}
            text={t("assistant.settings.wayAccountOff")}
            onCreate={
              credentialLoaded && !credentialState.created && !credentialBusy
                ? () => activateCredential("create")
                : undefined
            }
            onEnable={
              credentialLoaded && credentialState.created && !credentialState.enabled && !credentialBusy
                ? () => activateCredential("enable")
                : undefined
            }
          />
        )}

      {mode === "account" ? (
        /*
          The same picker the key path uses, custom option and all.

          A closed `<select>` here said this deployment can only ever serve the
          models the catalogue happens to list — which is a list of what is
          *configured*, not of what the upstream serves. A model added upstream
          last week, or one an operator has not got round to mapping, was simply
          not selectable, and the field read as a statement about the deployment
          rather than about the form.

          The server still checks whatever is typed against what the credential
          may actually call, so a wrong name is refused with that name in the
          message rather than quietly swapped for something else.
        */
        <ModelCombobox
          id="assistant-account-model"
          label={t("assistant.settings.accountModel")}
          customLabel={t("assistant.settings.modelCustom")}
          placeholder="model-name"
          value={accountModel}
          options={accountModels}
          onChange={chooseAccountModel}
          labelHint={t("assistant.settings.accountModelHint")}
        />
      ) : (
        <>
          {mode === "other" && (
            <Input
              id="assistant-base-url"
              name="baseUrl"
              label={t("assistant.settings.baseUrl")}
              labelHint={t("assistant.settings.baseUrlHint")}
              placeholder="https://api.example.com/v1"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          )}
          <Input
            id="assistant-api-key"
            name="apiKey"
            label={t("assistant.settings.apiKey")}
            {...(initial?.hasApiKey
              ? { hint: t("assistant.settings.apiKeyConfigured") }
              : { labelHint: t("assistant.settings.apiKeyHint") })}
            type="password"
            autoComplete="off"
            placeholder={
              mode === "gateway"
                ? "sk-relay-..."
                : initial?.hasApiKey
                  ? "••••••••"
                  : "sk-..."
            }
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
          <ModelCombobox
            id="assistant-model"
            label={t("assistant.settings.model")}
            customLabel={t("assistant.settings.modelCustom")}
            placeholder="model-name"
            value={model}
            options={mode === "gateway" ? accountModels : knownModels}
            onChange={setModel}
            {...(knownModels.length > 0 && knownModels !== suggestedModels
              ? { hint: t("assistant.settings.modelHintProbed", { n: knownModels.length }) }
              : { labelHint: t("assistant.settings.modelHint") })}
          />
        </>
      )}

      {/*
        The model's own parameters, on both paths. They belong to the model the
        person chose rather than to the thing paying for it, and a setting that
        only works on one of the two is half a setting.

        One row of three: the thinking level, the thinking switch and the context
        window are what somebody opens this drawer to change, and they are the
        three that fit side by side even in a 384px drawer — measured 97px each
        once the two empty options stop repeating "not sent" in the option
        itself. Those options never fitted: the select leaves 79px for its text
        and 「默认（不发送）」 measures 98px, "Default (not sent)" 117px. What the
        empty option means is what the (i) badges beside the labels say in full.
        Four columns of number inputs was the layout that made this form look
        thrown together; three is a row. The wire name goes under the Chinese
        name so the row reads as one language and still says what to look up in
        the vendor's docs.
      */}
      <fieldset className="rounded-md border border-border p-3">
        <legend className="flex items-center gap-1.5 px-1 text-sm font-medium text-foreground">
          {t("assistant.settings.modelParams")}
          <InfoHint text={t("assistant.settings.modelParamsHint")} />
        </legend>
        <div className="grid grid-cols-3 gap-2">
          <div className="space-y-1">
            {/*
              Greyed when the operator has declared that this model's vendor
              ignores the parameter.

              The two cases look identical from the levels alone — both are an
              empty list — and they need opposite answers. Unknown means leave a
              way to type the value in. Declared-ignored means there is no value
              worth typing: a live control here would take a selection, store it,
              send it on every request and produce no difference at all, and
              nothing anywhere would report that it did nothing. That is worse
              than a refusal, so the control is switched off and says why.
            */}
            {/*
              This badge is now the only place the full answer lives. The option
              in the picker below says just 「默认」: the select is 97px wide and
              leaves 79px for its text once `px-2` is taken off, while
              「默认（不发送）」 measures 98px in Chinese and "Default (not sent)"
              117px in English, so the old label was clipped in all three
              columns — here and in the two-column layout before it.
            */}
            {/*
              `min-h-8` on all three label rows, and not on the siblings: the
              badge makes this row 20px tall while a bare `text-xs` label is
              16px, so the three controls below started at different heights —
              measured 538 / 538 / 534 on the row this grid used to break across
              two lines. One 32px label row per cell puts the selects and the
              input on the same baseline, and gives a translated label that
              wraps to two lines (en does) the height it needs.
            */}
            <div className="flex min-h-8 items-center gap-1.5">
              <label
                htmlFor="assistant-reasoning"
                className={cn(
                  "text-xs font-medium",
                  effortUnsupported ? "text-muted-foreground" : "text-foreground",
                )}
              >
                {t("assistant.settings.reasoning")}
              </label>
              {/*
                The badge holds what the field cannot say on screen.

                "Default" is honest but means something different in each
                direction: for a model whose default is its deepest level it is
                the most expensive choice on the list, and for a model that
                thinks unless told otherwise it means thinking stays on. A user
                who wants to spend less and picks the default gets the opposite,
                and nothing on screen says so. When the operator has declared
                that the vendor ignores the parameter, that reading is moot and
                the badge answers "why is this grey" instead.
              */}
              <InfoHint
                text={
                  <>
                    {!effortUnsupported && (
                      <>
                        <span className="block">
                          <MarkdownText text={t("assistant.settings.reasoningDefaultIsNotOff")} />
                        </span>
                        {mode === "account" && (facts?.reasoningLevels?.length ?? 0) === 0 && (
                          <span className="mt-1 block">
                            {t("assistant.settings.reasoningUnknown")}
                          </span>
                        )}
                      </>
                    )}
                    {effortUnsupported && (
                      <span className="block">
                        <MarkdownText text={t("assistant.settings.reasoningNotSupportedDetail")} />
                      </span>
                    )}
                  </>
                }
              />
            </div>
            {/*
              A picker with a way out, and the way out is the point.

              The levels are published per model: some offer four, some three,
              some can be switched off entirely, and a model that does not think
              has none to publish. A closed list is therefore wrong for most of
              the models on a deployment, and wrong silently — the request
              carries a name the vendor either ignores or refuses. So the list is
              a suggestion and the field takes anything.
            */}
            <ReasoningCombobox
              id="assistant-reasoning"
              value={reasoningEffort}
              onChange={setReasoningEffort}
              disabled={effortUnsupported}
              levels={mode === "account" ? (facts?.reasoningLevels ?? []) : []}
            />
            <p className="font-mono text-xs text-muted-foreground">{wireName("reasoning_effort")}</p>
          </div>
          <div className="space-y-1">
            {/*
              The switch, beside the level, because they are different parameters
              on the wire and one of them is the only way to stop a model
              thinking. Without this field the assistant had no way to honour "don't
              think about it" — it had a level, and a level cannot say that.

              The options are suggestions and the field takes anything, for the
              same reason the level field does: the spellings do not agree between
              vendors, and a closed list here refuses the value the model in front
              of it wants. A vendor that cannot be switched off will answer the
              request with a 400, which is the vendor's own words rather than a
              guess made here.
            */}
            <div className="flex min-h-8 items-center gap-1.5">
              <label htmlFor="assistant-thinking" className="text-xs font-medium text-foreground">
                {t("assistant.settings.thinkingMode")}
              </label>
              {/*
                The control is greyed when the operator says the vendor refuses
                the request; a dead control with the ordinary explanation reads
                as a bug, so the badge answers why instead.
              */}
              {switchUnsupported ? (
                <InfoHint
                  text={<MarkdownText text={t("assistant.settings.thinkingSwitchNotSupportedDetail")} />}
                />
              ) : (
                <InfoHint text={t("assistant.settings.thinkingModeHint")} />
              )}
            </div>
            <select
              id="assistant-thinking"
              name="thinkingType"
              value={thinkingType ?? ""}
              disabled={switchUnsupported}
              onChange={(e) => setThinkingType(e.target.value || null)}
              className={cn(
                "h-9 w-full rounded-md border border-input bg-background px-2 text-sm",
                switchUnsupported
                  ? "cursor-not-allowed text-muted-foreground opacity-60"
                  : "text-foreground",
              )}
            >
              <option value="">{t("assistant.settings.thinkingVendorDefault")}</option>
              <option value="adaptive">{t("assistant.settings.thinkingOn")}</option>
              <option value="disabled">{t("assistant.settings.thinkingOff")}</option>
            </select>
            <p className="font-mono text-xs text-muted-foreground">{wireName("thinking.type")}</p>
          </div>
          {/*
            The context window stays on the open form.

            It is not a sampling knob: it decides how much of the conversation
            is kept, and a wrong value drops **whole** earlier turns rather
            than truncating one. That is a setting a person reaches for on
            purpose, so it does not belong folded away with the parameters
            everybody leaves at the vendor's default.
          */}
          <ParamField
            id="assistant-context-length"
            label={t("assistant.settings.contextLength")}
            wire="context_length"
            min={1}
            value={contextLength}
            onChange={setContextLength}
          />
        </div>

        {/*
          One short line per disabled control, at the width of the form.

          These sentences used to sit in their own column of the grid — about a
          hundred pixels wide, five or six characters to a line, ten lines tall
          — and pushed the row out of shape while saying one thing. What has to
          stay on the page is only that the greyed control is not broken; the
          reasoning lives in the (i) badge beside the label.
        */}
        {(effortUnsupported || switchUnsupported) && (
          <div className="mt-2 space-y-1 text-xs text-muted-foreground">
            {effortUnsupported && <p>{t("assistant.settings.reasoningNotSupported")}</p>}
            {switchUnsupported && <p>{t("assistant.settings.thinkingSwitchNotSupported")}</p>}
          </div>
        )}

        {/*
          The sampling parameters, folded away.

          The temperature, nucleus sampling and the output cap change the shape
          of an answer rather than how much of the conversation is kept, and
          they are the three everybody leaves at the vendor's default — three
          boxes to read past in a 384px drawer. Open it when you mean it.

          The output cap is one of them: `max_tokens` says how long an answer
          may be, which is a question about this request rather than about the
          model. It used to sit on the open form beside the thinking controls,
          among the two settings that say what the model is — and what the
          model is and how long this answer may be are not the same question.
        */}
        <details className="mt-3 rounded-md border border-border/70 px-2.5 py-1.5">
          <summary className="cursor-pointer list-none text-xs font-medium text-muted-foreground marker:hidden">
            {t("assistant.settings.advanced")}
          </summary>
          <div className="grid grid-cols-2 gap-3 pt-2.5">
            <ParamField
              id="assistant-temperature"
              label={t("assistant.settings.temperature")}
              wire="temperature"
              step="0.1"
              min={0}
              max={2}
              value={temperature}
              onChange={setTemperature}
            />
            <ParamField
              id="assistant-top-p"
              label={t("assistant.settings.topP")}
              wire="top_p"
              step="0.05"
              min={0}
              max={1}
              value={topP}
              onChange={setTopP}
            />
            {/* Its own row: three boxes in two columns leave a hole in the
                corner of the drawer, and a hole in a grid reads as something
                that fell out. */}
            <div className="col-span-2">
              <ParamField
                id="assistant-max-output"
                label={t("assistant.settings.maxOutput")}
                wire="max_tokens"
                min={1}
                value={maxOutputTokens}
                onChange={setMaxOutputTokens}
              />
            </div>
          </div>
        </details>

        {/* Says where the two numbers came from, because "filled in by itself"
            and "you typed this" look identical in a box. */}
        {mode === "account" && facts && (
          <p className="mt-1.5 text-xs text-muted-foreground">
            {t("assistant.settings.filledFromDeployment")}
          </p>
        )}
      </fieldset>

      <details
        open={advancedOpen}
        onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
        className="border-t border-border pt-3"
      >
        <summary className="cursor-pointer text-sm font-medium text-foreground">
          {t("assistant.settings.requestAdvanced")}
        </summary>
        <div className="space-y-3 pt-3">
        <div className="space-y-1.5">
          <label htmlFor="assistant-system-prompt" className="block text-sm font-medium text-foreground">
            {t("assistant.settings.systemPrompt")}
          </label>
          <textarea
            id="assistant-system-prompt"
            name="systemPrompt"
            rows={3}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder={t("assistant.settings.systemPromptPlaceholder")}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          />
          <p className="text-xs text-muted-foreground">
            {t("assistant.settings.systemPromptHint")}
          </p>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="assistant-extra-headers" className="block text-sm font-medium text-foreground">
            {t("assistant.settings.extraHeaders")}
          </label>
          <textarea
            id="assistant-extra-headers"
            name="extraHeaders"
            rows={2}
            spellCheck={false}
            value={extraHeadersJson}
            onChange={(e) => setExtraHeadersJson(e.target.value)}
            placeholder={t("assistant.settings.extraHeadersPlaceholder")}
            className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs"
          />
          <p className="text-xs text-muted-foreground">
            {t("assistant.settings.extraHeadersHint")}
          </p>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="assistant-extra-params" className="block text-sm font-medium text-foreground">
            {t("assistant.settings.extraParams")}
          </label>
          <textarea
            id="assistant-extra-params"
            name="extraParams"
            rows={2}
            spellCheck={false}
            value={extraParamsJson}
            onChange={(e) => setExtraParamsJson(e.target.value)}
            placeholder={t("assistant.settings.extraParamsPlaceholder")}
            className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs"
          />
          <p className="text-xs text-muted-foreground">
            {t("assistant.settings.extraParamsHint")}
          </p>
        </div>
        </div>
      </details>

      {/*
        Update this deployment's own model configuration.

        The account path runs on models this deployment owns, so what they
        accept was published by their vendors — but it was published once, when
        the provider was added, and the stored copy is what this picker reads.
        Refreshing it belongs here rather than on the provider page: a hop
        nobody would guess at is the same as not having it.

        A button, not something that happens on load. It calls out to every
        enabled provider, and doing that on every visit would turn a settings
        screen into a load test against their rate limits.
      */}
      {mode === "account" && (
        <div className="space-y-1.5 border-t border-border pt-3">
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={refreshModels}
              disabled={refreshing}
            >
              {refreshing ? t("assistant.settings.refreshing") : t("assistant.settings.refresh")}
            </Button>
            <InfoHint text={t("assistant.settings.refreshHint")} />
          </div>
          {refreshNote && <p className="text-xs text-muted-foreground">{refreshNote}</p>}
        </div>
      )}
      </SettingsGroup>

      <SettingsGroup
        title={t("assistant.settings.group.media")}
        summary={mediaSummary}
        open={openGroups.media}
        onToggle={() => setGroupOpen("media", !openGroups.media)}
      >
        <MediaProvidersEditor
          value={mediaProviders}
          onChange={setMediaProviders}
          gatewayName={gatewayName}
          gatewayMediaModels={gatewayMediaModels}
        />
      </SettingsGroup>

      <SettingsGroup
        title={t("assistant.settings.group.realtime")}
        summary={realtimeSummary}
        open={openGroups.realtime}
        onToggle={() => setGroupOpen("realtime", !openGroups.realtime)}
      >
      <RealtimeSettingsFields
        value={realtime}
        onChange={setRealtime}
        accountModels={accountModels}
      />
      </SettingsGroup>

      <SettingsGroup
        title={t("assistant.settings.group.search")}
        summary={searchSummary}
        open={openGroups.search}
        onToggle={() => setGroupOpen("search", !openGroups.search)}
      >
        {!webSearch.available && (
          <p className="text-xs text-muted-foreground">
            {t("assistant.settings.webSearch.unavailable")}
          </p>
        )}

        <label className="flex items-start gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={webSearchDefault}
            onChange={(e) => setWebSearchDefault(e.target.checked)}
            disabled={!webSearch.available}
            className="mt-0.5 h-4 w-4 rounded border-input text-primary focus:ring-ring disabled:opacity-50"
          />
          <span>
            {t("assistant.settings.webSearch.defaultOn")}
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {t("assistant.settings.webSearch.defaultHint")}
            </span>
          </span>
        </label>

        <div className="max-w-[10rem]">
          <Input
            label={t("assistant.settings.webSearch.limit")}
            type="number"
            min={1}
            max={webSearch.maxResults}
            value={webSearchLimit}
            disabled={!webSearch.available}
            onChange={(e) => {
              const next = Number(e.target.value);
              setWebSearchLimit(
                Number.isFinite(next)
                  ? Math.min(Math.max(Math.trunc(next), 1), webSearch.maxResults)
                  : 1,
              );
            }}
            labelHint={t("assistant.settings.webSearch.limitHint", { max: webSearch.maxResults })}
          />
        </div>

        {/*
          The user's own search service.

          A separate block from the deployment's, because it is a different
          thing: the deployment's providers are the operator's, this one is
          the user's — their address, their key, their bill. A search through
          it is not charged to the account, because the account is not the one
          paying the vendor.

          **The choice is explicit.** "The address box is filled in" is not
          something a person can read on the page, and a stored address with
          the deployment's provider in use looks exactly like the opposite.
        */}
        <div className="space-y-2.5 rounded-md border border-border bg-muted/30 p-2.5">
          <p className="text-sm font-medium text-foreground">
            {t("assistant.settings.searchService.title")}
          </p>

          <Select
            label={t("assistant.settings.searchService.sourceLegend")}
            labelHint={
              <>
                <span className="block">{t("assistant.settings.searchService.sourceDeploymentHint")}</span>
                <span className="mt-1 block">{t("assistant.settings.searchService.sourceOwnHint")}</span>
              </>
            }
            value={searchMode}
            onChange={(e) => {
              const next = e.target.value as "account" | "serviceKey" | "other";
              setSearchProbe(null);
              if (next === "account") {
                setSearchSource("deployment");
                return;
              }
              setSearchSource("own");
              if (next === "serviceKey") {
                setSearchBaseUrl(serviceKeyUrl);
              } else if (searchBaseUrl.trim() === serviceKeyUrl) {
                setSearchBaseUrl("");
              }
            }}
          >
            <option value="account">{t("assistant.settings.searchService.sourceDeployment")}</option>
            <option value="serviceKey" disabled={!serviceKeyUrl}>
              {t("assistant.settings.searchService.sourceServiceKey")}
            </option>
            <option value="other">{t("assistant.settings.searchService.sourceOwn")}</option>
          </Select>

            {/*
              Which of the deployment's services.

              **Always shown, even when there is only one.** It used to appear
              only when there were several, on the reasoning that a one-option
              picker is a question nobody asked — and that made the service
              *unnameable* on a deployment that has one, which is exactly the
              deployment almost every reader is on. The name is the thing that
              makes the choice informed: a person who can see "自建 SearXNG"
              next to the switch knows whose bill and whose data are involved.

              There is no "the deployment's default" to fall back on — that is
              the point: the service that answers is the one somebody chose.
            */}
            {searchMode !== "other" && webSearch.services.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <label
                    htmlFor="assistant-search-service"
                    className="text-sm font-medium text-foreground"
                  >
                    {t("assistant.settings.searchService.whichService")}
                  </label>
                  <InfoHint text={t("assistant.settings.searchService.whichServiceHint")} />
                </div>
                <select
                  id="assistant-search-service"
                  name="searchServiceId"
                  value={searchServiceId}
                  onChange={(e) => setSearchServiceId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">
                    {defaultService
                      ? t("assistant.settings.searchService.notChosenDefault")
                      : webSearch.services.length === 1
                        ? t("assistant.settings.searchService.notChosenOne")
                        : t("assistant.settings.searchService.notChosen")}
                  </option>
                  {webSearch.services.map((service) => (
                    <option key={service.id} value={service.id}>
                      {service.name}
                    </option>
                  ))}
                </select>
                {searchServiceId &&
                  !webSearch.services.some((service) => service.id === searchServiceId) && (
                    <p className="text-xs text-destructive">
                      {t("assistant.settings.searchService.chosenGone", {
                        id: searchServiceId,
                      })}
                    </p>
                  )}
              </div>
            )}

          {searchMode === "serviceKey" && serviceKeyUrl ? (
            <EndpointLine
              label={t("assistant.settings.searchService.url")}
              url={serviceKeyUrl}
            />
          ) : null}

          {searchMode !== "account" ? (
            <>
              {searchMode === "other" && (
              <Input
                id="assistant-search-base-url"
                name="searchBaseUrl"
                label={t("assistant.settings.searchService.url")}
                type="url"
                placeholder="https://your-gateway.example.com/v1/search"
                value={searchBaseUrl}
                onChange={(e) => setSearchBaseUrl(e.target.value)}
                labelHint={t("assistant.settings.searchService.urlHint")}
              />
              )}
              <Input
                id="assistant-search-api-key"
                name="searchApiKey"
                label={
                  searchMode === "serviceKey"
                    ? t("assistant.settings.searchService.serviceKey")
                    : t("assistant.settings.searchService.key")
                }
                type="password"
                autoComplete="off"
                placeholder={
                  searchMode === "serviceKey"
                    ? "sk-relay-..."
                    : clearSearchKey
                      ? t("assistant.settings.searchService.keyClearing")
                      : webSearch.ownHasKey
                        ? t("assistant.settings.searchService.keyStored")
                        : ""
                }
                value={searchApiKey}
                onChange={(e) => {
                  setSearchApiKey(e.target.value);
                  if (e.target.value) setClearSearchKey(false);
                }}
                labelHint={
                  searchMode === "serviceKey"
                    ? t("assistant.settings.searchService.serviceKeyHint")
                    : t("assistant.settings.searchService.keyHint")
                }
              />
              {webSearch.ownHasKey && !clearSearchKey && (
                <button
                  type="button"
                  onClick={() => {
                    setClearSearchKey(true);
                    setSearchApiKey("");
                  }}
                  className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                >
                  {t("assistant.settings.searchService.clearKey")}
                </button>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={probeSearch}
                  disabled={searchBusy || !searchBaseUrl.trim()}
                >
                  {searchBusy
                    ? t("assistant.settings.searchService.testing")
                    : t("assistant.settings.searchService.test")}
                </Button>
                {searchProbe && (
                  <span
                    className={`text-xs ${searchProbe.ok ? "text-muted-foreground" : "text-destructive"}`}
                  >
                    {searchProbe.text}
                  </span>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              {/*
                The service this account's assistant will actually search
                with: the one they chose, the one the operator marked as the
                default, or the only one the deployment offers. The line says
                which — so the rules do not have to be stated above it.
              */}
              {defaultBroken
                ? t("assistant.settings.searchService.defaultBroken")
                : effectiveService
                  ? t("assistant.settings.searchService.deploymentBackend", {
                      name: effectiveService.name,
                    })
                  : webSearch.services.length > 1
                    ? t("assistant.settings.searchService.needsChoice")
                    : webSearch.backendName
                      ? t("assistant.settings.searchService.deploymentBackend", {
                          name: webSearch.backendName,
                        })
                      : t("assistant.settings.searchService.deploymentBackendUnknown")}
              {webSearch.ownBaseUrl && (
                <>
                  {" "}
                  {t("assistant.settings.searchService.storedButUnused", {
                    url: webSearch.ownBaseUrl,
                  })}
                </>
              )}
            </p>
          )}

          {/*
            The one thing that makes the deployment's search unavailable, said
            where it is fixed.

            The deployment's providers are the deployment's money, spent on the
            account's behalf, so they need the account identity — the assistant
            credential, which the system issues and which the user never sees
            the plaintext of. Without it the search is refused, exactly as the
            model calls are.
          */}
          {searchMode === "account" && !accountUsable && (
            <CredentialNotice
              loading={!credentialLoaded}
              text={t("assistant.settings.searchService.needsCredential")}
              onCreate={
                credentialLoaded && !credentialState.created && !credentialBusy
                  ? () => activateCredential("create")
                  : undefined
              }
              onEnable={
                credentialLoaded && credentialState.created && !credentialState.enabled && !credentialBusy
                  ? () => activateCredential("enable")
                  : undefined
              }
            />
          )}
        </div>
      </SettingsGroup>

      <div className="flex flex-wrap items-center gap-2">
        {mode === "other" && (
          <Button
            variant="outline"
            onClick={probe}
            disabled={busy !== null || !baseUrl.trim() || !apiKey.trim()}
          >
            {busy === "probe" ? t("assistant.settings.probing") : t("assistant.settings.probe")}
          </Button>
        )}
        <Button onClick={save} disabled={!canSave}>
          {busy === "save" ? t("assistant.settings.saving") : t("assistant.settings.save")}
        </Button>
      </div>

      {/* The button says why it is closed, rather than letting a save go out
          and come back as a validation error. The route has always required a
          model; what was missing was the form agreeing with it. */}
      {missingModel && (
        <p className="text-xs text-muted-foreground">
          {mode === "account"
            ? t("assistant.settings.pickAnAccountModel")
            : t("assistant.settings.pickAModel")}
        </p>
      )}

      {message && (
        <p className={`text-sm ${message.ok ? "text-muted-foreground" : "text-destructive"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}

/**
 * The thinking level: a list of suggestions and a field that takes anything.
 *
 * The same shape as the model picker, for the same reason. The levels belong to
 * the model, not to this system — four names on one vendor, three on the next,
 * an on/off switch on a third, and nothing at all on a model that does not
 * think. Suggesting is helpful; deciding is not ours to do.
 */
function ReasoningCombobox({
  id,
  value,
  onChange,
  levels,
  disabled = false,
}: {
  id: string;
  value: string | null;
  onChange: (value: string | null) => void;
  /**
   * Set when the operator has declared that this model's vendor ignores
   * `reasoning_effort`.
   *
   * The distinction from an empty `levels` is the whole point of the flag: an
   * empty list says the deployment has not written the levels down, and a field
   * that takes anything is the right answer for that. This says the parameter
   * is not read — so every value on offer is equally inert, and the honest thing
   * is to stop offering any. A live control here would accept a selection, store
   * it, send it on every request and change nothing, with no signal anywhere
   * that it had done nothing.
   */
  disabled?: boolean;
  /**
   * The levels this model's own vendor publishes, when the deployment knows.
   *
   * They replace the generic list rather than joining it: offering four names
   * the model does not take is the same mistake as having no picker at all, one
   * step further from the truth. Empty falls back to the common spellings,
   * because a suggestion list is still better than an empty box — and the field
   * beside it takes anything either way.
   */
  levels?: string[];
}) {
  const t = useT();
  const typed = (value ?? "").trim();
  /**
   * What this model is known to take, and nothing else.
   *
   * It used to fall back to the common spellings when the deployment knew
   * nothing about this model — which made every un-fetched model look like a
   * five-step one, and a default list is a claim: it tells somebody who cannot
   * check that these are this model's levels. So an empty list stays empty and
   * the form says the vendor published none. The common spellings are still
   * offered, as hints to click rather than options to pick from.
   */
  // The vendor's own list when it has one. When it does not, the common
  // spellings are offered anyway — removing them made this harder to use and
  // bought nothing, since most OpenAI-compatible models do take these four.
  // What was wrong was not offering them; it was offering them as though the
  // vendor had said so, which is what the note underneath now says.
  const options = levels && levels.length > 0 ? levels : [...ASSISTANT_REASONING_SUGGESTIONS];
  /** True when these are the system's, not this model's. */
  const fromVendor = levels !== undefined && levels.length > 0;
  const isCustom = typed !== "" && !options.includes(typed);
  const [custom, setCustom] = useState(isCustom);
  useEffect(() => {
    if (typed !== "" && !options.includes(typed)) setCustom(true);
  }, [typed, options.join("\u0000")]);

  return (
    <>
      <select
        id={id}
        name="reasoningEffort"
        value={custom ? CUSTOM_EFFORT : typed}
        disabled={disabled}
        onChange={(e) => {
          if (e.target.value === CUSTOM_EFFORT) {
            setCustom(true);
            return;
          }
          setCustom(false);
          onChange(e.target.value === "" ? null : e.target.value);
        }}
        className={cn(
          "h-9 w-full rounded-md border border-input bg-background px-2 text-sm",
          // Muted rather than a browser default, so a disabled control here looks
          // like the rest of this form switched off rather than broken.
          disabled ? "cursor-not-allowed text-muted-foreground opacity-60" : "text-foreground",
        )}
      >
        <option value="">{t("assistant.settings.reasoningOff")}</option>
        {options.map((level) => (
          <option key={level} value={level}>
            {level}
          </option>
        ))}
        <option value={CUSTOM_EFFORT}>
          {custom && typed ? t("common.customValue", { value: typed }) : t("assistant.settings.reasoningCustom")}
        </option>
      </select>
      {/*
        *Why* the list is this short, said before anybody clicks. A select with
        only "not sent" and "custom" reads as a failed load; the difference
        between "this model has two levels" and "nobody has told us what this
        model has" is exactly the thing that has to be on screen.

        Suppressed when the control is off: a note explaining a list you cannot
        use is noise, and the field's own explanation is the relevant one.
      */}
      {custom && (
        <>
        <input
          id={`${id}-text`}
          type="text"
          autoComplete="off"
          disabled={disabled}
          placeholder={t("assistant.settings.reasoningCustomPlaceholder")}
          value={typed}
          onChange={(e) => onChange(e.target.value.trim() || null)}
          className={cn(
            "mt-1.5 h-9 w-full rounded-md border border-input bg-background px-2 text-sm",
            disabled ? "cursor-not-allowed text-muted-foreground opacity-60" : "text-foreground",
          )}
        />
        </>
      )}
    </>
  );
}

/**
 * One parameter: Chinese label, the name the API calls it underneath, and a
 * number input. Split out because four copies of a label/input/wire-name stack
 * is four chances to write one of them differently.
 */
function ParamField({
  id,
  label,
  wire,
  value,
  onChange,
  step,
  min,
  max,
}: {
  id: string;
  label: string;
  /** The key this becomes on the wire, shown so the two can be matched up. */
  wire: string;
  value: number | null;
  onChange: (value: number | null) => void;
  step?: string;
  min?: number;
  max?: number;
}) {
  return (
    <div className="space-y-1">
      {/*
        The same 32px label row the two dropdowns get, so this input starts on
        the line theirs ends on: a `text-xs` label is 16px and the badge beside
        the others is 20px, and the 4px difference showed as one box sitting
        higher than its neighbours in the same row.
      */}
      <div className="flex min-h-8 items-center">
        <label htmlFor={id} className="text-xs font-medium text-foreground">
          {label}
        </label>
      </div>
      <input
        id={id}
        name={id}
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        max={max}
        value={value === null ? "" : String(value)}
        onChange={(e) => onChange(blankToNull(e.target.value))}
        className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm tabular-nums"
      />
      <p className="font-mono text-xs text-muted-foreground">{wireName(wire)}</p>
    </div>
  );
}

/**
 * The wire name, with a break opportunity after `_` and `.` and nowhere else.
 *
 * The stack in `tailwind.config.ts` names "JetBrains Mono" first, but nothing
 * loads that font, so the browser falls back to its own `monospace` — and the
 * fallback it picks is not the same in every language. The same 16 characters
 * measured 96px under `lang="zh-CN"` and 105.6px under `lang="en"`, which is
 * 8.6px wider than the 97px column this row now gives each parameter, so in
 * English `reasoning_effort` ran straight into the caption beside it.
 *
 * A `<wbr>` is the break that only happens when it has to: where the text
 * already fits (Chinese) it is not used at all, and where it does not, the name
 * wraps at the underscore rather than losing its tail to an ellipsis or
 * splitting `reasoning` into `reason` / `ing`. Underscores and dots are not
 * break points in CSS, so they have to be marked.
 */
function wireName(wire: string) {
  const parts = wire.split(/(?<=[_.])/);
  return parts.map((part, index) => (
    <span key={index}>
      {part}
      {index < parts.length - 1 ? <wbr /> : null}
    </span>
  ));
}
