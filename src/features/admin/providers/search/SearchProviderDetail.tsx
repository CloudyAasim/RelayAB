"use client";

import { useRef, type ReactNode } from "react";
import { KeyRound, Settings } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { ProviderDetailFrame } from "@/components/shared/ProviderDetailFrame";
import { ProviderEnableSwitch } from "@/components/shared/ProviderEnableSwitch";
import { useT } from "@/components/i18n/I18nProvider";
import { SearchProviderActions, type SearchProviderActionsHandle } from "./SearchProviderActions";
import type { SearchProviderRow, SearchTemplateOption } from "./SearchProviderForm";
import type { SpecDrift } from "@/lib/search/drift";

/**
 * A search backend's detail: the real enable switch in the frame, edit/test/
 * default/delete actions, address and key rows with real trailing controls,
 * and — when the row is enabled but cannot answer — the resolver's own reason
 * said out loud, so "enabled" is never mistaken for "usable".
 */
export function SearchProviderDetail({
  provider,
  templates,
  isDefault,
  unusableReason,
  specBadge,
  kindText,
  drift,
}: {
  provider: SearchProviderRow;
  templates?: SearchTemplateOption[];
  isDefault: boolean;
  unusableReason: string | null;
  specBadge: ReactNode;
  kindText: string;
  /** The stored spec against its template; a drift offers a one-click fix. */
  drift: SpecDrift | null;
}) {
  const t = useT();
  const actions = useRef<SearchProviderActionsHandle>(null);
  const openEdit = () => actions.current?.openEdit();

  return (
    <ProviderDetailFrame
      name={provider.name}
      status={<ProviderEnableSwitch kind="search" id={provider.id} enabled={provider.enabled} />}
      actions={
        <SearchProviderActions
          ref={actions}
          provider={provider}
          templates={templates}
          isDefault={isDefault}
        />
      }
      addressLabel={t("admin.searchProviders.baseUrl")}
      address={provider.baseUrl}
      addressAction={
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-10 w-10 shrink-0"
          title={t("common.edit")}
          aria-label={t("common.edit")}
          onClick={openEdit}
        >
          <Settings className="h-4 w-4" aria-hidden />
        </Button>
      }
      keyLabel={t("admin.providers.ws.key")}
      keyConfigured={provider.hasApiKey}
      keyConfiguredText={t("admin.providers.ws.keyConfigured")}
      keyMissingText={t("admin.providers.ws.keyMissing")}
      keyAction={
        <span className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-10 w-10"
            title={t("admin.providers.ws.key")}
            aria-label={t("admin.providers.ws.key")}
            onClick={openEdit}
          >
            <KeyRound className="h-4 w-4" aria-hidden />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => actions.current?.runTest()}
          >
            {t("admin.searchProviders.test")}
          </Button>
        </span>
      }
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
        {drift?.kind === "differs" && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => actions.current?.openEditWithTemplate(drift.templateId)}
          >
            {t("admin.searchProviders.drift.applyTemplate")}
          </Button>
        )}
      </div>
    </ProviderDetailFrame>
  );
}