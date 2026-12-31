import { z } from "zod";

/** Arbitrary OpenAI-compatible upstream probe (list or one chat call). */
export const ProbeTargetSchema = z.object({
  baseUrl: z.string().min(1, "请填写 API 地址").max(500),
  apiKey: z.string().min(1, "请填写 API 密钥").max(500),
  model: z.string().max(200).optional(),
  prompt: z.string().max(4000).optional(),
  mode: z.enum(["list", "chat"]).default("list"),
  extraHeaders: z.record(z.string(), z.string()).optional(),
});
export type ProbeTargetInput = z.infer<typeof ProbeTargetSchema>;

/** The guided chat probe: the request shape a real client sends, plus stream. */
export const ChatProbeInputSchema = z.object({
  baseUrl: z.string().min(1, "请填写 API 地址").max(500),
  apiKey: z.string().min(1, "请填写 API 密钥").max(500),
  model: z.string().min(1, "请填写模型名").max(200),
  prompt: z.string().max(20000).optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(["system", "user", "assistant"]),
        content: z.string().max(20000),
      }),
    )
    .max(50)
    .optional(),
  path: z.string().max(300).optional(),
  stream: z.boolean().optional(),
  parameters: z.record(z.string(), z.unknown()).optional(),
  extraHeaders: z.record(z.string(), z.string()).optional(),
});
export type ChatProbeInput = z.infer<typeof ChatProbeInputSchema>;

export const MediaProbeCapabilitySchema = z.enum([
  "image.generate",
  "video.generate",
  "audio.tts",
  "audio.stt",
  "music.generate",
]);
export type MediaProbeCapability = z.infer<typeof MediaProbeCapabilitySchema>;

export const MediaProbeInputSchema = z.object({
  capability: MediaProbeCapabilitySchema,
  baseUrl: z.string().min(1, "请填写 API 地址").max(500),
  apiKey: z.string().min(1, "请填写 API 密钥").max(500),
  model: z.string().min(1, "请填写模型名").max(200),
  prompt: z.string().max(20000).optional(),
  size: z.string().max(50).optional(),
  voice: z.string().max(100).optional(),
  duration: z.number().int().min(1).max(600).optional(),
  n: z.number().int().min(1).max(8).optional(),
  negativePrompt: z.string().max(4000).optional(),
  seed: z.number().int().optional(),
  speed: z.number().min(0.25).max(4).optional(),
  responseFormat: z.string().max(20).optional(),
  language: z.string().max(20).optional(),
  dataUrl: z.string().max(40_000_000).optional(),
  path: z.string().max(300).optional(),
});
export type MediaProbeInput = z.infer<typeof MediaProbeInputSchema>;

export const SearchProbeKindSchema = z.enum([
  "searxng",
  "tavily",
  "brave",
  "openai-compatible",
]);
export type SearchProbeKind = z.infer<typeof SearchProbeKindSchema>;

export const SearchProbeInputSchema = z.object({
  kind: SearchProbeKindSchema,
  baseUrl: z.string().min(1, "请填写搜索地址").max(500),
  apiKey: z.string().max(500).optional(),
  query: z.string().min(1, "请填写关键词").max(500),
  limit: z.number().int().min(1).max(20).optional(),

  // SearXNG
  language: z.string().max(20).optional(),
  safesearch: z.string().max(20).optional(),
  timeRange: z.string().max(20).optional(),
  categories: z.string().max(200).optional(),
  pageno: z.number().int().min(1).max(20).optional(),

  // Tavily
  searchDepth: z.enum(["basic", "advanced"]).optional(),
  topic: z.enum(["general", "news", "finance"]).optional(),
  includeAnswer: z.boolean().optional(),
  includeRawContent: z.boolean().optional(),
  days: z.number().int().min(1).max(365).optional(),
  country: z.string().max(20).optional(),

  // Brave
  freshness: z.string().max(30).optional(),
  extraSnippets: z.boolean().optional(),
  offset: z.number().int().min(0).max(9).optional(),
});
export type SearchProbeInput = z.infer<typeof SearchProbeInputSchema>;

export const RawProbeInputSchema = z.object({
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("POST"),
  url: z.string().min(1, "请填写 URL").max(1000),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.string().max(200_000).optional(),
});
export type RawProbeInput = z.infer<typeof RawProbeInputSchema>;

export const ProbeResultSchema = z.object({
  reachable: z.boolean(),
  httpStatus: z.number().int(),
  latencyMs: z.number().int().nonnegative(),
  detail: z.string().optional(),
}).passthrough();
export type ProbeResult = z.infer<typeof ProbeResultSchema>;