"use client";

/**
 * The console shell: a persistent left sidebar on desktop (brand, workspace
 * switch, grouped navigation, account) with a slim utility top bar over the
 * content; on phones the sidebar folds into a left drawer behind a hamburger
 * and a labelled bottom tab bar keeps the four primaries. The 更多 directory
 * and the ⌘K palette remain for every destination. Immersive routes (the
 * assistant) drop the mobile tab bar so it never covers the composer.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeftRight, Menu, PanelLeftClose, PanelLeft, Search, Server } from "lucide-react";
import { cn } from "@/lib/utils";
import { isNavItemActive } from "@/lib/nav";
import {
  USER_NAV,
  ADMIN_NAV,
  primaryItems,
  sectionsForSpace,
  directorySections,
  flattenNav,
  MORE_GROUPS,
  spaceForPath,
  paletteNavItems,
  searchPaletteItems,
  stepPaletteIndex,
  quickJumpShortcutAllowed,
  type NavItem,
} from "@/lib/navigation";
import { Modal, ModalContent, ModalHeader, ModalTitle, ModalBody } from "@/components/ui/Modal";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/Sheet";
import { UserMenu } from "./AppHeader";
import { useT } from "@/components/i18n/I18nProvider";
import { AnnouncementBanner } from "@/components/announcements/AnnouncementBanner";
import type { PublicAnnouncement } from "@/lib/announcements/types";

const EDGE_TO_EDGE_ROUTES = new Set(["/dashboard/assistant"]);
const COLLAPSE_KEY = "relayab-sidebar-collapsed";

function isDocsRoute(pathname: string): boolean {
  return pathname.startsWith("/admin/docs") || pathname.startsWith("/dashboard/docs");
}

export { USER_NAV, ADMIN_NAV } from "@/lib/navigation";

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
  const space = spaceForPath(pathname);
  const canSwitch = role === "admin";
  const sections = directorySections(space);
  const sidebarSections = sectionsForSpace(space);
  const directory = useMemo(() => flattenNav(sections), [sections]);
  const primary = primaryItems(space);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null);
  const openMore = (trigger: HTMLButtonElement | null) => {
    moreTriggerRef.current = trigger;
    setCommandOpen(false);
    setDrawerOpen(false);
    setMoreOpen(true);
  };
  const closeMore = () => {
    setMoreOpen(false);
    moreTriggerRef.current?.focus();
  };
  const [commandOpen, setCommandOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [belowLg, setBelowLg] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const sync = () => setBelowLg(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const isCompactSidebar = collapsed || belowLg;
  const moreOpenRef = useRef(false);
  const commandOpenRef = useRef(false);
  moreOpenRef.current = moreOpen;
  commandOpenRef.current = commandOpen;
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const paletteListRef = useRef<HTMLUListElement | null>(null);
  const router = useRouter();
  const openPalette = () => {
    setMoreOpen(false);
    setDrawerOpen(false);
    setCommandOpen(true);
  };

  useEffect(() => {
    setMoreOpen(false);
    setCommandOpen(false);
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {
      /* private mode */
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((value) => {
      const next = !value;
      try {
        localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        /* private mode */
      }
      return next;
    });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        const businessDialogCount = Array.from(
          document.querySelectorAll('[role="dialog"]'),
        ).filter((dialog) => !dialog.hasAttribute("data-nav-layer")).length;
        if (!quickJumpShortcutAllowed(businessDialogCount, commandOpenRef.current)) return;
        event.preventDefault();
        setMoreOpen(false);
        setCommandOpen((open) => !open);
      }
      if (event.key === "Escape" && moreOpenRef.current && !commandOpenRef.current) {
        closeMore();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const isActive = (item: NavItem) =>
    isNavItemActive(pathname, item.href, { exact: item.exact }) ||
    (item.altHrefs ?? []).some((href) => isNavItemActive(pathname, href));
  const paletteItems = useMemo(
    () => searchPaletteItems(paletteNavItems(space, t), query),
    [space, t, query],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query, space]);

  useEffect(() => {
    const node = paletteListRef.current?.children[activeIndex] as HTMLElement | undefined;
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, paletteItems.length]);

  const onPaletteKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (paletteItems.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((i) => stepPaletteIndex(i, 1, paletteItems.length));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) => stepPaletteIndex(i, -1, paletteItems.length));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = paletteItems[activeIndex];
      if (item) {
        setCommandOpen(false);
        router.push(item.href);
      }
    }
  };

  const mainRef = useRef<HTMLElement | null>(null);
  const [pageTitle, setPageTitle] = useState("");
  useEffect(() => {
    const readTitle = () => {
      const node = mainRef.current?.querySelector("h1.sr-only, h2.sr-only");
      setPageTitle(node?.textContent?.trim() ?? "");
    };
    readTitle();
    const observer = new MutationObserver(readTitle);
    if (mainRef.current) observer.observe(mainRef.current, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [pathname]);

  const immersive = EDGE_TO_EDGE_ROUTES.has(pathname);
  const mobileLabel = (item: NavItem) =>
    item.href === "/dashboard"
      ? t("nav.mobile.home")
      : item.href === "/dashboard/assistant"
        ? t("nav.mobile.assistant")
        : t(item.labelKey);

  const makeBrand = (fullLabel: boolean) => (
    <Link href="/" className="flex min-w-0 items-center gap-2">
      {appIconUrl ? (
        <img src={appIconUrl} alt="" className="h-6 w-6 shrink-0 rounded-sm object-contain" />
      ) : (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground">
          <Server className="h-3.5 w-3.5" aria-hidden />
        </span>
      )}
      {fullLabel ? (
        <span className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight">{siteName}</span>
      ) : (
        !isCompactSidebar && <span className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight">{siteName}</span>
      )}
    </Link>
  );
  const brand = makeBrand(false);
  const fullBrand = makeBrand(true);

  const workspaceSwitch = canSwitch ? (
    <div
      role="group"
      aria-label={t("nav.workspace.label")}
      className="flex shrink-0 items-center rounded-md bg-muted p-0.5"
    >
      {(
        [
          { space: "personal", href: "/dashboard", label: t("nav.workspace.personal") },
          { space: "admin", href: "/admin", label: t("nav.workspace.admin") },
        ] as const
      ).map((option) => (
        <Link
          key={option.space}
          href={option.href}
          aria-current={space === option.space ? "page" : undefined}
          className={cn(
            "inline-flex h-11 items-center rounded px-2.5 text-xs font-medium transition-colors md:h-8",
            space === option.space
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {option.label}
        </Link>
      ))}
    </div>
  ) : null;


  const sidebarLink = (item: NavItem) => {
    const Icon = item.icon;
    const active = isActive(item);
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          aria-current={active ? "page" : undefined}
          title={t(item.labelKey)}
          className={cn(
            isCompactSidebar
              ? "flex items-center justify-center overflow-hidden rounded-md px-0 py-2 text-sm transition-colors"
              : "flex items-center justify-start gap-2.5 overflow-hidden rounded-md px-2.5 py-2 text-sm transition-colors",
            active
              ? "bg-sidebar-accent font-medium text-sidebar-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden />
          {!isCompactSidebar && <span className="min-w-0 flex-1 truncate">{t(item.labelKey)}</span>}
        </Link>
      </li>
    );
  };

  const sidebarNav = (
    <nav aria-label={t("nav.primary")} className="flex-1 overflow-y-auto px-3 py-3">
      {sidebarSections.map((section) => (
        <div key={section.labelKey} className="mb-4 last:mb-0">
          <div className="mb-1 flex h-4 items-center justify-center">
            <p className={cn("whitespace-nowrap text-xs font-medium leading-4 text-muted-foreground", isCompactSidebar ? "hidden" : "hidden lg:block")}>
              {t(section.labelKey)}
            </p>
            <span
              aria-hidden
              className={cn("h-0.5 w-4 rounded-full bg-border", isCompactSidebar ? "block" : "block lg:hidden")}
            />
          </div>
          <ul className="space-y-1">{section.items.map(sidebarLink)}</ul>
        </div>
      ))}
    </nav>
  );

  const sidebarFooter = (
    <div className="border-t border-border p-3">
      <button
        type="button"
        onClick={toggleCollapsed}
        aria-expanded={!collapsed}
        aria-label={collapsed ? t("nav.sidebar.expand") : t("nav.sidebar.collapse")}
        title={collapsed ? t("nav.sidebar.expand") : t("nav.sidebar.collapse")}
        className={cn("hidden h-10 w-full items-center overflow-hidden rounded-md bg-muted text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:flex", isCompactSidebar ? "justify-center px-0" : "justify-start gap-2.5 px-2.5")}
      >
        {collapsed ? <PanelLeft className="h-5 w-5 shrink-0" aria-hidden /> : <PanelLeftClose className="h-5 w-5 shrink-0" aria-hidden />}
        {!isCompactSidebar && <span className="min-w-0 flex-1 truncate">{t("nav.sidebar.collapse")}</span>}
      </button>
    </div>
  );

  return (
    <div className={cn("flex w-full bg-background", immersive ? "h-dvh min-h-0 overflow-hidden" : "min-h-screen")}>
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-sidebar md:flex",
          collapsed ? "w-16" : "w-16 lg:w-[232px]",
        )}
      >
        <div className={cn("flex h-14 items-center overflow-hidden border-b border-border", isCompactSidebar ? "justify-center px-0" : "justify-center px-0 lg:justify-start lg:px-3")}>
          {brand}
        </div>
        {canSwitch && (
          <div className="flex h-12 shrink-0 items-center justify-center px-3">
            {isCompactSidebar ? (
              <Link
                href={space === "admin" ? "/dashboard" : "/admin"}
                aria-label={space === "admin" ? t("nav.workspace.personal") : t("nav.workspace.admin")}
                title={space === "admin" ? t("nav.workspace.personal") : t("nav.workspace.admin")}
                className="flex h-9 w-10 items-center justify-center rounded-md bg-muted text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden />
              </Link>
            ) : (
              workspaceSwitch
            )}
          </div>
        )}
        {sidebarNav}
        {sidebarFooter}
      </aside>

      {/* Main column */}
      <div className="flex min-w-0 min-h-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 shrink-0 border-b border-border bg-background">
          <div className="mx-auto flex h-12 w-full max-w-[1200px] items-center gap-2 px-3 md:h-14 md:px-5">
            <button
              type="button"
              onClick={(e) => { drawerTriggerRef.current = e.currentTarget; setCommandOpen(false); setMoreOpen(false); setDrawerOpen(true); }}
              aria-label={t("nav.more")}
              className="inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden />
            </button>
            <div className="min-w-0 lg:hidden">{brand}</div>
            {pageTitle && !immersive && (
              <span className="min-w-0 truncate text-sm font-normal text-foreground">
                {pageTitle}
              </span>
            )}
            <div className="flex-1" />
            <button
              type="button"
              onClick={openPalette}
              aria-label={t("nav.quickJump")}
              className="inline-flex h-10 items-center gap-1.5 rounded-md px-2.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <Search className="h-4 w-4" aria-hidden />
              <kbd className="hidden font-mono text-xs text-muted-foreground xl:inline">⌘K</kbd>
            </button>
            <UserMenu username={username} displayName={displayName} role={role} />
          </div>
        </header>

        <main
          ref={mainRef}
          className={
            immersive
              ? "min-h-0 flex-1 overflow-hidden p-0"
              : isDocsRoute(pathname)
                ? "flex-1 p-4 pb-[calc(4rem+env(safe-area-inset-bottom))] sm:p-5 sm:pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-5 lg:p-6"
                : "flex-1 p-4 pb-[calc(4rem+env(safe-area-inset-bottom))] sm:p-6 sm:pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-6 lg:p-7"
          }
        >
          {children}
        </main>

        {announcements.length > 0 && !immersive && (
          <AnnouncementBanner announcements={announcements} />
        )}

        {!immersive && (
          <nav
            aria-label={t("nav.primary")}
            className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
          >
            {primary.map((item) => {
              const Icon = item.icon;
              const active = isActive(item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-xs",
                    active ? "font-medium text-primary" : "text-muted-foreground",
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden />
                  <span className="max-w-full truncate">{mobileLabel(item)}</span>
                </Link>
              );
            })}
            <button
              type="button"
              onClick={(e) => openMore(e.currentTarget)}
              aria-label={t("nav.more")}
              className="flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-xs text-muted-foreground"
            >
              <Menu className="h-4 w-4" aria-hidden />
              <span className="max-w-full truncate">{t("nav.more")}</span>
            </button>
          </nav>
        )}
      </div>

      {/* Mobile drawer: the full sidebar behind a hamburger */}
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent side="left" className="flex w-[280px] flex-col bg-sidebar p-0" onCloseAutoFocus={(event) => { event.preventDefault(); drawerTriggerRef.current?.focus(); }}>
          <SheetHeader className="border-b border-border px-4 py-3">
            <SheetTitle className="text-left">{fullBrand}</SheetTitle>
          </SheetHeader>
          {canSwitch && <div className="px-3 pt-3">{workspaceSwitch}</div>}
          {sidebarNav}
        </SheetContent>
      </Sheet>

      <Modal open={moreOpen} onOpenChange={(o) => (o ? setMoreOpen(true) : closeMore())}>
        <ModalContent
          data-nav-layer="more"
          className="max-w-md"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            moreTriggerRef.current?.focus();
          }}
        >
          <ModalHeader>
            <ModalTitle>{t("nav.moreTitle")}</ModalTitle>
          </ModalHeader>
          <ModalBody className="max-h-[70dvh] space-y-3 overflow-y-auto">
            {canSwitch && <div className="md:hidden">{workspaceSwitch}</div>}
            {MORE_GROUPS[space].map((group) => (
              <div key={group.labelKey}>
                <p className="mb-1 text-xs font-medium text-muted-foreground">
                  {t(group.labelKey)}
                </p>
                <ul className="grid grid-cols-2 gap-1">
                  {group.hrefs.map((href) => {
                    const item = directory.find((candidate) => candidate.href === href);
                    if (!item) return null;
                    const Icon = item.icon;
                    const active = isActive(item);
                    return (
                      <li key={item.href} className="min-w-0">
                        <Link
                          href={item.href}
                          onClick={() => setMoreOpen(false)}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm",
                            active
                              ? "bg-sidebar-accent font-medium text-sidebar-foreground"
                              : "text-foreground hover:bg-accent",
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                          <span className="min-w-0 flex-1 truncate">{t(item.labelKey)}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </ModalBody>
        </ModalContent>
      </Modal>

      <Modal open={commandOpen} onOpenChange={setCommandOpen}>
        <ModalContent data-nav-layer="palette" className="max-w-xl">
          <ModalHeader>
            <ModalTitle>{t("nav.quickJump")}</ModalTitle>
          </ModalHeader>
          <ModalBody className="space-y-3">
            <input
              autoFocus
              role="combobox"
              aria-expanded="true"
              aria-controls="nav-palette-list"
              aria-activedescendant={paletteItems[activeIndex] ? `nav-palette-opt-${activeIndex}` : undefined}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onPaletteKey}
              placeholder={t("nav.quickJumpPlaceholder")}
              className="h-11 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <ul id="nav-palette-list" role="listbox" ref={paletteListRef} className="max-h-80 space-y-1 overflow-y-auto">
              {paletteItems.length === 0 ? (
                <li className="px-3 py-4 text-center text-sm text-muted-foreground">
                  {t("nav.quickJumpEmpty")}
                </li>
              ) : (
                paletteItems.map((item, index) => {
                  const Icon = item.icon;
                  return (
                    <li
                      key={item.href}
                      id={`nav-palette-opt-${index}`}
                      role="option"
                      aria-selected={index === activeIndex}
                    >
                      <Link
                        href={item.href}
                        onClick={() => setCommandOpen(false)}
                        onMouseEnter={() => setActiveIndex(index)}
                        className={cn(
                          "flex items-center gap-3 rounded-md px-3 py-2 text-sm",
                          index === activeIndex
                            ? "bg-accent text-accent-foreground"
                            : "hover:bg-accent hover:text-accent-foreground",
                        )}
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
  );
}