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
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ProgressBar, type ProgressTone } from "@/components/ui/ProgressBar";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Check, Copy, KeyRound } from "lucide-react";
import type { ReactNode } from "react";
import type { ApiKey } from "@/lib/db/types";
import { UserKeyActions } from "../UserKeyActions";
import { CreateKeyButton } from "../CreateKeyButton";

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
  usageTitle: string;
  keyEnabled: string;
  keyDisabled: string;
  keyExpires: string;
  keyLastUsed: string;
  keyNeverUsed: string;
  keyStatus: string;
  keyActions: string;
  /** Label beside a local plan's public model name. */
  modelName: string;
}

export interface PlanCardProps {
  name: string;
  id: string;
  kindLabel: string;
  /** A local plan's public model name; absent on passthrough plans. */
  modelName?: string;
  quota: PlanQuotaView | null;
  /** How many keys this account already holds for this plan. */
  keyCount: number;
  /** The plan's keys, managed by the same component as ordinary keys. */
  keys: ApiKey[];
  /** The usage chart, rendered by the page with the shared usage components. */
  usageSlot?: ReactNode;
  /** IANA zone for the key rows' timestamps. */
  timeZone?: string;
  endpoints: { label: string; url: string; example?: string }[];
  labels: PlanCardLabels;
  notes: { auth: string; billing: string; client: string };
}

export function PlanCard({
  name,
  id,
  kindLabel,
  modelName,
  quota,
  keyCount,
  keys,
  usageSlot,
  timeZone,
  endpoints,
  labels,
  notes,
}: PlanCardProps) {

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{name}</h3>
        <Badge tone="neutral">{kindLabel}</Badge>
      </div>

      {modelName && (
        <p className="text-sm text-muted-foreground">
          {labels.modelName}:{" "}
          <code className="select-all font-mono text-foreground">{modelName}</code>
        </p>
      )}

      <QuotaPanel quota={quota} labels={labels} />

      <div className="space-y-4">
        {endpoints.map((endpoint) => (
          <EndpointBox key={endpoint.url} endpoint={endpoint} labels={labels} />
        ))}
      </div>

      {usageSlot && (
        <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {labels.usageTitle}
          </p>
          {usageSlot}
        </div>
      )}

      <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-xs font-medium">{labels.keyTitle}</span>
          {keyCount > 0 ? (
            <Badge tone="success">{keyCount}</Badge>
          ) : (
            <span className="text-xs text-muted-foreground">{labels.noKeyYet}</span>
          )}
          <span className="ml-auto">
            <CreateKeyButton
              allocation={null}
              endpoint={`/api/user/plans/${id}/keys`}
              label={labels.createKey}
            />
          </span>
        </div>

        {keys.length > 0 && (
          // Same responsive shape as the dashboard's own key table: the card
          // is narrow on a phone, so the two date columns drop out below `md`
          // and `lg` instead of squeezing every label onto three lines. The
          // negative margin lets the table scroll edge-to-edge inside the card
          // padding when it still does not fit.
          <div className="overflow-x-auto -mx-3 sm:mx-0">
            <Table bare>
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

      <div className="space-y-2 border-t border-border pt-3 text-xs text-muted-foreground">
        <p>{notes.auth}</p>
        <p>{notes.billing}</p>
        <p>{notes.client}</p>
      </div>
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
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono text-foreground">{Math.round(value)}%</span>
      </div>
      <ProgressBar pct={value} tone={tone} />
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
      <div className="rounded-md border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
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
    <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {labels.quotaTitle}
      </p>
      {quota.windows.map((w) => (
        <QuotaRow key={w.model} window={w} labels={labels} />
      ))}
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

  const interval =
    w.intervalIncluded === false
      ? null
      : percent(w.intervalPercent) ??
        (typeof w.intervalRemaining === "number" &&
        typeof w.intervalTotal === "number" &&
        w.intervalTotal > 0
          ? Math.max(0, Math.min(100, (w.intervalRemaining / w.intervalTotal) * 100))
          : null);

  const weekly = w.weeklyIncluded === false ? null : percent(w.weeklyPercent);
  const weeklyCount =
    weekly === null &&
    w.weeklyIncluded !== false &&
    typeof w.weeklyRemaining === "number" &&
    typeof w.weeklyTotal === "number" &&
    w.weeklyTotal > 0
      ? Math.max(0, Math.min(100, (w.weeklyRemaining / w.weeklyTotal) * 100))
      : null;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-foreground">
          {labels.modelNames[w.model] ?? w.model}
        </span>
        {w.intervalResetsAt && !excluded && (
          <span className="text-xs text-muted-foreground">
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
          {weekly === null && weeklyCount !== null && (
            <QuotaBar label={labels.weekly} value={weeklyCount} />
          )}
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
  endpoint: { label: string; url: string; example?: string };
  labels: PlanCardLabels;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* No `uppercase`: the label names a path, and `/anthropic` rendered as
            `/ANTHROPIC` is a different string from the one the user must call. */}
        <span className="text-xs font-medium text-muted-foreground">{endpoint.label}</span>
        <Button
          size="sm"
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(endpoint.url);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              alert(labels.copyFailed);
            }
          }}
        >
          {copied ? (
            <>
              <Check className="mr-1 h-3.5 w-3.5" />
              {labels.copied}
            </>
          ) : (
            <>
              <Copy className="mr-1 h-3.5 w-3.5" />
              {labels.copy}
            </>
          )}
        </Button>
      </div>
      <code className="block select-all break-all rounded-md border border-border bg-muted/40 px-2.5 py-2 font-mono text-sm text-foreground">
        {endpoint.url}
      </code>
      {endpoint.example && <p className="text-xs text-muted-foreground">{endpoint.example}</p>}
    </div>
  );
}
