/**
 * AccountsShell — the shared frame for the three account screens.
 *
 * Users, groups and keys answer one question from three sides: who may use this
 * deployment, what scope do they get, and with which credential. They used to
 * be three separate sidebar entries, which meant an operator granting a key
 * walked back to the sidebar twice per account. One heading and one tab bar
 * make the switch a click.
 *
 * Each tab keeps its own route — and therefore its own data loading, its own
 * table and its own action endpoint — the same way `ProvidersShell` does it.
 * This shell only supplies the frame and the switch.
 */
import Link from "next/link";
import type { ReactNode } from "react";

import { SectionPageLayout } from "@/components/layouts";
import { getT } from "@/lib/i18n/server";
import { cn } from "@/lib/utils";

export type AccountsTab = "users" | "groups" | "keys";

const TABS: { key: AccountsTab; href: string; labelKey: string }[] = [
  { key: "users", href: "/admin/accounts/users", labelKey: "admin.accounts.tabs.users" },
  { key: "groups", href: "/admin/accounts/groups", labelKey: "admin.accounts.tabs.groups" },
  { key: "keys", href: "/admin/accounts/keys", labelKey: "admin.accounts.tabs.keys" },
];

export async function AccountsShell({
  active,
  actions,
  description,
  children,
}: {
  active: AccountsTab;
  actions?: ReactNode;
  /** One sentence under the heading; omitted by views that state their own. */
  description?: ReactNode;
  children: ReactNode;
}) {
  const { t } = await getT();

  return (
    <SectionPageLayout headerInline>
      <SectionPageLayout.Title>{t("admin.accounts.hub.title")}</SectionPageLayout.Title>
      {description != null && (
        <SectionPageLayout.Description>{description}</SectionPageLayout.Description>
      )}
      <SectionPageLayout.Actions>{actions}</SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <nav aria-label={t("admin.accounts.tabs.label")} className="mb-6 border-b border-border">
          <div className="flex gap-4 overflow-x-auto">
            {TABS.map((tab) => {
              const isActive = tab.key === active;
              return (
                <Link
                  key={tab.key}
                  href={tab.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "-mb-px inline-flex h-11 items-center border-b-2 text-sm transition-colors",
                    isActive
                      ? "border-primary font-medium text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t(tab.labelKey)}
                </Link>
              );
            })}
          </div>
        </nav>
        {children}
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
