"use client";

/**
 * One plan, as its owner sees it.
 *
 * Three things, and they are in the order the reader needs them:
 *
 *  1. **What is left.** A plan is a subscription the user is paying for
 *     regardless of whether they use it, so "how much is left this window" is
 *     why the page is opened. Read from the vendor, shown as a bar rather than
 *     a number, because the two windows (5-hour and weekly) are percentages.
 *  2. **The addresses and the key.** The key says which plan; the domain says
 *     which of the plan's upstreams to reach. A plan bound to several of the
 *     deployment's domains therefore lists one base per domain, each forwarded
 *     verbatim to the vendor address that domain is bound to.
 *  3. **The key itself.** A plan key is minted here, once, and its plaintext is
 *     shown once.
 */
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { ProgressBar, type ProgressTone } from "@/components/ui/ProgressBar";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Check, ChevronDown, Copy, KeyRound } from "lucide-react";
import type { ReactNode } from "react";
import type { ApiKey } from "@/lib/db/types";
import { cn } from "@/lib/utils";
import { UserKeyActions } from "../UserKeyActions";
import { CreateKeyButton } from "../CreateKeyButton";
import { CopyFeedback } from "@/components/docs/CopyFeedback";
import { useCopyFeedback } from "@/components/docs/use-copy-feedback";

export interface QuotaWindow {
  model: string;
  /**
   * `false` when the plan does not bundle this model at all. The vendor still
   * answers a percentage for such a row — that is exactly the lie this field
   * exists to suppress — so nothing percentage-shaped is rendered for it.
   */
  intervalIncluded?: boolean;
  weeklyIncluded?: boolean;
  intervalPercent?: number;
  weeklyPercent?: number;
  intervalRemaining?: number;
  intervalTotal?: number;
  weeklyRemaining?: number;
  weeklyTotal?: number;
  intervalResetsAt?: string;
  weeklyResetsAt?: string;
}

export interface PlanQuotaView {
  ok: boolean;
  path: string;
  windows: QuotaWindow[];
  unparsed: boolean;
  /**
   * The vendor's answer, when it answered with an unrecognised shape.
   *
   * The transport's own error string is deliberately not carried here: it is
   * English, internal, and reads as a crash on a page the owner opened to see
   * how much allowance is left.
   */
  rawBody?: string;
}

export interface PlanCardLabels {
  copy: string;
  copied: string;
  copyFailed: string;
  quotaTitle: string;
  interval: string;
  weekly: string;
  resetsAt: string;
  quotaUnavailable: string;
  quotaRaw: string;
  keyTitle: string;
  createKey: string;
  noKeyYet: string;
  keyLabel: string;
  /** Model group → the name a reader recognises, e.g. `video` → 视频生成. */
  modelNames: Record<string, string>;
  /** Shown in place of both windows when the plan bundles none of this model. */
  notInPlan: string;
  /** Shown under the weekly bar when only the 5-hour window is excluded. */
  intervalNotInPlan: string;
  keyEnabled: string;
  keyDisabled: string;
  keyExpires: string;
  keyLastUsed: string;
  keyNeverUsed: string;
  keyStatus: string;
  keyActions: string;
}

export interface PlanCardProps {
  name: string;
  id: string;
  kindLabel: string;
  quota: PlanQuotaView | null;
  /** How many keys this account already holds for this plan. */
  keyCount: number;
  /** The plan's keys, managed by the same component as ordinary keys. */
  keys: ApiKey[];
  /** The usage chart, rendered by the page with the shared usage components. */
  usageSlot?: ReactNode;
  /** The real total for the selected usage range, visible before expanding. */
  usageSummary?: {
    label: string;
    value: string;
    range?: string;
  } | null;
  /** IANA zone for the key rows' timestamps. */
  timeZone?: string;
  endpoints: { label: string; url: string }[];
  labels: PlanCardLabels;
  /**
   * Open on first paint. A single plan opens (there is nothing to scan past);
   * with several plans the page opens as a compact list of headers.
   */
  defaultOpen?: boolean;
}

