"use client";

import { CopyButton } from "./CopyButton";

/**
 * One-click copy, with the format as an explicit choice.
 *
 * Operators copy these blocks straight into an AI assistant to have it write or
 * fix a spec, so both the raw Markdown (to keep code blocks exact) and a plain
 * text rendering (for chats that mangle Markdown) have to be one click away.
 */
export function CopyButtons({
  options,
  copiedLabel,
  failLabel,
}: {
  options: Array<{ key: string; label: string; value: string }>;
  copiedLabel: string;
  failLabel: string;
}) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      {options.map((option) => (
        <CopyButton
          key={option.key}
          value={option.value}
          label={option.label}
          copiedLabel={copiedLabel}
          failedLabel={failLabel}
          small
          align="start"
        />
      ))}
    </div>
  );
}
