"use client";

/**
 * One plan, as its owner sees it.
 *
 * A client component only because of the copy button: the surrounding page is
 * a server component and cannot hold state (see `models/page.tsx` — a server
 * component that did passed every type check and was still refused by
 * `next build`).
 */
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Check, Copy } from "lucide-react";

export interface PlanCardLabels {
  baseUrl: string;
  copy: string;
  copied: string;
  copyFailed: string;
}

export interface PlanCardProps {
  name: string;
  kindLabel: string;
  /** Already absolute: `${publicBase}/v1/plans/<planId>`. */
  url: string;
  hint: string;
  labels: PlanCardLabels;
}

export function PlanCard({ name, kindLabel, url, hint, labels }: PlanCardProps) {
  const [copied, setCopied] = useState(false);

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{name}</h3>
        <Badge tone="neutral">{kindLabel}</Badge>
      </div>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {labels.baseUrl}
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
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
        <code className="mt-2 block select-all break-all font-mono text-sm text-foreground">
          {url}
        </code>
      </div>

      <p className="text-xs text-muted-foreground">{hint}</p>
    </Card>
  );
}
