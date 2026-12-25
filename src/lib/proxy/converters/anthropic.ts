/**
 * src/lib/proxy/converters/anthropic.ts
 *
 * Responses <-> Anthropic Messages.
 *
 * The request becomes Anthropic's own shape and the answer comes back in
 * it, which is what lets a Claude model answer a Responses client.
 */

import type { ResponseAPIRequest } from "../types";
import { imageUrlOf } from "./chat";

/**
 * Convert a Responses API request to the Anthropic Messages format.
 * Used when the selected provider only speaks the Anthropic protocol.
 */
export function responsesToAnthropicRequest(req: ResponseAPIRequest): Record<string, unknown> {
  const messages: Array<{ role: "user" | "assistant"; content: string | unknown[] }> = [];

  const fromInput = (input: unknown): void => {
    if (typeof input === "string") {
      messages.push({ role: "user", content: input });
      return;
    }
    if (Array.isArray(input)) {
      for (const item of input) fromInput(item);
      return;
    }
    if (input && typeof input === "object") {
      const item = input as Record<string, unknown>;
      const role = String(item.role ?? "user").toLowerCase() === "assistant" ? "assistant" : "user";
      const content = item.content;
      if (typeof content === "string") {
        messages.push({ role, content });
      } else if (Array.isArray(content)) {
        /**
         * The blocks, not just their text.
         *
         * Anthropic takes images the same way the pivot does — as blocks — so
         * a picture survives the trip. Dropping it would leave the model
         * answering a question it never saw the picture for, which is worse
         * than an error: it looks like a right answer.
         */
        const blocks: unknown[] = [];
        for (const block of content) {
          if (typeof block === "string") {
            if (block) blocks.push({ type: "text", text: block });
            continue;
          }
          if (!block || typeof block !== "object") continue;
          const b = block as Record<string, unknown>;
          const type = typeof b.type === "string" ? b.type : "";

          if (type === "input_text" || type === "output_text" || type === "text") {
            const text = typeof b.text === "string" ? b.text : "";
            if (text) blocks.push({ type: "text", text });
            continue;
          }
          if (type === "input_image" || type === "image_url") {
            const source = anthropicImageSource(b);
            if (source) blocks.push({ type: "image", source });
          }
        }
        if (blocks.length > 0) {
          // A message of nothing but text keeps the plain string form, which is
          // what Anthropic's own clients send.
          const onlyText = blocks.every(
            (block) => (block as { type?: string }).type === "text",
          );
          if (onlyText) {
            messages.push({
              role,
              content: blocks.map((block) => String((block as { text?: string }).text ?? "")).join("\n"),
            });
          } else {
            messages.push({ role, content: blocks });
          }
        }
      }
    }
  };

  fromInput(req.input);
  if (messages.length === 0) messages.push({ role: "user", content: "" });

  const maxTokens =
    typeof req.max_output_tokens === "number" ? req.max_output_tokens : 1024;
  const system = typeof req.instructions === "string" ? req.instructions : undefined;
  const out: Record<string, unknown> = {
    model: req.model,
    max_tokens: maxTokens,
    messages,
    ...(system ? { system } : {}),
    ...(typeof req.temperature === "number" ? { temperature: req.temperature } : {}),
    ...(typeof req.top_p === "number" ? { top_p: req.top_p } : {}),
    ...(typeof req.top_k === "number" ? { top_k: req.top_k } : {}),
    // The stream flag travels: the upstream's frames are translated rather
    // than arriving as one whole answer at the end.
    stream: req.stream === true,
  };

  const stop = req.stop;
  if (typeof stop === "string" && stop) out.stop_sequences = [stop];
  else if (Array.isArray(stop) && stop.length > 0) out.stop_sequences = stop.map(String);

  /**
   * Anthropic's effort control lives under `output_config.effort`; Responses
   * nests the same thing as `reasoning.effort`. "none" has no direct Anthropic
   * value and is left out rather than mapped to a level the client did not ask
   * for.
   */
  const reasoning = req.reasoning as { effort?: unknown } | undefined;
  const effort =
    typeof reasoning?.effort === "string"
      ? reasoning.effort
      : typeof req.reasoning_effort === "string"
        ? req.reasoning_effort
        : undefined;
  if (effort && effort !== "none") out.output_config = { effort };

  // Fields Anthropic shares with the pivot, or that a caller explicitly
  // addressed to this face through extra_body.
  for (const key of [
    "metadata",
    "service_tier",
    "speed",
    "inference_geo",
    "thinking",
    "output_config",
    "mcp_servers",
    "container",
    "context_management",
  ] as const) {
    if (req[key] !== undefined) out[key] = req[key];
  }
  const extra = req.extra_body;
  if (extra && typeof extra === "object" && !Array.isArray(extra)) {
    for (const [key, value] of Object.entries(extra as Record<string, unknown>)) {
      if (value !== undefined) out[key] = value;
    }
  }

  // Tools: the pivot's flat function list becomes Anthropic's input_schema
  // shape. Nested `function` objects (the Chat spelling) are accepted too.
  const tools: unknown[] = [];
  for (const raw of Array.isArray(req.tools) ? req.tools : []) {
    if (!raw || typeof raw !== "object") continue;
    const tool = raw as Record<string, unknown>;
    const fn =
      tool.function && typeof tool.function === "object"
        ? (tool.function as Record<string, unknown>)
        : tool;
    if (typeof fn.name !== "string" || !fn.name) continue;
    tools.push({
      name: fn.name,
      ...(typeof fn.description === "string" ? { description: fn.description } : {}),
      input_schema:
        fn.parameters !== undefined
          ? fn.parameters
          : fn.input_schema !== undefined
            ? fn.input_schema
            : { type: "object", properties: {} },
    });
  }
  if (tools.length > 0) out.tools = tools;

  const choice = req.tool_choice;
  if (typeof choice === "string") {
    if (choice === "auto") out.tool_choice = { type: "auto" };
    else if (choice === "required") out.tool_choice = { type: "any" };
    else if (choice === "none") out.tool_choice = { type: "none" };
  } else if (choice && typeof choice === "object") {
    const c = choice as Record<string, unknown>;
    const fn = c.function && typeof c.function === "object" ? (c.function as Record<string, unknown>) : c;
    if (typeof fn.name === "string" && fn.name) {
      out.tool_choice = { type: "tool", name: fn.name };
    }
  }

  return out;
}

