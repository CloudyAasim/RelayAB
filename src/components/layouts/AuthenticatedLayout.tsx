"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  ChevronRight,
  FileText,
  FlaskConical,
  LayoutDashboard,
  Megaphone,
  Menu,
  Package,
  Search,
  Server,
  Settings,
  Sparkles,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { isNavItemActive } from "@/lib/nav";
import { TooltipProvider } from "@/components/ui/Tooltip";
import { Modal, ModalContent, ModalHeader, ModalTitle, ModalBody } from "@/components/ui/Modal";
import { ThemeToggle } from "./ThemeToggle";
import { LocaleSwitcher } from "@/components/i18n/LocaleSwitcher";
import { UserMenu } from "./AppHeader";
import { useT } from "@/components/i18n/I18nProvider";
import { AnnouncementBanner } from "@/components/announcements/AnnouncementBanner";
import type { PublicAnnouncement } from "@/lib/announcements/types";

const EDGE_TO_EDGE_ROUTES = new Set(["/dashboard/assistant"]);

function isDocsRoute(pathname: string): boolean {
  return pathname.startsWith("/admin/docs") || pathname.startsWith("/dashboard/docs");
}

interface NavItem {
  href: string;
  labelKey: string;
  titleKey?: string;
  icon: LucideIcon;
  exact?: boolean;
  altHrefs?: string[];
}

interface NavSection {
  labelKey: string;
  items: NavItem[];
}

export const USER_NAV: NavSection[] = [
  {
    labelKey: "nav.sidebar.personal",
    items: [
      { href: "/dashboard", labelKey: "nav.dashboard", titleKey: "dashboard.title", icon: LayoutDashboard, exact: true },
      { href: "/dashboard/plans", labelKey: "nav.plans", titleKey: "dashboard.plans.title", icon: Package },
      { href: "/dashboard/assistant", labelKey: "nav.assistant", titleKey: "assistant.title", icon: Sparkles },
      { href: "/dashboard/models", labelKey: "nav.models", titleKey: "dashboard.models.title", icon: FlaskConical },
      { href: "/dashboard/announcements", labelKey: "announcements.title", titleKey: "announcements.title", icon: Megaphone },
      { href: "/dashboard/docs", labelKey: "nav.docs", titleKey: "docs.title", icon: BookOpen },
      { href: "/dashboard/settings", labelKey: "nav.settings", titleKey: "settings.title", icon: Settings },
    ],
  },
];

export const ADMIN_NAV: NavSection[] = [
  {
    labelKey: "nav.sidebar.admin",
    items: [
      { href: "/admin", labelKey: "nav.overview", titleKey: "admin.overview.title", icon: LayoutDashboard, exact: true },
      { href: "/admin/usage", labelKey: "nav.usage", titleKey: "usage.title", icon: BarChart3 },
      {
        href: "/admin/users",
        labelKey: "nav.accounts",
        titleKey: "admin.accounts.hub.title",
        icon: Users,
        altHrefs: ["/admin/groups", "/admin/keys"],
      },
      {
        href: "/admin/providers",
        labelKey: "nav.providers",
        titleKey: "admin.providers.hub.title",
        icon: Server,
        altHrefs: ["/admin/media-providers", "/admin/search", "/admin/other-providers", "/admin/plans"],
      },
      { href: "/admin/model-notes", labelKey: "admin.modelNotes.nav", titleKey: "admin.modelNotes.title", icon: FileText },
      { href: "/admin/announcements", labelKey: "nav.announcements", titleKey: "admin.announcements.title", icon: Megaphone },
      { href: "/admin/docs", labelKey: "admin.docs.title", titleKey: "admin.docs.title", icon: BookOpen },
      { href: "/admin/settings", labelKey: "admin.settings.title", icon: Settings },
    ],
  },
  {
    labelKey: "nav.sidebar.personal",
    items: [
      { href: "/dashboard", labelKey: "nav.dashboard", titleKey: "dashboard.title", icon: Wallet, exact: true },
      { href: "/dashboard/plans", labelKey: "nav.plans", titleKey: "dashboard.plans.title", icon: Package },
      { href: "/dashboard/assistant", labelKey: "nav.assistant", titleKey: "assistant.title", icon: Sparkles },
      { href: "/dashboard/models", labelKey: "nav.models", titleKey: "dashboard.models.title", icon: FlaskConical },
      { href: "/dashboard/announcements", labelKey: "announcements.title", titleKey: "announcements.title", icon: Megaphone },
      { href: "/dashboard/docs", labelKey: "nav.docs", titleKey: "docs.title", icon: BookOpen },
      { href: "/dashboard/settings", labelKey: "nav.settings", titleKey: "settings.title", icon: Settings },
    ],
  },
];

