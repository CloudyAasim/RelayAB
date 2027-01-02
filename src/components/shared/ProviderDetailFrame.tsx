import type { ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";

/**
 * One provider's detail panel: identity + status + real actions on top, the
 * API address and whether a key is configured (never the key itself), then the
 * kind-specific models / capabilities / endpoints below.
 */
export function ProviderDetailFrame({
  name,
  status,
  actions,
  addressLabel,
  address,
  keyLabel,
  keyConfigured,
  keyConfiguredText,
  keyMissingText,
  addressAction,
  keyAction,
  children,
}: {
  name: string;
  status?: ReactNode;
  actions?: ReactNode;
  addressLabel: string;
  address?: string | null;
  /** Omit the whole key row for kinds that hold no credential (e.g. local pools). */
  keyLabel?: string;
  keyConfigured?: boolean;
  keyConfiguredText?: string;
  keyMissingText?: string;
  /** Real trailing controls for the address / key rows (never placeholders). */
  addressAction?: ReactNode;
  keyAction?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="provider-detail-name" className="min-w-0 break-words text-lg font-semibold text-foreground">{name}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {status}
          {actions}
        </div>
      </div>
      <dl className="space-y-3">
        <div className="min-w-0 space-y-1">
          <dt className="text-xs text-muted-foreground">{addressLabel}</dt>
          <dd className="flex items-center gap-2 rounded-md bg-muted/40 px-3 py-2">
            <span className="min-w-0 flex-1 break-all font-mono text-xs text-foreground">{address || "—"}</span>
            {addressAction}
          </dd>
        </div>
        {keyLabel != null && (
          <div className="min-w-0 space-y-1">
            <dt className="text-xs text-muted-foreground">{keyLabel}</dt>
            <dd className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-3 py-2">
              <Badge tone={keyConfigured ? "success" : "neutral"}>
                {keyConfigured ? keyConfiguredText : keyMissingText}
              </Badge>
              {keyAction}
            </dd>
          </div>
        )}
      </dl>
      {children}
    </div>
  );
}