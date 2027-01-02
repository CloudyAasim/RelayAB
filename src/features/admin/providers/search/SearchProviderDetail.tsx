"use client";

import type { ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { ProviderDetailFrame } from "@/components/shared/ProviderDetailFrame";
import { ProviderEnableSwitch } from "@/components/shared/ProviderEnableSwitch";
import { useT } from "@/components/i18n/I18nProvider";
import { SearchProviderActions } from "./SearchProviderActions";
import type { SearchProviderRow, SearchTemplateOption } from "./SearchProviderForm";
import type { SpecDrift } from "@/lib/search/drift";

/**
 * A search backend's read-only preview: the real enable switch in the frame,
 * the unified search/test/default/edit/delete actions on top, and the facts an
 * operator needs to understand the row. When the row is enabled but cannot
 * answer, the resolver's own reason is stated out loud, so "enabled" is never
 * mistaken for "usable".
 */
export function SearchProviderDetail({
  provider,
  templates,
  isDefault,
  unusableReason,
  specBadge,
  kindText,
}: {
  provider: SearchProviderRow;
  templates?: SearchTemplateOption[];
  isDefault: boolean;
  unusableReason: string | null;
  specBadge: ReactNode;
  kindText: string;
  /** Retained for callers; the supplied spec badge already carries the drift summary. */
  drift: SpecDrift | null;
}) {
  const t = useT();

  return (
    <ProviderDetailFrame
      name={provider.name}
      status={<ProviderEnableSwitch kind="search" id={provider.id} enabled={provider.enabled} />}
      actions={
        <SearchProviderActions
          provider={provider}
          templates={templates}
          isDefault={isDefault}
        />
      }
      addressLabel={t("admin.searchProviders.baseUrl")}
      address={provider.baseUrl}
      keyLabel={t("admin.providers.ws.key")}
      keyConfigured={provider.hasApiKey}
      keyConfiguredText={t("admin.providers.ws.keyConfigured")}
      keyMissingText={t("admin.providers.ws.keyMissing")}
    >
      <div className="space-y-2">
        {unusableReason && (
          <p className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-warning">
            {unusableReason}
          </p>
        )}
        <p className="text-xs font-medium text-muted-foreground">{t("admin.searchProviders.serviceId")}</p>
        <code className="block break-all rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{provider.serviceId || "—"}</code>
        <p className="text-xs font-medium text-muted-foreground">{t("admin.searchProviders.kind")}</p>
        <Badge tone="neutral">{kindText}</Badge>
        <p className="text-xs font-medium text-muted-foreground">{t("admin.searchProviders.creditsPerCall")}</p>
        <span className="font-mono text-xs tabular-nums text-foreground">{provider.creditsPerCall}</span>
        <p className="text-xs font-medium text-muted-foreground">{t("admin.searchProviders.spec")}</p>
        {specBadge}
      </div>
    </ProviderDetailFrame>
  );
}
