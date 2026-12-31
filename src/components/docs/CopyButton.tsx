"use client";

import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { CopyFeedback } from "./CopyFeedback";
import { useCopyFeedback } from "./use-copy-feedback";

export function CopyButton({
  value,
  label,
  copiedLabel,
  failedLabel,
  small = false,
  align = "end",
  iconOnly = false,
  iconClassName,
  className,
  feedbackClassName,
}: {
  value: string;
  label: string;
  copiedLabel: string;
  failedLabel: string;
  small?: boolean;
  align?: "start" | "end";
  iconOnly?: boolean;
  iconClassName?: string;
  className?: string;
  feedbackClassName?: string;
}) {
  const { status, copy } = useCopyFeedback();
  const copied = status === "copied";
  const failed = status === "failed";
  const iconClass = iconClassName ?? "mr-1 h-3.5 w-3.5";

  return (
    <span
      className={cn(
        "inline-flex min-w-0 flex-col gap-1",
        align === "start" ? "items-start" : "items-end",
      )}
    >
      <Button
        type="button"
        size={small ? "sm" : "default"}
        variant="secondary"
        className={className}
        aria-label={iconOnly ? (copied ? copiedLabel : label) : undefined}
        aria-busy={status === "copying" || undefined}
        onClick={() => void copy(value)}
      >
        {copied ? (
          <Check className={iconClass} aria-hidden />
        ) : (
          <Copy className={iconClass} aria-hidden />
        )}
        {!iconOnly && (copied ? copiedLabel : label)}
      </Button>
      {failed && <CopyFeedback message={failedLabel} className={feedbackClassName} />}
    </span>
  );
}
