/**
 * src/lib/assistant/realtime-config.ts
 *
 * Per-user Realtime configuration for the AI assistant's voice mode.
 *
 * Three ways to reach Realtime:
 *   - account: this deployment's `/v1/realtime` through the assistant credential
 *   - gateway: this deployment's `/v1/realtime` with the user's own relay key
 *   - custom:  an upstream OpenAI-compatible Realtime WebSocket
 */
import { z } from "zod";
import { normalizeRealtimeUrl } from "@/lib/realtime/url";

export const AssistantRealtimeModeSchema = z.enum(["account", "gateway", "custom"]);
export type AssistantRealtimeMode = z.infer<typeof AssistantRealtimeModeSchema>;

export const AssistantRealtimeStoredSchema = z.object({
  /** Existing rows predate the switch and were configured to be used. */
  enabled: z.boolean().default(true),
  mode: AssistantRealtimeModeSchema.default("account"),
  baseUrl: z.string().nullable().optional(),
  encryptedApiKey: z.string().nullable().optional(),
  model: z.string().max(200).default(""),
  voice: z.string().max(200).nullable().optional(),
});
export type AssistantRealtimeStored = z.infer<typeof AssistantRealtimeStoredSchema>;

export const AssistantRealtimeInputSchema = z.object({
  enabled: z.boolean().optional(),
  mode: AssistantRealtimeModeSchema.default("account"),
  baseUrl: z.string().max(500).nullable().optional(),
  /** Blank keeps the stored key; null clears it. */
  apiKey: z.string().max(500).nullable().optional(),
  model: z.string().max(200).optional(),
  voice: z.string().max(200).nullable().optional(),
});
export type AssistantRealtimeInput = z.infer<typeof AssistantRealtimeInputSchema>;

export interface AssistantRealtimePublic {
  enabled: boolean;
  mode: AssistantRealtimeMode;
  baseUrl: string | null;
  hasApiKey: boolean;
  model: string;
  voice: string | null;
}

export function publicRealtimeConfig(
  config: AssistantRealtimeStored | null | undefined,
): AssistantRealtimePublic | null {
  if (!config) return null;
  return {
    enabled: config.enabled !== false,
    mode: config.mode,
    baseUrl: config.baseUrl ?? null,
    hasApiKey: Boolean(config.encryptedApiKey),
    model: config.model ?? "",
    voice: config.voice ?? null,
  };
}

/** Whether the stored config names a usable Realtime target. */
export function realtimeConfigured(
  config: {
    enabled?: boolean;
    mode: AssistantRealtimeMode;
    baseUrl?: string | null;
    model: string;
    hasApiKey?: boolean;
  } | null | undefined,
): boolean {
  if (!config) return false;
  if (config.enabled === false) return false;
  if (!config.model.trim()) return false;
  if (config.mode === "custom") return Boolean(normalizeRealtimeUrl(config.baseUrl));
  if (config.mode === "gateway" && config.hasApiKey === false) return false;
  return true;
}

/** Validate a candidate config before saving; null when valid. */
export function realtimeConfigProblem(
  config: AssistantRealtimeInput & { effectiveHasKey?: boolean },
): string | null {
  if (config.enabled === false) return null;
  const model = (config.model ?? "").trim();
  const baseUrl = (config.baseUrl ?? "").trim();
  const hasKey = config.effectiveHasKey ?? Boolean(config.apiKey?.trim());
  if (!model) return "Realtime 模型名不能为空（不需要可留空整段配置）。";
  if (config.mode === "custom") {
    if (!normalizeRealtimeUrl(baseUrl)) {
      return "其他服务商的 Realtime 地址必须是 ws://、wss://、http:// 或 https:// URL。";
    }
  } else if (config.mode === "gateway" && !hasKey) {
    return "服务密钥模式需要填写 sk-relay 开头的密钥。";
  }
  return null;
}
