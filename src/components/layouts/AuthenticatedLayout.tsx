"use client";

/**
 * The worktop shell: one compact horizontal top bar (56px desktop / 48px
 * mobile) plus a labelled mobile tab bar, replacing the old 232px sidebar and
 * its duplicated drawer/top bar. The bar carries the brand, an admin-only
 * workspace switch, the current space's four high-frequency destinations, and
 * 更多 / search / account. Everything else lives in the 更多 directory panel and
 * the ⌘K palette, so narrowing the bar folds items into 更多 rather than
 * hiding them. Immersive routes (the assistant) drop the mobile tab bar so it
 * never covers the composer.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Megaphone, Menu, Search, Server } from "lucide-react";
import { cn } from "@/lib/utils";
import { isNavItemActive } from "@/lib/nav";
import {
  USER_NAV,
  ADMIN_NAV,
  primaryItems,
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
import { UserMenu } from "./AppHeader";
import { useT } from "@/components/i18n/I18nProvider";
import { AnnouncementBanner } from "@/components/announcements/AnnouncementBanner";
import type { PublicAnnouncement } from "@/lib/announcements/types";

const EDGE_TO_EDGE_ROUTES = new Set(["/dashboard/assistant"]);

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

/** Progressive fold: later primary items yield to 更多 as the bar narrows. */
const PRIMARY_FOLD = ["", "", "hidden lg:inline-flex", "hidden xl:inline-flex"];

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
  const directory = useMemo(() => flattenNav(sections), [sections]);
  const primary = primaryItems(space);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null);
  const openMore = (trigger: HTMLButtonElement | null) => {
    moreTriggerRef.current = trigger;
    setCommandOpen(false);
    setMoreOpen(true);
  };
  const closeMore = () => {
    setMoreOpen(false);
    // Radix restores focus, but pin it to the trigger that opened the panel.
    moreTriggerRef.current?.focus();
  };
  const [commandOpen, setCommandOpen] = useState(false);
  const moreOpenRef = useRef(false);
  const commandOpenRef = useRef(false);
  moreOpenRef.current = moreOpen;
  commandOpenRef.current = commandOpen;
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const paletteListRef = useRef<HTMLUListElement | null>(null);
  const router = useRouter();
  const openPalette = () => {
    // One layer at a time: the palette replaces 更多, never stacks on it.
    setMoreOpen(false);
    setCommandOpen(true);
  };

  useEffect(() => {
    setMoreOpen(false);
    setCommandOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        const businessDialogCount = Array.from(
          document.querySelectorAll('[role="dialog"]'),
        ).filter((dialog) => !dialog.hasAttribute("data-nav-layer")).length;
        // A business modal owns the keyboard; never stack the quick-jump layer
        // on top of it. An already-open palette may still close itself.
        if (!quickJumpShortcutAllowed(businessDialogCount, commandOpenRef.current)) return;
        event.preventDefault();
        // Close the More layer plainly before toggling the palette.
        setMoreOpen(false);
        setCommandOpen((open) => !open);
      }
      // Esc belongs to the top layer only. Radix closes the palette or any
      // business dialog; this listener touches 更多 only when 更多 itself is
      // the open layer, so it never steals focus back while a form is open.
      if (event.key === "Escape" && moreOpenRef.current && !commandOpenRef.current) {
        closeMore();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const isActive = (item: NavItem) =>
    isNavItemActive(pathname, item.href, { exact: item.exact }) ||
    (item.altHrefs?.some((href) => isNavItemActive(pathname, href)) ?? false);

  const navItems = useMemo(() => paletteNavItems(space, t), [space, t]);

  const paletteItems = useMemo(() => searchPaletteItems(navItems, query), [navItems, query]);

  // Reopening the palette starts from a clean query and first result.
  useEffect(() => {
    if (commandOpen) {
      setQuery("");
      setActiveIndex(0);
    }
  }, [commandOpen]);
  useEffect(() => setActiveIndex(0), [query]);
  useEffect(() => {
    const node = paletteListRef.current?.children[activeIndex] as HTMLElement | undefined;
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, paletteItems.length]);

  const onPaletteKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    // Never jump while the IME is composing (Enter confirms a candidate).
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

  const immersive = EDGE_TO_EDGE_ROUTES.has(pathname);
  // Phone tab labels stay short in English so they never break mid-word.
  const mobileLabel = (item: NavItem) =>
    item.href === "/dashboard"
      ? t("nav.mobile.home")
      : item.href === "/dashboard/assistant"
        ? t("nav.mobile.assistant")
        : t(item.labelKey);

  const brand = (
    <Link href="/" className="flex min-w-0 items-center gap-2">
      {appIconUrl ? (
        <img src={appIconUrl} alt="" className="h-6 w-6 shrink-0 rounded-sm object-contain" />
      ) : (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground">
          <Server className="h-3.5 w-3.5" aria-hidden />
        </span>
      )}
      <span className="max-w-[9rem] truncate text-sm font-semibold tracking-tight md:max-w-[12rem]">
        {siteName}
      </span>
    </Link>
  );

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
            "inline-flex h-10 items-center rounded px-2.5 text-xs font-medium transition-colors md:h-8",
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

  const primaryLink = (item: NavItem, fold: string, withText: boolean) => {
    const Icon = item.icon;
    const active = isActive(item);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm transition-colors",
          fold,
          active
            ? "bg-sidebar-accent font-medium text-sidebar-foreground"
            : "text-muted-foreground hover:bg-accent hover:text-foreground",
        )}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden />
        {withText && <span className="hidden whitespace-nowrap md:inline">{t(item.labelKey)}</span>}
      </Link>
    );
  };

  return (
    <div className="flex min-h-screen w-full flex-col bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-background">
        <div className="mx-auto flex h-12 w-full max-w-[1200px] items-center gap-2 px-3 md:h-14 md:gap-3 md:px-5">
        {brand}
        {canSwitch && <div className="hidden shrink-0 md:flex">{workspaceSwitch}</div>}
        <nav aria-label={t("nav.primary")} className="hidden min-w-0 items-center gap-1 md:flex">
          {primary.map((item, index) => primaryLink(item, PRIMARY_FOLD[index] ?? "", true))}
        </nav>
        {(() => {
          // Only mark the current page while its primary link is folded, so the
          // chip never duplicates a label already visible in the bar.
          const index = primary.findIndex(isActive);
          if (index < 2) return null;
          const current = primary[index];
          const foldClass = index === 2 ? "hidden md:inline-block lg:hidden" : "hidden md:inline-block xl:hidden";
          return (
            <span className={cn("min-w-0 truncate rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground", foldClass)}>
              {t(current.labelKey)}
            </span>
          );
        })()}
        <div className="flex-1" />
        {announcements.length > 0 && (
          <Link
            href={space === "admin" ? "/admin/announcements" : "/dashboard/announcements"}
            aria-label={t("announcements.title")}
            title={t("announcements.title")}
            className="relative inline-flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Megaphone className="h-4 w-4" aria-hidden />
            <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
          </Link>
        )}
        <button
          type="button"
          onClick={(e) => openMore(e.currentTarget)}
          aria-label={t("nav.more")}
          className={cn(
            "h-10 items-center gap-1.5 rounded-md px-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
            // On phones the tab bar owns 更多; the bar entry returns only on
            // immersive routes, where the tab bar is hidden.
            immersive ? "inline-flex" : "hidden md:inline-flex",
          )}
        >
          <Menu className="h-4 w-4" aria-hidden />
          <span className="hidden lg:inline">{t("nav.more")}</span>
        </button>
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
        className={
          immersive
            ? "flex-1"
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

      {/* Mobile tab bar: four labelled primaries + 更多. Hidden on immersive
          routes so it never covers the composer; safe-area aware. */}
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
                  "flex flex-col items-center gap-0.5 px-1 py-2 text-xs leading-tight",
                  active ? "font-medium text-primary" : "text-muted-foreground",
                )}
              >
                <Icon className="h-5 w-5" aria-hidden />
                <span className="max-w-full whitespace-nowrap text-center">{mobileLabel(item)}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={(e) => openMore(e.currentTarget)}
            className="flex flex-col items-center gap-0.5 px-1 py-2 text-xs leading-tight text-muted-foreground"
          >
            <Menu className="h-5 w-5" aria-hidden />
            <span className="max-w-full break-words text-center">{t("nav.more")}</span>
          </button>
        </nav>
      )}

      {/* 更多: a compact functional directory of secondary destinations.
          Primaries stay in the bar / tab bar; the panel never repeats them all.
          Focus returns to the trigger; Esc closes only this layer. */}
      <Modal open={moreOpen} onOpenChange={(o) => (o ? setMoreOpen(true) : closeMore())}>
        <ModalContent
          data-nav-layer="more"
          className="max-w-md"
          onCloseAutoFocus={(event) => {
            // Reconcile focus to the trigger that opened 更多 at every width.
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