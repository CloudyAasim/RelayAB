/**
 * app/api/assistant/settings/route.ts
 *
 * The caller's own upstream configuration for the assistant.
 *
 *   GET    /api/assistant/settings      → public view (never the key)
 *   PUT    /api/assistant/settings      → create or update
 *   DELETE /api/assistant/settings      → forget
 *   POST   /api/assistant/settings      → probe without saving
 *
 * The assistant runs on the user's own key rather than on the admin's
 * providers, so this is per-account and the key is encrypted with the same
 * master key as everything else. A blank `apiKey` on PUT keeps the stored one,
 * which is what lets the settings form save a changed model without the browser
 * ever holding the key again.
 */
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { AssistantSettingsProbeSchema, AssistantSettingsPutSchema, type AssistantSettingsProbeInput } from "@/lib/api/contracts/assistant";
import { listSearchProviders } from "@/lib/db/search-providers";
import { getUserById } from "@/lib/db/users";
import { searchServiceAllowed } from "@/lib/search/resolve";
import {
  getPublicAssistantSettings,
  getAssistantSettings,
  saveAssistantSettings,
  deleteAssistantSettings,
  AssistantSettingsError,
} from "@/lib/db/assistant";
import { probeUpstream } from "@/lib/assistant/client";
import { isPrivateSearchAddress } from "@/lib/search/user";
import { mediaProvidersProblem, type AssistantMediaProviderInput } from "@/lib/assistant/media-config";

export const dynamic = "force-dynamic";

/**
 * What the form may write.
 *
 * `baseUrl` and `model` are blankable because the account path has no upstream
 * of its own: a row still has to exist to remember which model the account path
 * uses, and the key-path fields are simply not in use there. Which of them
 * actually has to be filled is decided per mode below, not by the shape of the
 * request.
 */
/**
 * An address a request can actually be sent to.
 *
 * The same rule the search engine applies to a provider's address, and for the
 * same reason: an address that is not http(s) is not a search service, and
 * storing it only defers the error to the moment somebody searches.
 */
