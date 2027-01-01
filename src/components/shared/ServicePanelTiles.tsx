import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import type { Locale } from "@/lib/i18n/dict";
import { cn, formatCredits, formatNumber } from "@/lib/utils";

/** Keep quota figures in their original unit: tokens count, credits scale. */
export function formatPanelQuota(
  quotaType: "credits" | "tokens",
  units: number,
  locale: Locale,
): string {
  return quotaType === "tokens" ? formatNumber(units, locale) : formatCredits(units, locale);
}

export type PanelAssistantState = "missing" | "enabled" | "disabled";

/** A credential is enabled only when both the account switch and key are on. */
export function panelAssistantState(
  credential: { enabled: boolean; key: { enabled: boolean } } | null | undefined,
): PanelAssistantState {
  if (!credential) return "missing";
  return credential.enabled && credential.key.enabled ? "enabled" : "disabled";
}

/**
 * The personal panel's two building blocks: a large clickable featured tile
 * (keys / usage) carrying a real small summary, and a compact secondary
 * navigation tile. Both are plain links, so they work without JS and keep
 * keyboard focus semantics.
 */
export function PanelFeaturedTile({
  id,
  href,
  icon: Icon,
  title,
  summary,
  hint,
}: {
  id?: string;
  href: string;
  icon: LucideIcon;
  title: string;
  summary: ReactNode;
  hint?: string;
}) {
  return (
    <Link
      id={id}
      href={href}
      className="group flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-5"
    >
      <span className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1 break-words text-base font-semibold leading-snug text-foreground">{title}</span>
        <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
      </span>
      <span className="min-w-0 break-words text-sm text-muted-foreground">{summary}</span>
      {hint && <span className="break-words text-xs text-muted-foreground">{hint}</span>}
    </Link>
  );
}

export function PanelNavTile({
  href,
  icon: Icon,
  label,
  badge,
  className,
  id,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  badge?: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <Link
      id={id}
      href={href}
      className={cn(
        "flex min-h-11 min-w-0 items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 break-words leading-snug">{label}</span>
      {badge && <span className="shrink-0">{badge}</span>}
    </Link>
  );
}