/** Remaining percentage for the 5-hour window, or null when excluded/unreported. */
function intervalRemainingPercent(w: QuotaWindow): number | null {
  if (w.intervalIncluded === false) return null;
  const direct = percent(w.intervalPercent);
  if (direct !== null) return direct;
  if (
    typeof w.intervalRemaining === "number" &&
    typeof w.intervalTotal === "number" &&
    w.intervalTotal > 0
  ) {
    return Math.max(0, Math.min(100, (w.intervalRemaining / w.intervalTotal) * 100));
  }
  return null;
}

/** Remaining percentage for the weekly window, or null when excluded/unreported. */
function weeklyRemainingPercent(w: QuotaWindow): number | null {
  if (w.weeklyIncluded === false) return null;
  const direct = percent(w.weeklyPercent);
  if (direct !== null) return direct;
  if (
    typeof w.weeklyRemaining === "number" &&
    typeof w.weeklyTotal === "number" &&
    w.weeklyTotal > 0
  ) {
    return Math.max(0, Math.min(100, (w.weeklyRemaining / w.weeklyTotal) * 100));
  }
  return null;
}

/**
 * One line for the collapsed header: the numbers a returning user opens the
 * page to check, so a collapsed card still answers "how much is left".
 */
function headerSummary(
  labels: PlanCardLabels,
  quota: PlanQuotaView | null,
  keyCount: number,
): string {
  const bits: string[] = [];
  if (quota) {
    if (quota.ok && quota.windows.length > 0) {
      for (const w of quota.windows) {
        const percentages = [intervalRemainingPercent(w), weeklyRemainingPercent(w)]
          .filter((v): v is number => v !== null)
          .map((v) => `${Math.round(v)}%`);
        if (percentages.length > 0) {
          bits.push(`${labels.modelNames[w.model] ?? w.model} ${percentages.join(" / ")}`);
        }
      }
    } else {
      bits.push(labels.quotaUnavailable);
    }
  }
  bits.push(keyCount > 0 ? `${labels.keyTitle} ${keyCount}` : labels.noKeyYet);
  return bits.join(" · ");
}