interface AuthenticatedLayoutProps {
  role: "admin" | "user";
  username: string;
  displayName?: string;
  announcements?: PublicAnnouncement[];
  siteName?: string;
  appIconUrl?: string | null;
  children: ReactNode;
}

export function AuthenticatedLayout({
  role,
  username,
  displayName,
  announcements = [],
  siteName = "RelayAB",
  appIconUrl = null,
  children,
}: AuthenticatedLayoutProps) {
  const t = useT();
  const pathname = usePathname();
  const sections = role === "user" ? USER_NAV : ADMIN_NAV;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    setMobileOpen(false);
    setCommandOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const activeItem = useMemo(() => {
    for (const section of sections) {
      for (const item of section.items) {
        if (
          isNavItemActive(pathname, item.href, { exact: item.exact }) ||
          item.altHrefs?.some((href) => isNavItemActive(pathname, href))
        ) {
          return item;
        }
      }
    }
    return null;
  }, [pathname, sections]);

  const navItems = useMemo(
    () =>
      sections.flatMap((section) =>
        section.items.map((item) => ({
          ...item,
          sectionLabel: t(section.labelKey),
          label: t(item.labelKey),
        })),
      ),
    [sections, t],
  );

  const paletteItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return navItems;
    return navItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.href.toLowerCase().includes(q) ||
        item.sectionLabel.toLowerCase().includes(q),
    );
  }, [navItems, query]);

  const isActive = (item: NavItem) =>
    isNavItemActive(pathname, item.href, { exact: item.exact }) ||
    (item.altHrefs?.some((href) => isNavItemActive(pathname, href)) ?? false);

  const closeMobile = useCallback(() => setMobileOpen(false), []);

  const navBody = (
    <nav aria-label="Sidebar navigation" className="flex flex-1 flex-col overflow-y-auto overscroll-contain px-2.5 py-3">
      {sections.map((section, idx) => (
        <div key={`${section.labelKey}-${idx}`} className="mb-5 last:mb-0">
          <p className="mb-2 px-2 text-xs font-medium text-muted-foreground">
            {t(section.labelKey)}
          </p>
          <ul className="space-y-1">
            {section.items.map((item) => {
              const Icon = item.icon;
              const active = isActive(item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={closeMobile}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex h-9 items-center gap-2.5 rounded-sm px-2.5 text-sm transition-colors",
                      active
                        ? "bg-primary font-medium text-primary-foreground"
                        : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="truncate">{t(item.labelKey)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const sideFooter = (
    <div className="space-y-3 border-t border-sidebar-border p-3">
      <UserMenu username={username} displayName={displayName} role={role} variant="panel" />
      <div className="flex items-center justify-between gap-2">
        <ThemeToggle />
        <LocaleSwitcher />
      </div>
    </div>
  );

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex min-h-screen w-full bg-background">
        <aside className="sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:flex">
          <Link href="/" className="flex h-12 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-3.5">
            {appIconUrl ? (
              <img src={appIconUrl} alt="" className="h-6 w-6 shrink-0 rounded-sm object-contain" />
            ) : (
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground">
                <Server className="h-3.5 w-3.5" aria-hidden />
              </span>
            )}
            <span className="truncate text-sm font-semibold tracking-tight">{siteName}</span>
          </Link>
          {navBody}
          {sideFooter}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-2 border-b border-border bg-background px-3 sm:px-5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label={t("nav.toggleSidebar")}
              className="inline-flex h-10 w-10 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden />
            </button>
            <Link href="/" className="flex items-center gap-2 lg:hidden">
              <span className="flex h-6 w-6 items-center justify-center rounded-sm bg-primary text-primary-foreground">
                <Server className="h-3.5 w-3.5" aria-hidden />
              </span>
              <span className="max-w-[9rem] truncate text-sm font-semibold">{siteName}</span>
            </Link>

            <div className="hidden min-w-0 items-center gap-1.5 text-sm lg:flex">
              <span className="text-muted-foreground">{t(sections[0].labelKey)}</span>
              {activeItem && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-border" aria-hidden />
                  <span className="truncate font-medium text-foreground">{t(activeItem.labelKey)}</span>
                </>
              )}
            </div>

            <div className="flex-1" />

            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="hidden h-8 items-center gap-2 rounded-sm border border-border bg-card px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:inline-flex"
            >
              <Search className="h-3.5 w-3.5" aria-hidden />
              <span>{t("nav.quickJump")}</span>
              <kbd className="ml-3 rounded-sm border border-border bg-muted px-1 py-0.5 font-mono text-xs text-muted-foreground">⌘K</kbd>
            </button>
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label={t("nav.quickJump")}
              className="inline-flex h-10 w-10 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
            >
              <Search className="h-4 w-4" aria-hidden />
            </button>
          </header>

          {announcements.length > 0 && !EDGE_TO_EDGE_ROUTES.has(pathname) && (
            <AnnouncementBanner announcements={announcements} />
          )}
          <main
            className={
              EDGE_TO_EDGE_ROUTES.has(pathname)
                ? "flex-1"
                : isDocsRoute(pathname)
                  ? "flex-1 p-4 sm:p-5 lg:p-6"
                  : "flex-1 p-4 sm:p-6 lg:p-7"
            }
          >
            {children}
          </main>
        </div>

        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <button
              type="button"
              aria-label={t("common.close")}
              onClick={closeMobile}
              className="absolute inset-0 bg-black/70"
            />
            <aside className="absolute inset-y-0 left-0 flex w-[min(86vw,280px)] flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
              <div className="flex h-12 shrink-0 items-center justify-between border-b border-sidebar-border px-3.5">
                <span className="text-sm font-semibold">{siteName}</span>
                <button
                  type="button"
                  onClick={closeMobile}
                  aria-label={t("common.close")}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X className="h-5 w-5" aria-hidden />
                </button>
              </div>
              {navBody}
              {sideFooter}
            </aside>
          </div>
        )}

        <Modal open={commandOpen} onOpenChange={setCommandOpen}>
          <ModalContent className="max-w-xl">
            <ModalHeader>
              <ModalTitle>{t("nav.quickJump")}</ModalTitle>
            </ModalHeader>
            <ModalBody className="space-y-3">
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("nav.quickJumpPlaceholder")}
                className="h-11 w-full rounded-sm border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <ul className="max-h-80 space-y-1 overflow-y-auto">
                {paletteItems.length === 0 ? (
                  <li className="px-3 py-6 text-center text-sm text-muted-foreground">
                    {t("nav.quickJumpEmpty")}
                  </li>
                ) : (
                  paletteItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          onClick={() => setCommandOpen(false)}
                          className="flex items-center gap-3 rounded-sm px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
                        >
                          <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {item.sectionLabel}
                          </span>
                        </Link>
                      </li>
                    );
                  })
                )}
              </ul>
            </ModalBody>
          </ModalContent>
        </Modal>
      </div>
    </TooltipProvider>
  );
}
