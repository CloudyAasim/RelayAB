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
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Check, Copy, KeyRound, Loader2, Sparkles } from "lucide-react";
import type { PlanUsageSummary } from "@/lib/plans/usage";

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
  rawBody?: string;
  error?: string;
}

export interface PlanKeyView {
  id: string;
  label: string;
  prefix: string;
  enabled: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export interface PlanUsageView {
  today: PlanUsageSummary;
  week: PlanUsageSummary;
  all: PlanUsageSummary;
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
  creating: string;
  keyOnce: string;
  keyDone: string;
  noKeyYet: string;
  keyLabel: string;
  /** Model group → the name a reader recognises, e.g. `video` → 视频生成. */
  modelNames: Record<string, string>;
  /** Shown in place of both windows when the plan bundles none of this model. */
  notInPlan: string;
  /** Shown under the weekly bar when only the 5-hour window is excluded. */
  intervalNotInPlan: string;
  usageTitle: string;
  usageToday: string;
  usage7d: string;
  usageAll: string;
  usageRequests: string;
  usageFromVendor: string;
  keyEnable: string;
  keyDisable: string;
  keyDelete: string;
  keyDeleteConfirm: string;
  keyExpires: string;
  keyLastUsed: string;
  keyNeverUsed: string;
}

export interface PlanCardProps {
  name: string;
  id: string;
  kindLabel: string;
  quota: PlanQuotaView | null;
  /** How many keys this account already holds for this plan. */
  keyCount: number;
  keys: PlanKeyView[];
  usage: PlanUsageView | null;
  endpoints: { label: string; url: string; example?: string }[];
  labels: PlanCardLabels;
  notes: { auth: string; billing: string; client: string };
}

export function PlanCard({
  name,
  id,
  kindLabel,
  quota,
  keyCount,
  keys,
  usage,
  endpoints,
  labels,
  notes,
}: PlanCardProps) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [plainKey, setPlainKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  async function manageKey(keyId: string, action: "toggle" | "delete", enabled?: boolean) {
    if (action === "delete" && !confirm(labels.keyDeleteConfirm)) return;
    setBusyKey(keyId);
    setError(null);
    try {
      const res = await fetch(`/api/user/plans/${id}/keys/${keyId}`, {
        method: action === "delete" ? "DELETE" : "PATCH",
        headers: { "Content-Type": "application/json" },
        ...(action === "delete" ? {} : { body: JSON.stringify({ enabled }) }),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(data.error?.message ?? "failed");
        return;
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed");
    } finally {
      setBusyKey(null);
    }
  }

  async function createKey() {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch(`/api/user/plans/${id}/keys`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: name }),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(data.error?.message ?? "failed");
        return;
      }
      setPlainKey(data.data?.plainKey ?? null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed");
    } finally {
      setCreating(false);
    }
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{name}</h3>
        <Badge tone="neutral">{kindLabel}</Badge>
      </div>

      <QuotaPanel quota={quota} labels={labels} />

      <div className="space-y-4">
        {endpoints.map((endpoint) => (
          <EndpointBox key={endpoint.url} endpoint={endpoint} labels={labels} />
        ))}
      </div>

      {usage && <UsagePanel usage={usage} labels={labels} />}

      <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-xs font-medium">{labels.keyTitle}</span>
          {keyCount > 0 ? (
            <Badge tone="success">{keyCount}</Badge>
          ) : (
            <span className="text-xs text-muted-foreground">{labels.noKeyYet}</span>
          )}
          <Button size="sm" variant="secondary" className="ml-auto" onClick={createKey} disabled={creating}>
            {creating ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1 h-3.5 w-3.5" />}
            {creating ? labels.creating : labels.createKey}
          </Button>
        </div>
        {error && <p className="text-xs text-destructive break-words">{error}</p>}
        {plainKey && (
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">{labels.keyOnce}</p>
            <code className="block select-all break-all rounded-md border border-primary/30 bg-primary/[0.04] px-2.5 py-2 font-mono text-xs">
              {plainKey}
            </code>
            <CopyLine value={plainKey} labels={labels} />
          </div>
        )}
        {keys.length > 0 && (
          <ul className="divide-y divide-border rounded-md border border-border">
            {keys.map((key) => (
              <li key={key.id} className="flex flex-wrap items-center gap-2 px-2.5 py-2 text-xs">
                <span className={key.enabled ? "font-medium" : "font-medium text-muted-foreground line-through"}>
                  {key.label}
                </span>
                <code className="font-mono text-muted-foreground">{key.prefix}…</code>
                <span className="text-muted-foreground">
                  {key.lastUsedAt
                    ? `${labels.keyLastUsed} ${key.lastUsedAt.slice(0, 10)}`
                    : labels.keyNeverUsed}
                </span>
                {key.expiresAt && (
                  <span className="text-muted-foreground">
                    {labels.keyExpires} {key.expiresAt.slice(0, 10)}
                  </span>
                )}
                <span className="ml-auto flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyKey === key.id}
                    onClick={() => manageKey(key.id, "toggle", !key.enabled)}
                  >
                    {key.enabled ? labels.keyDisable : labels.keyEnable}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyKey === key.id}
                    onClick={() => manageKey(key.id, "delete")}
                  >
                    {labels.keyDelete}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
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

function CopyLine({ value, labels }: { value: string; labels: PlanCardLabels }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          alert(labels.copyFailed);
        }
      }}
    >
      {copied ? <Check className="mr-1 h-3.5 w-3.5" /> : <Copy className="mr-1 h-3.5 w-3.5" />}
      {copied ? labels.copied : labels.copy}
    </Button>
  );
}

function percent(v: number | undefined): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return Math.max(0, Math.min(100, v));
}

function QuotaBar({ label, value }: { label: string; value: number }) {
  const tone = value <= 10 ? "bg-destructive" : value <= 30 ? "bg-warning" : "bg-primary";
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono text-foreground">{Math.round(value)}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

function QuotaPanel({ quota, labels }: { quota: PlanQuotaView | null; labels: PlanCardLabels }) {
  if (!quota) return null;

  if (!quota.ok || quota.windows.length === 0) {
    return (
      <div className="rounded-md border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
        <p>{labels.quotaUnavailable}</p>
        {(quota.error || quota.rawBody) && (
          <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs">
            {quota.error ?? quota.rawBody}
          </pre>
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
        <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {endpoint.label}
        </span>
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

/**
 * What this plan actually served, as the vendor reported it.
 *
 * Deliberately separate from the quota bars above: quota is what the vendor says
 * is left, usage is what the calls spent. Neither is the relay's credit ledger,
 * and this panel never shows that number.
 */
function UsagePanel({ usage, labels }: { usage: PlanUsageView; labels: PlanCardLabels }) {
  const rows = [
    [labels.usageToday, usage.today],
    [labels.usage7d, usage.week],
    [labels.usageAll, usage.all],
  ] as const;
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {labels.usageTitle}
        </p>
        <span className="text-xs text-muted-foreground">{labels.usageFromVendor}</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {rows.map(([label, value]) => (
          <div key={label} className="rounded border border-border/60 px-2 py-1.5">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="font-mono text-sm">{formatTokens(value.totalTokens)}</p>
            <p className="text-xs text-muted-foreground">
              {labels.usageRequests}: {formatTokens(value.requests)}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function formatTokens(n: number): string {
  return new Intl.NumberFormat().format(n);
}
