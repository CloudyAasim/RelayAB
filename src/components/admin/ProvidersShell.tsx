/**
 * ProvidersShell — the shared frame for the three provider screens.
 *
 * Text providers, media providers and search providers are three views of
 * one thing — "what this deployment can serve, and what it costs" — so they
 * live behind a single heading and one tab bar instead of three separate
 * sidebar entries. Each view keeps its own route (and therefore its own data
 * loading and table), which is what the source-level tests and the docs links
 * already point at; this shell only supplies the frame and the switch.
 *
 * The switch is plain links, the same idiom as `UsageViewTabs`: a tab is a
 * navigation, not client state, so it prefetches and works without JS.
 */
import Link from "next/link";
import type { ReactNode } from "react";

import { SectionPageLayout } from "@/components/layouts";
import { getT } from "@/lib/i18n/server";
import { cn } from "@/lib/utils";

export type ProvidersTab = "models" | "media" | "search" | "others" | "plans";

const TABS: { key: ProvidersTab; href: string; labelKey: string }[] = [
  { key: "models", href: "/admin/providers", labelKey: "admin.providers.tabs.models" },
  { key: "media", href: "/admin/media-providers", labelKey: "admin.providers.tabs.media" },
  { key: "search", href: "/admin/search", labelKey: "admin.providers.tabs.search" },
  { key: "others", href: "/admin/other-providers", labelKey: "admin.providers.tabs.others" },
  { key: "plans", href: "/admin/plans", labelKey: "admin.providers.tabs.plans" },
];

export async function ProvidersShell({
  active,
  actions,
  description,
  children,
}: {
  active: ProvidersTab;
  actions?: ReactNode;
  /** One sentence under the heading; omitted by views that state their own. */
  description?: ReactNode;
  children: ReactNode;
}) {
  const { t } = await getT();

  return (
    <SectionPageLayout headerInline>
      <SectionPageLayout.Title>{t("admin.providers.hub.title")}</SectionPageLayout.Title>
      {description != null && (
        <SectionPageLayout.Description>{description}</SectionPageLayout.Description>
      )}
      <SectionPageLayout.Actions>{actions}</SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <nav aria-label={t("admin.providers.tabs.label")} className="mb-4">
          {/* The same recessed segmented control the usage filters and the
              docs panel use: one grey track, the active tab lifted onto a
              card. The old bordered track with a solid accent tab read as a
              button group from another product. */}
          <div className="inline-flex flex-wrap gap-0.5 rounded-lg bg-muted p-1">
            {TABS.map((tab) => {
              const isActive = tab.key === active;
              return (
                <Link
                  key={tab.key}
                  href={tab.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "inline-flex h-11 items-center rounded-md px-3 text-sm transition-colors sm:h-7",
                    isActive
                      ? "bg-card font-medium text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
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
