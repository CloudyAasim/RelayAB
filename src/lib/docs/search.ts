/**
 * Searchable route metadata for the documentation reader.
 *
 * Chapter titles alone are not how people arrive at an API guide: they paste
 * an endpoint, name a protocol, or ask for a capability ("images", "计费").
 * Keeping the aliases here, next to the docs outline, lets every surface share
 * one searchable vocabulary while the caller filters it to the chapters that
 * actually exist for that reader.
 */

export const DOC_PROTOCOLS = ["openai", "responses", "anthropic", "gemini"] as const;
export type DocProtocol = (typeof DOC_PROTOCOLS)[number];

export type DocSearchSurface = "user" | "admin";

export interface DocSearchSpec {
  id: string;
  surface: DocSearchSurface;
  /** The chapter this result opens. */
  chapterId: string;
  /** Set for a protocol result, so choosing it also selects its example. */
  protocol?: DocProtocol;
  /** Used for protocol labels when there is no chapter label to reuse. */
  labelKey?: string;
  paths?: readonly string[];
  keywords: readonly string[];
}

export interface DocSearchMatch {
  spec: DocSearchSpec;
  /** The concrete path that matched, when the query was endpoint-shaped. */
  path?: string;
  exactPath: boolean;
  score: number;
}

/** Localised text supplied by the active reader, never hard-coded in the index. */
export interface DocSearchText {
  /** Visible chapter title keyed by chapter id (for example "Images / video / audio"). */
  chapterLabels?: ReadonlyMap<string, string>;
  /** Resolves a protocol spec's labelKey to its visible label. */
  translate?: (key: string) => string;
}

export function isDocProtocol(value: string | null | undefined): value is DocProtocol {
  return value === "openai" || value === "responses" || value === "anthropic" || value === "gemini";
}

/** A missing/invalid URL value still opens a real protocol, never a blank panel. */
export function protocolFromSearch(params: URLSearchParams): DocProtocol {
  const value = params.get("protocol");
  return isDocProtocol(value) ? value : "openai";
}