function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export const GET = defineRoute({
  auth: "user",
  handler: async ({ user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const settings = await getPublicAssistantSettings(me.id);
    return ok({ settings });
  },
});

export const PUT = defineRoute({
  auth: "user",
  handler: async ({ req, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const data = await readBody(req, AssistantSettingsPutSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "参数不合法",
    });
  const baseUrl = data.baseUrl ?? "";
  const model = data.model ?? "";
  // Header values go on the wire verbatim; a newline would let one header
  // inject another, and a non-token name is refused by every HTTP client.
  if (data.extraHeaders) {
    for (const [name, value] of Object.entries(data.extraHeaders)) {
      if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(name) || /[\r\n]/.test(value)) {
        return fail("bad_headers", "请求头名称不合法，或值包含换行。", 400);
      }
    }
  }
  if (data.extraParams && JSON.stringify(data.extraParams).length > 16_000) {
    return fail("bad_params", "额外请求参数过大（上限 16KB）。", 400);
  }
  const existing = await getAssistantSettings(me.id);
  const mode = data.credentialMode === undefined ? (existing?.credentialMode ?? null) : data.credentialMode;

  /**
   * Only the mode being switched *to* is held to its own requirements.
   *
   * Validating both would make a person who keeps a key-path configuration also
   * maintain an account-path one they are not using, and the form would refuse
   * to save a working configuration over a field that is not on screen. What is
   * refused is the state that would be left behind: choosing a mode whose
   * required field is blank.
   */
  const modelForMode = mode === "account" ? data.accountModel : model;
  const modelStored = mode === "account" ? existing?.accountModel : existing?.model;
  if (mode === "account" && !(modelForMode ?? "").trim() && !(modelStored ?? "").trim()) {
    return fail("no_account_model", "用账号身份需要一个模型：请从列表里选一个。", 400);
  }
  if (mode === "key") {
    if (!baseUrl.trim()) {
      return fail("no_upstream", "用自己的密钥需要填写接口地址。", 400);
    }
    if (!model.trim()) {
      return fail("no_key_model", "用自己的密钥需要填写模型名。", 400);
    }
  }

  /**
   * The search service's address, checked before it is stored.
   *
   * A mistyped address is the one configuration mistake that is invisible
   * until a search is attempted — and the search then fails every time, with a
   * message about the *vendor* rather than about the address. So the address is
   * checked here, where the person who typed it is looking at the message.
   */
  const searchUrl = (data.searchBaseUrl ?? "").trim();
  if (searchUrl && !isHttpUrl(searchUrl)) {
    return fail("bad_search_url", "搜索接口地址必须是一个 http(s) 地址（要写完整端点，例如 https://example.com/v1/search）。", 400);
  }

  /**
   * An address on the deployment's own network is not the user's service.
   *
   * The request is made by the gateway, so `127.0.0.1` here is the gateway's
   * own port and `169.254.169.254` is the cloud metadata endpoint — the
   * deployment's insides, reachable by whoever typed the address. A user's
   * service has to be somewhere the gateway can reach over the internet.
   *
   * Refused here, where the person who typed it is looking at the message.
   * The names that resolve to a private address are caught when the request is
   * made, because that is the check that sees the address the request really
   * goes to.
   */
  if (searchUrl && isPrivateSearchAddress(searchUrl)) {
    return fail("private_search_url", "这个地址指向内网。请求是由本中转站发出的，所以它只能填公网上能访问到的地址" + "（本机、局域网、云厂商的元数据地址都不行）。", 400);
  }

  /**
   * Choosing "my own service" without an address would leave the assistant
   * searching through the deployment's provider instead — silently, and the
   * opposite of what was asked for. So it is refused here rather than quietly
   * doing something else.
   *
   * The address checked is the one that will be **in effect after this save**,
   * not the one already stored: clearing the address while asking for "my own"
   * is exactly the state that must not be saved.
   */
  const searchSource =
    data.searchSource === undefined ? (existing?.searchSource ?? null) : data.searchSource;
  const searchUrlEffective = (
    data.searchBaseUrl === undefined ? (existing?.searchBaseUrl ?? "") : (data.searchBaseUrl ?? "")
  ).trim();
  if (searchSource === "own" && !searchUrlEffective) {
    return fail("no_search_url", "选择用自己的搜索服务就需要填它的接口地址。", 400);
  }

  /**
   * The named service has to be one of the deployment's.
   *
   * Checked here rather than at search time: a name that does not exist is a
   * mistake in the form, and the form is where somebody can still do
   * something about it. And a name that exists but cannot answer is a
   * different thing — that one is the administrator's to fix, and the panel
   * says so.
   */
  const wantedService = (data.searchServiceId ?? "").trim();
  if (wantedService) {
    const services = await listSearchProviders();
    const known = services.some((row) => row.serviceId === wantedService);
    if (!known) {
      return fail("unknown_search_service", `没有叫「${wantedService}」的搜索服务，请重新选一个。`, 400);
    }
    /**
     * And it has to be this account's to choose.
     *
     * The picker only offers granted services, but the picker is not the only
     * way to send this body. Saving one outside the grant would store a
     * setting that every search afterwards refuses by name — the account would
     * see "chosen" in its form and a refusal at every call — so it is refused
     * here, where the mistake can still be explained.
     */
    const owner = await getUserById(me.id);
    if (!searchServiceAllowed(owner?.allowedSearchProviders, wantedService)) {
      return fail("search_service_not_allowed", `这个搜索服务还没有授权给当前账号，请联系管理员开通「${wantedService}」。`, 403);
    }
  }

  let normalizedProviders: AssistantMediaProviderInput[] | undefined;
  if (data.mediaProviders !== undefined) {
    normalizedProviders = data.mediaProviders.map((provider) => {
      const authMode = provider.authMode ?? "key";
      return {
        ...provider,
        authMode,
        templateId: provider.templateId ?? "",
        baseUrl: provider.baseUrl ?? "",
        models: provider.models ?? [],
        autoSelectAll: authMode !== "key" && provider.autoSelectAll !== false,
      };
    });
    const problem = mediaProvidersProblem(normalizedProviders!);
    if (problem) {
      return fail("bad_media_config", problem, 400);
    }
    const existingById = new Map(
      (existing?.mediaProviders ?? []).map((provider) => [provider.id, provider]),
    );
    for (const provider of normalizedProviders!) {
      const authMode = provider.authMode;
      if (authMode === "account") continue;
      if (authMode === "key" && isPrivateSearchAddress(provider.baseUrl)) {
        return fail("private_media_url", `媒体服务商「${provider.name}」的 Base URL 指向内网，请填写公网可访问的地址。`, 400);
      }
      const previous = existingById.get(provider.id);
      const hasKey =
        Boolean(provider.apiKey?.trim()) ||
        Boolean(previous && previous.authMode === authMode && previous.encryptedApiKey);
      if (!hasKey) {
        return fail(
          "media_key_missing",
          authMode === "gateway"
            ? `媒体服务商「${provider.name}」需要填写网关密钥（sk-relay）。`
            : `媒体服务商「${provider.name}」需要填写 API 密钥。`,
          400,
        );
      }
    }
  }

  try {
    const { mediaProviders: _rawMediaProviders, ...rest } = data;
    void _rawMediaProviders;
    await saveAssistantSettings(me.id, {
      ...rest,
      baseUrl,
      model,
      ...(normalizedProviders !== undefined ? { mediaProviders: normalizedProviders } : {}),
    });
  } catch (err) {
    if (err instanceof AssistantSettingsError) {
      return fail("missing_key", err.message, 400);
    }
    throw err;
  }

  return ok({ settings: await getPublicAssistantSettings(me.id) });
  },
});

/**
 * Probe a candidate configuration *without* saving it.
 *
 * Saving first and discovering afterwards that the base URL is wrong leaves a
 * broken assistant behind; this lets the settings form check first.
 */
export const POST = defineRoute({
  auth: "user",
  handler: async ({ req, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const parsed = await readBody<AssistantSettingsProbeInput>(req, AssistantSettingsProbeSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "参数不合法",
    });

    const result = await probeUpstream({
    baseUrl: parsed.baseUrl,
    apiKey: parsed.apiKey,
    ...(parsed.extraHeaders ? { extraHeaders: parsed.extraHeaders } : {}),
  });

  return ok({ probe: result });
  },
});

export const DELETE = defineRoute({
  auth: "user",
  handler: async ({ user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    await deleteAssistantSettings(me.id);
    return ok({ deleted: true });
  },
});
