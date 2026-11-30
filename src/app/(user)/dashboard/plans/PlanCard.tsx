"use client";

/**
 * One plan, as its owner sees it.
 *
 * The card is the whole client setup — the two protocol bases a passthrough
 * gateway exposes, the credential rule, and what the plan does not bill — because
 * the page that used to hand out a single Base URL left the reader to work out
 * how their client's paths line up with the vendor's.
 *
 * A client component only because of the copy buttons: the surrounding page is
 * a server component and cannot hold state (see `models/page.tsx` — a server
 * component that did passed every type check and was still refused by
 * `next build`).
 */
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Check, Copy, KeyRound, Terminal, Wallet } from "lucide-react";

/** One address the client may be pointed at, and an example of a full call. */
export interface PlanEndpoint {
  label: string;
  /** Already absolute and copyable. */
  url: string;
  /** One line under the box, e.g. the same address with a vendor path appended. */
  example?: string;
}

export interface PlanCardLabels {
  copy: string;
  copied: string;
  copyFailed: string;
}

export interface PlanCardProps {
  name: string;
  /** The id in the route: `/v1/plans/<id>`. */
  id: string;
  idLabel: string;
  kindLabel: string;
  endpoints: PlanEndpoint[];
  labels: PlanCardLabels;
  /**
   * Statements shared with the documentation page rather than restated here,
   * so that the two places cannot drift apart.
   */
  notes: { auth: string; billing: string; client: string };
}

export function PlanCard({
  name,
  id,
  idLabel,
  kindLabel,
  endpoints,
  labels,
  notes,
}: PlanCardProps) {
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{name}</h3>
        <Badge tone="neutral">{kindLabel}</Badge>
        <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          {idLabel}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
            {id}
          </code>
        </span>
      </div>

      <div className="space-y-4">
        {endpoints.map((endpoint) => (
          <EndpointBox key={endpoint.url} endpoint={endpoint} labels={labels} />
        ))}
      </div>

      <div className="space-y-2 border-t border-border pt-3 text-xs text-muted-foreground">
        <p className="flex gap-2">
          <KeyRound className="mt-px h-3.5 w-3.5 shrink-0" />
          <span>{notes.auth}</span>
        </p>
        <p className="flex gap-2">
          <Wallet className="mt-px h-3.5 w-3.5 shrink-0" />
          <span>{notes.billing}</span>
        </p>
        <p className="flex gap-2">
          <Terminal className="mt-px h-3.5 w-3.5 shrink-0" />
          <span>{notes.client}</span>
        </p>
      </div>
    </Card>
  );
}

/**
 * A labelled address with its own copy button.
 *
 * State per row, not per card: one "Copied" that lights up next to three
 * different addresses would not say which one landed in the clipboard.
 */
function EndpointBox({ endpoint, labels }: { endpoint: PlanEndpoint; labels: PlanCardLabels }) {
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
      {endpoint.example && (
        <p className="text-xs text-muted-foreground">{endpoint.example}</p>
      )}
    </div>
  );
}
