/**
 * src/lib/docs/mode.ts
 *
 * The two reading modes for the built-in documentation: concise by default,
 * full for the detailed explanations and reference pages.
 *
 * Kept in its own module so the client reader and both content components
 * agree on the same two values and the same storage key.
 */
export type DocsMode = "concise" | "full";

export const DOCS_MODE_DEFAULT: DocsMode = "concise";

/** localStorage key; safe to read/write only in the browser. */
export const DOCS_MODE_STORAGE_KEY = "relayab.docs.mode";

export function isDocsMode(value: string | null): value is DocsMode {
  return value === "concise" || value === "full";
}
