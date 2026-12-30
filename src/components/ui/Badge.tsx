/**
 * Badge — a small status pill.
 *
 * Look — the Breeze skeleton: no border, one pale surface and the tone's own
 * colour for the text, `rounded-full` corners and `text-xs`. The same
 * convention the StatCard tones use, so a badge and a stat tile read as one
 * system.
 *
 * The pale surfaces are `bg-x/10`: the theme colours in `tailwind.config.ts`
 * are functions, so an opacity modifier on one of them is a colour mix of the
 * same variable — which means the tint follows the light/dark switch.
 *
 * `whitespace-nowrap` is not decoration. A badge is a pill: one line, always.
 * Without it, Chinese text in a column the browser had squeezed to fifty-odd
 * pixels broke between characters, and 「按上游用量」 rendered as four glyphs
 * stacked one under the other — a pill that had become a column of text.
 * `cn` is tailwind-merge, so a caller that genuinely needs a wrapping badge
 * can still say so.
 */
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

/**
 * The tones a badge can carry.
 *
 * Exported because the announcement levels are a map from a level to one of
 * these, and a second hand-written copy of the list is how a level ends up
 * asking for a tone that does not exist.
 */
export type Tone =
  | "neutral"
  | "primary"
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "slate";

const toneClass: Record<Tone, string> = {
  neutral: "bg-muted text-muted-foreground",
  primary:
    "bg-primary/10 text-primary",
  success:
    "bg-success/10 text-success",
  // The warning token is a light amber, so it is too pale to be text on a
  // near-white surface: the light mode reads as ink on sand, the dark mode
  // as the amber itself (the convention used elsewhere in the app).
  warning:
    "bg-warning/15 text-warning-foreground dark:text-warning",
  danger:
    "bg-destructive/10 text-destructive",
  info:
    "bg-info/10 text-info",
  slate: "bg-secondary text-secondary-foreground",
};

export function Badge({
  tone = "neutral",
  children,
  className,
  title,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
  /** A tooltip, for a badge whose label says less than it stands for. */
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
        toneClass[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