export function PlanCard({
  name,
  id,
  kindLabel,
  quota,
  keyCount,
  keys,
  usageSlot,
  usageSummary,
  timeZone,
  endpoints,
  labels,
  defaultOpen = false,
}: PlanCardProps) {
  const [open, setOpen] = useState(defaultOpen);
  const summary = headerSummary(labels, quota, keyCount);
  const bodyId = `plan-body-${id}`;

  return (
    <Card padded={false}>
      <div className="flex items-center gap-1.5 pr-2.5 sm:pr-3">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          className="flex min-h-11 min-w-0 flex-1 items-start gap-1.5 px-2.5 py-1.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:min-h-9 sm:items-center"
        >
          <ChevronDown
            className={cn(
              "mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform sm:mt-0",
              !open && "-rotate-90",
            )}
          />
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="min-w-0 break-words font-medium text-foreground">{name}</span>
              <Badge tone="neutral">{kindLabel}</Badge>
            </span>
            {!open && (
              <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                <span className="min-w-0 break-words">{summary}</span>
                {usageSummary && (
                  <span className="min-w-0 break-words">
                    {usageSummary.label}{" "}
                    <span className="font-mono text-foreground">{usageSummary.value}</span>
                    {usageSummary.range ? <span> · {usageSummary.range}</span> : null}
                  </span>
                )}
              </span>
            )}
          </span>
        </button>
        <div className="shrink-0">
          <CreateKeyButton
            allocation={null}
            narrowable={false}
            planId={id}
            label={labels.createKey}
          />
        </div>
      </div>

      {open && (
        <div
          id={bodyId}
          className="space-y-1.5 border-t border-border px-2.5 py-2 sm:px-3 [&>*:first-child]:border-t-0 [&>*:first-child]:pt-0"
        >
          {/* Quota on the left and the two call addresses on the right: they
              are read together ("how much is left, and where do I point the
              client"), and stacking them cost a full row of vertical space. */}
          <div
            className={cn(
              "grid gap-1.5 border-t border-border pt-1.5",
              quota
                ? "lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-3"
                : "sm:grid-cols-2",
            )}
          >
            <QuotaPanel quota={quota} labels={labels} />
            <div
              className={cn(
                "grid gap-1",
                quota &&
                  "border-t border-border pt-1.5 lg:border-l lg:border-t-0 lg:pl-3 lg:pt-0",
              )}
            >
              {endpoints.map((endpoint) => (
                <EndpointBox key={endpoint.url} endpoint={endpoint} labels={labels} />
              ))}
            </div>
          </div>

          {usageSlot && <div className="border-t border-border pt-1.5">{usageSlot}</div>}

          <div className="space-y-1 border-t border-border pt-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="text-xs font-medium">{labels.keyTitle}</span>
              {keyCount > 0 ? (
                <Badge tone="success">{keyCount}</Badge>
              ) : (
                <span className="text-xs text-muted-foreground">{labels.noKeyYet}</span>
              )}
            </div>

            {keys.length > 0 && (
              // Same responsive shape as the dashboard's own key table: the card
              // is narrow on a phone, so the two date columns drop out below `md`
              // and `lg` instead of squeezing every label onto three lines.
              <div className="overflow-x-auto">
                <Table bare className="[&_td]:py-1.5 [&_th]:py-1.5">
                  <THead>
                    <TR>
                      <TH className="whitespace-nowrap">{labels.keyLabel}</TH>
                      <TH className="whitespace-nowrap">{labels.keyStatus}</TH>
                      <TH className="hidden whitespace-nowrap md:table-cell">{labels.keyLastUsed}</TH>
                      <TH className="hidden whitespace-nowrap lg:table-cell">{labels.keyExpires}</TH>
                      <TH className="whitespace-nowrap">{labels.keyActions}</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {keys.map((key) => (
                      <TR key={key.id}>
                        <TD>
                          <div className="font-medium">{key.label}</div>
                        </TD>
                        <TD className="whitespace-nowrap text-muted-foreground">
                          {key.enabled ? labels.keyEnabled : labels.keyDisabled}
                        </TD>
                        <TD className="hidden whitespace-nowrap text-muted-foreground md:table-cell">
                          {key.lastUsedAt ? key.lastUsedAt.slice(0, 10) : labels.keyNeverUsed}
                        </TD>
                        <TD className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">
                          {key.expiresAt ? key.expiresAt.slice(0, 10) : "—"}
                        </TD>
                        <TD>
                          <UserKeyActions apiKey={key} timeZone={timeZone} />
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function percent(v: number | undefined): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return Math.max(0, Math.min(100, v));
}

function QuotaBar({ label, value }: { label: string; value: number }) {
  // Low remaining quota is the bad end here, so the ramp runs the other way
  // from the spend bars: under 10% is a warning, under 30% a caution.
  const tone: ProgressTone = value <= 10 ? "danger" : value <= 30 ? "warn" : "primary";
  // One row per window: label, bar and percentage share the same baseline,
  // which is half the height of a two-row bar.
  return (
    <div className="flex items-center gap-1.5 text-xs">
      <span className="w-20 shrink-0 break-words text-muted-foreground" title={label}>
        {label}
      </span>
      <ProgressBar pct={value} tone={tone} className="min-w-0 flex-1" />
      <span className="w-9 shrink-0 text-right font-mono text-foreground">
        {Math.round(value)}%
      </span>
    </div>
  );
}

function QuotaPanel({ quota, labels }: { quota: PlanQuotaView | null; labels: PlanCardLabels }) {
  if (!quota) return null;

  if (!quota.ok || quota.windows.length === 0) {
    // `quota.error` is the transport's own English — "fetch failed", an HTTP
    // status line — and it reads as a crash rather than as a plan state. The
    // vendor's body is shown only when the vendor *did* answer and the shape
    // was unrecognised: that JSON is the one thing that explains the gap.
    return (
      <div className="space-y-1.5 text-xs text-muted-foreground">
        <p>{labels.quotaUnavailable}</p>
        {quota.unparsed && quota.rawBody && (
          <>
            <p className="mt-2 font-medium">{labels.quotaRaw}</p>
            <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs">
              {quota.rawBody}
            </pre>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {labels.quotaTitle}
      </p>
      <div
        className={cn(
          "grid gap-x-3 gap-y-1",
          quota.windows.length > 1 && "sm:grid-cols-2",
        )}
      >
        {quota.windows.map((w) => (
          <QuotaRow key={w.model} window={w} labels={labels} />
        ))}
      </div>
    </div>
  );
}

/**
 * One model group's windows.
 *
 * The two windows are decided separately, because the vendor excludes them
 * separately: a plan can bundle text and not video, and it is the per-window
 * `status` that says so. A window the plan does not include is reported as
 * such instead of as a percentage — its percentage is 100 for every excluded
 * model, which is the one number it must never show.
 */
function QuotaRow({ window: w, labels }: { window: QuotaWindow; labels: PlanCardLabels }) {
  const excluded = w.intervalIncluded === false && w.weeklyIncluded === false;

  const interval = intervalRemainingPercent(w);
  const weekly = weeklyRemainingPercent(w);

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
        <span className="min-w-0 break-words text-xs font-medium text-foreground">
          {labels.modelNames[w.model] ?? w.model}
        </span>
        {w.intervalResetsAt && !excluded && (
          <span className="min-w-0 break-words text-xs text-muted-foreground">
            {labels.resetsAt} {new Date(w.intervalResetsAt).toLocaleString()}
          </span>
        )}
      </div>

      {excluded ? (
        <p className="text-xs text-muted-foreground">{labels.notInPlan}</p>
      ) : (
        <>
          {interval !== null && <QuotaBar label={labels.interval} value={interval} />}
          {weekly !== null && <QuotaBar label={labels.weekly} value={weekly} />}
          {w.intervalIncluded === false && (
            <p className="text-xs text-muted-foreground">{labels.intervalNotInPlan}</p>
          )}
        </>
      )}
    </div>
  );
}

function EndpointBox({
  endpoint,
  labels,
}: {
  endpoint: { label: string; url: string };
  labels: PlanCardLabels;
}) {
  const { status, copy } = useCopyFeedback();
  const copied = status === "copied";
  const failed = status === "failed";

  return (
    <div className="min-w-0 space-y-1">
      <div className="flex min-w-0 items-start gap-2 rounded-md bg-muted/40 px-2 py-1">
        {/* No `uppercase`: the label names a path, and `/anthropic` rendered as
            `/ANTHROPIC` is a different string from the one the user must call. */}
        <span className="shrink-0 pt-0.5 text-xs text-muted-foreground">{endpoint.label}</span>
        <code
          className="min-w-0 flex-1 select-all break-all pt-0.5 font-mono text-xs leading-5 text-foreground"
          title={endpoint.url}
        >
          {endpoint.url}
        </code>
        <button
          type="button"
          aria-label={copied ? labels.copied : labels.copy}
          title={copied ? labels.copied : labels.copy}
          aria-busy={status === "copying" || undefined}
          onClick={() => void copy(endpoint.url)}
          className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-success" aria-hidden />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden />
          )}
        </button>
      </div>
      {failed && <CopyFeedback message={labels.copyFailed} className="px-2" />}
    </div>
  );
}
