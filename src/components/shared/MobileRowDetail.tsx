"use client";

import type { ReactNode } from "react";
import { TD } from "@/components/ui/Table";
import { useT } from "@/components/i18n/I18nProvider";

/**
 * A phone-only expansion cell for a ledger row: the summary row stays narrow
 * (name / status / actions) and the fields the desktop shows in extra columns
 * fold into a native <details> here. One DOM, no second list component, no
 * conflicting ids; the browser owns the toggle and its focus.
 */
export function MobileRowDetail({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <TD data-role="detail" className="md:hidden">
      <details className="group">
        <summary className="cursor-pointer list-none text-xs font-medium text-primary underline-offset-2 hover:underline">
          {t("common.details")}
        </summary>
        <dl className="mt-1.5 space-y-1 break-words text-xs">{children}</dl>
      </details>
    </TD>
  );
}

export function DetailItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right text-foreground">{children}</dd>
    </div>
  );
}
