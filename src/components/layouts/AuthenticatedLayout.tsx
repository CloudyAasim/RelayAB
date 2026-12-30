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
  PanelLeftClose,
  PanelLeftOpen,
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

const RAIL_PREF_COOKIE = "relayab_sidebar_pref";

function readRailPref(): boolean | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${RAIL_PREF_COOKIE}=([^;]+)`));
  if (!match) return null;
  return match[1] === "expanded";
}

function writeRailPref(expanded: boolean): void {
  if (typeof document === "undefined") return;
  document.cookie = `${RAIL_PREF_COOKIE}=${expanded ? "expanded" : "collapsed"}; path=/; max-age=31536000; SameSite=Lax`;
}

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
  const [railExpanded, setRailExpanded] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const pref = readRailPref();
    setRailExpanded(pref ?? (window.innerWidth >= 1280));
  }, []);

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

  const toggleRail = useCallback(() => {
    setRailExpanded((prev) => {
      const next = !prev;
      writeRailPref(next);
      return next;
    });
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

  const renderNav = (expanded: boolean, onNavigate?: () => void) => (
    <nav aria-label="Sidebar navigation" className="flex flex-1 flex-col overflow-y-auto overscroll-contain scrollbar-none px-2 py-3">
      {sections.map((section, idx) => (
        <div key={`${section.labelKey}-${idx}`} className="mb-4 last:mb-0">
          {expanded && (
            <p className="mb-1.5 px-3 font-mono text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground/80">
              {t(section.labelKey)}
            </p>
          )}
          <ul className="space-y-1">
            {section.items.map((item) => {
              const Icon = item.icon;
              const active = isActive(item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    title={!expanded ? t(item.labelKey) : undefined}
                    className={cn(
                      "flex h-10 items-center rounded border-l-2 text-sm transition-colors",
                      expanded ? "gap-3 px-3" : "justify-center px-0",
                      active
                        ? "border-primary bg-primary/10 font-medium text-primary"
                        : "border-transparent text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden />
                    {expanded && <span className="truncate">{t(item.labelKey)}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex min-h-screen w-full flex-col bg-background">
        <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background px-3 sm:px-4">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label={t("nav.toggleSidebar")}
            className="inline-flex h-11 w-11 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden"
          >
            <Menu className="h-5 w-5" aria-hidden />
          </button>

          <Link href="/" className="flex min-w-0 items-center gap-2">
            {appIconUrl ? (
              <img src={appIconUrl} alt="" className="h-7 w-7 shrink-0 rounded object-contain" />
            ) : (
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-primary text-primary-foreground">
                <Server className="h-4 w-4" aria-hidden />
              </span>
            )}
            <span className="truncate font-serif text-lg font-medium tracking-tight text-foreground">
              {siteName}
            </span>
          </Link>

          {activeItem && (
            <>
              <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-border sm:block" aria-hidden />
              <span className="hidden truncate text-sm text-muted-foreground sm:inline">
                {t(activeItem.labelKey)}
              </span>
            </>
          )}

          <div className="flex-1" />

          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            className="hidden h-9 items-center gap-2 rounded border border-border bg-card px-3 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:inline-flex"
          >
            <Search className="h-3.5 w-3.5" aria-hidden />
            <span>{t("nav.quickJump")}</span>
            <kbd className="ml-2 rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
              ⌘K
            </kbd>
          </button>
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            aria-label={t("nav.quickJump")}
            className="inline-flex h-11 w-11 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
          >
            <Search className="h-4 w-4" aria-hidden />
          </button>

          <ThemeToggle />
          <UserMenu username={username} displayName={displayName} role={role} />
        </header>

        <div className="flex min-h-0 flex-1">
          <aside
            data-rail={railExpanded ? "expanded" : "collapsed"}
            className={cn(
              "sticky top-14 hidden h-[calc(100vh-3.5rem)] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex",
              railExpanded ? "w-[224px]" : "w-16",
            )}
          >
            {renderNav(railExpanded)}
            <div className="flex items-center justify-between border-t border-sidebar-border px-2 py-2">
              <button
                type="button"
                onClick={toggleRail}
                aria-label={railExpanded ? t("nav.sidebar.collapse") : t("nav.sidebar.expand")}
                className={cn(
                  "flex h-10 items-center gap-2 rounded px-3 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground",
                  !railExpanded && "w-full justify-center px-0",
                )}
              >
                {railExpanded ? (
                  <PanelLeftClose className="h-4 w-4" aria-hidden />
                ) : (
                  <PanelLeftOpen className="h-4 w-4" aria-hidden />
                )}
                {railExpanded && <span>{t("nav.sidebar.collapse")}</span>}
              </button>
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            {announcements.length > 0 && !EDGE_TO_EDGE_ROUTES.has(pathname) && (
              <AnnouncementBanner announcements={announcements} />
            )}
            <main
              className={
                EDGE_TO_EDGE_ROUTES.has(pathname)
                  ? "flex-1"
                  : isDocsRoute(pathname)
                    ? "flex-1 p-4 sm:p-5 lg:p-6"
                    : "flex-1 p-4 sm:p-6 lg:p-8"
              }
            >
              {children}
            </main>
          </div>
        </div>

        {/* Mobile navigation drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <button
              type="button"
              aria-label={t("common.close")}
              onClick={() => setMobileOpen(false)}
              className="absolute inset-0 bg-foreground/40"
            />
            <aside className="absolute inset-y-0 left-0 flex w-[min(84vw,280px)] flex-col border-r border-border bg-sidebar shadow-float">
              <div className="flex h-14 items-center justify-between border-b border-sidebar-border px-3">
                <span className="font-serif text-lg font-medium">{siteName}</span>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label={t("common.close")}
                  className="inline-flex h-11 w-11 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X className="h-5 w-5" aria-hidden />
                </button>
              </div>
              {renderNav(true, () => setMobileOpen(false))}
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
                className="h-11 w-full rounded border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                          className="flex items-center gap-3 rounded px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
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