export const DOC_SEARCH_SPECS: readonly DocSearchSpec[] = [
  // User / public chapters.
  {
    id: "user:start",
    surface: "user",
    chapterId: "start",
    paths: ["/v1"],
    keywords: ["start", "getting started", "quick start", "setup", "开始", "开始使用", "快速开始", "接入"],
  },
  {
    id: "user:concepts",
    surface: "user",
    chapterId: "concepts",
    keywords: [
      "concepts",
      "how it works",
      "architecture",
      "routing",
      "billing",
      "security",
      "概念",
      "原理",
      "架构",
      "路由",
      "计费",
      "安全",
    ],
  },
  {
    id: "user:search",
    surface: "user",
    chapterId: "search",
    paths: ["/v1/search"],
    keywords: ["search", "web search", "search api", "搜索", "网页搜索", "联网搜索"],
  },
  {
    id: "user:protocols",
    surface: "user",
    chapterId: "protocols",
    keywords: ["protocols", "protocol", "协议", "协议接入", "api protocols"],
  },
  {
    id: "user:protocols:openai",
    surface: "user",
    chapterId: "protocols",
    protocol: "openai",
    labelKey: "docs.openai.title",
    paths: ["/v1/chat/completions"],
    keywords: [
      "openai",
      "chat completions",
      "chat completion",
      "chat",
      "gpt",
      "openai sdk",
      "聊天补全",
    ],
  },
  {
    id: "user:protocols:responses",
    surface: "user",
    chapterId: "protocols",
    protocol: "responses",
    labelKey: "docs.responses.title",
    paths: ["/v1/responses"],
    keywords: ["responses", "openai responses", "response api", "响应接口"],
  },
  {
    id: "user:protocols:anthropic",
    surface: "user",
    chapterId: "protocols",
    protocol: "anthropic",
    labelKey: "docs.anthropic.title",
    paths: ["/anthropic/v1/messages", "/anthropic"],
    keywords: ["anthropic", "claude", "messages", "anthropic sdk", "anthropic messages"],
  },
  {
    id: "user:protocols:gemini",
    surface: "user",
    chapterId: "protocols",
    protocol: "gemini",
    labelKey: "docs.gemini.title",
    paths: ["/v1beta/models", "/v1beta/models/{model}:generateContent"],
    keywords: ["gemini", "google", "generatecontent", "streamgeneratecontent", "v1beta"],
  },
  {
    id: "user:models",
    surface: "user",
    chapterId: "models",
    paths: ["/v1/models"],
    keywords: ["models", "model", "model id", "model list", "模型", "模型列表", "模型名称"],
  },
  {
    id: "user:credits",
    surface: "user",
    chapterId: "credits",
    paths: ["/v1/credits"],
    keywords: ["credits", "credit", "balance", "quota", "余额", "额度", "积分", "剩余额度"],
  },
  {
    id: "user:media",
    surface: "user",
    chapterId: "media",
    paths: [
      "/v1/images/generations",
      "/v1/images/edits",
      "/v1/media/jobs",
      "/v1/videos/generations",
      "/v1/audio/speech",
      "/v1/audio/transcriptions",
      "/v1/audio/translations",
      "/v1/audio/music",
      "/v1/audio/voices",
    ],
    keywords: [
      "media",
      "image",
      "images",
      "video",
      "audio",
      "speech",
      "tts",
      "stt",
      "transcription",
      "translation",
      "music",
      "voices",
      "图片",
      "图像",
      "视频",
      "语音",
      "音乐",
      "音色",
      "文生图",
      "图生图",
      "媒体",
    ],
  },
  {
    id: "user:plans",
    surface: "user",
    chapterId: "plans",
    keywords: ["plans", "plan", "subscription", "套餐", "订阅", "套餐密钥"],
  },
  {
    id: "user:vectors",
    surface: "user",
    chapterId: "vectors",
    paths: ["/v1/embeddings", "/v1/rerank", "/v1/moderations"],
    keywords: ["vectors", "vector", "embedding", "embeddings", "rerank", "moderation", "moderations", "向量", "嵌入", "重排", "审核"],
  },
  {
    id: "user:catalog",
    surface: "user",
    chapterId: "catalog",
    keywords: ["catalog", "catalogue", "models catalog", "模型目录", "可用模型"],
  },

  // Admin chapters. These deliberately omit user-only protocol/resource
  // chapters: an admin should only see destinations in the admin guide.
  {
    id: "admin:quickstart",
    surface: "admin",
    chapterId: "quickstart",
    paths: ["/admin/accounts/users", "/admin/accounts/groups", "/admin/accounts/keys"],
    keywords: ["quickstart", "quick start", "setup", "first setup", "快速上手", "开始", "第一次配置", "配置"],
  },
  {
    id: "admin:concepts",
    surface: "admin",
    chapterId: "concepts",
    keywords: ["concepts", "architecture", "how it works", "security", "billing", "工作原理", "架构", "安全", "计费"],
  },
  {
    id: "admin:overview",
    surface: "admin",
    chapterId: "overview",
    paths: ["/admin/settings"],
    keywords: ["overview", "settings", "system settings", "site settings", "概览", "设置", "系统设置", "站点", "域名"],
  },
  {
    id: "admin:providers",
    surface: "admin",
    chapterId: "providers",
    paths: [
      "/admin/providers",
      "/v1/chat/completions",
      "/v1/responses",
      "/anthropic/v1/messages",
      "/v1beta/models",
      "/v1/models",
      "/v1/embeddings",
      "/v1/rerank",
      "/v1/moderations",
    ],
    keywords: [
      "providers",
      "provider",
      "service provider",
      "routing",
      "baseurl",
      "api key",
      "protocol",
      "openai",
      "anthropic",
      "gemini",
      "chat completions",
      "responses",
      "messages",
      "服务商",
      "文本",
      "路由",
      "协议",
      "模型映射",
    ],
  },
  {
    id: "admin:plans",
    surface: "admin",
    chapterId: "plans",
    paths: ["/admin/providers/plans", "/dashboard/plans"],
    keywords: ["plans", "plan", "subscription", "套餐", "订阅", "套餐透传"],
  },
  {
    id: "admin:media",
    surface: "admin",
    chapterId: "media",
    paths: [
      "/admin/providers/media",
      "/v1/images/generations",
      "/v1/images/edits",
      "/v1/media/jobs",
      "/v1/videos/generations",
      "/v1/audio/speech",
    ],
    keywords: ["media", "media provider", "image", "video", "audio", "speech", "music", "spec", "媒体", "媒体服务商", "图片", "视频", "语音", "音乐"],
  },
  {
    id: "admin:search",
    surface: "admin",
    chapterId: "search",
    paths: ["/admin/providers/search", "/v1/search"],
    keywords: ["search", "web search", "search provider", "searxng", "搜索", "网页搜索", "搜索服务商"],
  },
  {
    id: "admin:usage",
    surface: "admin",
    chapterId: "usage",
    paths: ["/admin/usage", "/dashboard?tab=usage", "/v1/credits"],
    keywords: ["usage", "quota", "billing", "credits", "用量", "计费", "额度", "余额", "usage_buckets"],
  },
  {
    id: "admin:assistant",
    surface: "admin",
    chapterId: "assistant",
    paths: ["/dashboard/assistant"],
    keywords: ["assistant", "ai assistant", "approval", "approvals", "budget", "助手", "AI 助手", "审批", "预算", "密钥安全"],
  },
];

