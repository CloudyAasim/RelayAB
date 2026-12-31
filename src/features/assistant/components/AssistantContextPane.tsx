"use client";

import { Settings } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { useT } from "@/components/i18n/I18nProvider";

export function AssistantContextPane({
  modelLabel,
  hasPending,
  pendingCount,
  onOpenPending,
  onOpenSettings,
}: {
  modelLabel: string;
  hasPending: boolean;
  pendingCount: number;
  onOpenPending: () => void;
  onOpenSettings: () => void;
}) {
  const t = useT();
  return (
    <aside className="hidden w-64 shrink-0 flex-col border-l border-border bg-sidebar/60 p-3 lg:flex">
      <div className="space-y-5">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.1em] text-muted-foreground">
            {t("assistant.settings.model")}
          </p>
          <p className="mt-1.5 break-all text-sm font-medium text-foreground" title={modelLabel}>
            {modelLabel || "—"}
          </p>
        </div>
        <div className="space-y-2 border-t border-border pt-4">
          {hasPending && (
            <Button type="button" variant="outline" className="w-full justify-start" onClick={onOpenPending}>
              {t("actions.titleShort")}
              {pendingCount > 0 && (
                <Badge tone="warning" className="ml-auto">
                  {pendingCount}
                </Badge>
              )}
            </Button>
          )}
          <Button type="button" variant="outline" className="w-full justify-start" onClick={onOpenSettings}>
            <Settings className="mr-2 h-4 w-4" aria-hidden />
            {t("assistant.settings.title")}
          </Button>
        </div>
        <div className="border-t border-border pt-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t("assistant.secureKey.hint")}
          </p>
        </div>
      </div>
    </aside>
  );
}
