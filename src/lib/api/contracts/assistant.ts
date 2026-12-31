/**
 * Request contracts for the assistant's authenticated route family.
 *
 * These are the shapes the browser sends to `/api/assistant/*`. Keeping them
 * here lets the handlers use `readBody`/safeParse without duplicating the field
 * limits or changing the legacy `bad_request` messages each screen already
 * translates.
 */
import { z } from "zod";
import { AssistantMediaProviderInputSchema } from "@/lib/assistant/media-config";
import { MAX_SEARCH_RESULTS } from "@/lib/assistant/web-search";

export const AssistantActionDecisionSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    /**
     * Refused explicitly rather than silently ignored. Keys are entered through
     * the secure input box and referenced by `apiKeyRef`.
     */
    apiKey: z.string().max(400).optional(),
  })
  .strict();

export const AssistantThreadPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    webSearch: z.boolean().optional(),
  })
  .strict()
  .refine((value) => value.title !== undefined || value.webSearch !== undefined, {
    message: "没有要修改的内容",
  });

export const AssistantCredentialActionSchema = z.object({
  action: z.enum([
    "create",
    "enable",
    "disable",
    "rotate",
    "remove",
    "mute_prompt",
    "close_prompt",
  ]),
});

export const AssistantSecureKeyInputSchema = z.object({
  secret: z.string().min(1).max(4000),
});

export const AssistantSettingsPutSchema = z.object({
  baseUrl: z.string().max(500).optional().default(""),
  apiKey: z.string().max(500).optional(),
  model: z.string().max(200).optional().default(""),
  credentialMode: z.enum(["account", "key"]).nullable().optional(),
  accountModel: z.string().max(200).nullable().optional(),
  protocol: z.enum(["openai"]).optional(),
  extraHeaders: z.record(z.string(), z.string()).optional(),
  systemPrompt: z.string().max(8000).nullable().optional(),
  extraParams: z.record(z.string(), z.unknown()).nullable().optional(),
  contextLength: z.number().int().positive().max(100_000_000).nullable().optional(),
  maxOutputTokens: z.number().int().positive().max(100_000_000).nullable().optional(),
  temperature: z.number().min(0).max(2).nullable().optional(),
  topP: z.number().min(0).max(1).nullable().optional(),
  reasoningEffort: z.string().min(1).max(64).nullable().optional(),
  thinkingType: z.string().min(1).max(64).nullable().optional(),
  webSearchDefault: z.boolean().nullable().optional(),
  webSearchLimit: z.number().int().min(1).max(MAX_SEARCH_RESULTS).nullable().optional(),
  searchBaseUrl: z.string().max(500).nullable().optional(),
  searchSource: z.enum(["deployment", "own"]).nullable().optional(),
  searchServiceId: z.string().trim().max(64).nullable().optional(),
  searchApiKey: z.string().max(500).nullable().optional(),
  mediaProviders: z.array(AssistantMediaProviderInputSchema).max(20).optional(),
});

export type AssistantSettingsPutInput = z.infer<typeof AssistantSettingsPutSchema>;

export const AssistantSettingsProbeSchema = z.object({
  baseUrl: z.string().min(1).max(500),
  apiKey: z.string().min(1, "需要 API 密钥").max(500),
  extraHeaders: z.record(z.string(), z.string()).optional(),
});

export type AssistantSettingsProbeInput = z.infer<typeof AssistantSettingsProbeSchema>;

export const AssistantTestModelInputSchema = z.object({
  model: z.string().min(1).max(200),
  prompt: z.string().max(2000).optional(),
  parameters: z.record(z.string(), z.unknown()).optional(),
  maxTokens: z.number().int().positive().max(100_000).optional(),
  stream: z.boolean().optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(["system", "user", "assistant", "tool"]),
        content: z.string().max(20_000),
        name: z.string().max(200).optional(),
        tool_call_id: z.string().max(200).optional(),
      }),
    )
    .max(50)
    .optional(),
});

export const AssistantTestMediaInputSchema = z.object({
  capability: z.enum([
    "image.generate",
    "video.generate",
    "audio.tts",
    "audio.stt",
    "audio.translate",
    "music.generate",
  ]),
  model: z.string().min(1).max(200),
  prompt: z.string().max(8000).optional(),
  size: z.string().max(32).optional(),
  duration: z.number().positive().max(60).optional(),
  ratio: z.string().max(32).optional(),
  voice: z.string().max(200).optional(),
  speed: z.number().min(0.25).max(4).optional(),
  extra: z.record(z.string(), z.unknown()).optional(),
});

export type AssistantTestMediaInput = z.infer<typeof AssistantTestMediaInputSchema>;

export const AssistantVoiceSpeakInputSchema = z.object({
  text: z.string().trim().min(1).max(20_000),
  voice: z.string().max(200).nullable().optional(),
  relayKey: z.string().max(500).optional(),
});

export const AssistantVoiceTranscribeInputSchema = z.object({
  audio: z.string().min(1).max(34_000_000),
  language: z.string().max(32).optional(),
  relayKey: z.string().max(500).optional(),
});

export const AssistantSearchSettingsInputSchema = z.object({
  baseUrl: z.string().trim().min(1, "请填写搜索接口地址").max(500),
  apiKey: z.string().max(500).optional(),
  query: z.string().trim().min(1).max(200).optional(),
});