/** Keep only entries that exist on this surface (for example no user-like catalog on admin). */
export function docSearchSpecsFor(
  surface: DocSearchSurface,
  availableChapterIds: ReadonlySet<string>,
): DocSearchSpec[] {
  return DOC_SEARCH_SPECS.filter(
    (spec) => spec.surface === surface && availableChapterIds.has(spec.chapterId),
  );
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Turn `POST /v1/responses`, a full URL, or a raw path into a comparable path. */
function pathOf(value: string): string {
  let candidate = value.trim().toLowerCase().replace(/^(get|post|put|patch|delete|options)\s+/, "");
  if (/^https?:\/\//.test(candidate)) {
    try {
      candidate = new URL(candidate).pathname;
    } catch {
      // Keep the raw token; the normal substring fallback below can still match.
    }
  }
  candidate = candidate.split("?")[0].replace(/\/+$/, "");
  if (candidate && !candidate.startsWith("/") && candidate.includes("/")) {
    candidate = `/${candidate}`;
  }
  return candidate || "/";
}

/** A partial path may only end on a segment boundary: /v1/images -> /v1/images/edits. */
function pathStartsWith(candidate: string, prefix: string): boolean {
  if (candidate === prefix) return true;
  if (!candidate.startsWith(prefix)) return false;
  return candidate.charAt(prefix.length) === "/";
}

/**
 * Search chapter metadata. An exact endpoint path wins over keyword matches so
 * `/v1/chat/completions` opens the OpenAI protocol example rather than a list
 * of every chapter that happens to mention chat.
 */
export function searchDocSpecs(
  query: string,
  specs: readonly DocSearchSpec[] = DOC_SEARCH_SPECS,
  text: DocSearchText = {},
): DocSearchMatch[] {
  const needle = normalizeText(query);
  if (!needle) return [];

  const endpointShaped =
    needle.startsWith("/") ||
    /^https?:\/\//.test(needle) ||
    /^(?:get|post|put|patch|delete|options)\s+/.test(needle) ||
    /^[a-z0-9_-]+\//i.test(needle);
  const queryPath = endpointShaped ? pathOf(needle) : "";
  if (queryPath) {
    const exact = specs.flatMap((spec) => {
      const path = spec.paths?.find((candidate) => pathOf(candidate) === queryPath);
      return path ? [{ spec, path, exactPath: true, score: 1000 }] : [];
    });
    if (exact.length > 0) return exact;
  }

  const tokens = needle.split(" ").filter(Boolean);
  return specs
    .map((spec, order): DocSearchMatch | null => {
      const paths = (spec.paths ?? []).map((path) => ({ raw: path, normalized: pathOf(path) }));
      const matchedPath = queryPath
        ? paths.find(
            ({ normalized }) =>
              pathStartsWith(normalized, queryPath) ||
              // A deployment may be mounted under a prefix; never let /v1 itself
              // swallow an unknown deeper path such as /v1/does-not-exist.
              (normalized !== "/v1" && queryPath.endsWith(normalized)),
          )
        : undefined;
      const chapterLabel = text.chapterLabels?.get(spec.chapterId) ?? "";
      const protocolLabel = spec.labelKey && text.translate ? text.translate(spec.labelKey) : "";
      const haystack = [
        ...spec.keywords,
        ...(spec.paths ?? []),
        chapterLabel,
        protocolLabel,
      ]
        .map(normalizeText)
        .join(" ");

      const keywordMatch = tokens.every((token) => haystack.includes(token));
      if (!keywordMatch && !matchedPath) return null;

      const exactKeyword = tokens.some((token) => spec.keywords.some((key) => normalizeText(key) === token));
      const title = normalizeText([chapterLabel, protocolLabel].filter(Boolean).join(" "));
      const titleMatch = Boolean(title) && (title.includes(needle) || needle.includes(title));
      const exactLabelPath = matchedPath ? 400 : 0;
      const score =
        exactLabelPath +
        (keywordMatch ? 100 : 0) +
        (exactKeyword ? 50 : 0) +
        (titleMatch ? 25 : 0) -
        order / 1000;
      return {
        spec,
        path: matchedPath?.raw,
        exactPath: false,
        score,
      };
    })
    .filter((match): match is DocSearchMatch => match !== null)
    .sort((a, b) => b.score - a.score);
}