/**
 * An image block in Anthropic's own spelling.
 *
 * Anthropic takes a picture either as bytes (`base64`) or as an address
 * (`url`), and the pivot carries a data URL — which is the bytes, written
 * out. So the two cases are told apart by the shape of the address, not by a
 * flag nobody set.
 */
function anthropicImageSource(block: Record<string, unknown>): unknown {
  const url = imageUrlOf(block);
  if (!url) return null;

  const match = /^data:([^;,]+);base64,(.+)$/s.exec(url);
  if (match) {
    return { type: "base64", media_type: match[1], data: match[2] };
  }
  return { type: "url", url };
}

export interface AnthropicMessageResponse {
  id?: string;
  model?: string;
  content?: Array<{ type?: string; text?: string; [k: string]: unknown }>;
  usage?: { input_tokens?: number; output_tokens?: number };
  [k: string]: unknown;
}

/**
 * Convert an Anthropic Messages response into an OpenAI Responses object.
 */
export function anthropicToResponsesResponse(
  body: AnthropicMessageResponse,
  originalReq: ResponseAPIRequest,
): Record<string, unknown> {
  const id = body.id ?? `resp_${Date.now()}`;
  const text = (body.content ?? [])
    .filter((block) => block?.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("");
  const inputTokens = body.usage?.input_tokens ?? 0;
  const outputTokens = body.usage?.output_tokens ?? 0;

  return {
    id,
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status: "completed",
    model: body.model ?? originalReq.model,
    output: text
      ? [
          {
            id: `${id}_msg`,
            type: "message",
            status: "completed",
            role: "assistant",
            content: [{ type: "output_text", text, annotations: [] }],
          },
        ]
      : [],
    output_text: text,
    error: null,
    incomplete_details: null,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: inputTokens + outputTokens,
    },
  };
}
