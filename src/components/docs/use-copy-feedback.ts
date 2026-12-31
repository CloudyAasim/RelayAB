"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

export type CopyStatus = "idle" | "copying" | "copied" | "failed";

type ClipboardLike = {
  writeText?: (value: string) => Promise<void>;
};

async function writeToClipboard(value: string): Promise<void> {
  const clipboard =
    typeof navigator === "undefined"
      ? undefined
      : (navigator as Navigator & { clipboard?: ClipboardLike }).clipboard;
  if (!clipboard || typeof clipboard.writeText !== "function") {
    throw new Error("clipboard_unavailable");
  }
  await clipboard.writeText(value);
}

/**
 * Owns the copy state machine, including the timer and stale-promise guard.
 *
 * Exported separately from the hook so the retry/timer behaviour can be
 * exercised without a DOM. Nothing here logs the value or the clipboard error.
 */
export class CopyFeedbackController {
  private run = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly onStatus: (status: CopyStatus) => void,
    private readonly resetMs = 1500,
  ) {}

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  reset(): void {
    this.run += 1;
    this.clearTimer();
    this.onStatus("idle");
  }

  dispose(): void {
    this.run += 1;
    this.clearTimer();
  }

  async copy(value: string): Promise<boolean> {
    const run = ++this.run;
    this.clearTimer();
    this.onStatus("copying");
    try {
      await writeToClipboard(value);
      if (run !== this.run) return false;
      this.onStatus("copied");
      this.timer = setTimeout(() => {
        if (run !== this.run) return;
        this.timer = null;
        this.onStatus("idle");
      }, this.resetMs);
      return true;
    } catch {
      if (run !== this.run) return false;
      this.onStatus("failed");
      return false;
    }
  }
}

export function useCopyFeedback(resetMs = 1500) {
  const [status, setStatus] = useState<CopyStatus>("idle");
  const controller = useMemo(
    () => new CopyFeedbackController(setStatus, resetMs),
    [resetMs],
  );
  const copy = useCallback((value: string) => controller.copy(value), [controller]);
  const reset = useCallback(() => controller.reset(), [controller]);

  useEffect(() => () => controller.dispose(), [controller]);

  return { status, copy, reset };
}
