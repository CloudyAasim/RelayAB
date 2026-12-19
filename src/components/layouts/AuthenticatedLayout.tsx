"use client";

/**
 * AuthenticatedLayout — shell for logged-in pages
 * 
 * Responsive:
 * - Mobile (< 1024px): sidebar as drawer, hamburger menu
 * - Desktop (≥ 1024px): persistent sidebar with toggle
 */
import { type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { isNavItemActive } from "@/lib/nav";
import { TooltipProvider } from "@/components/ui/Tooltip";
import {
  SidebarProvider,
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarFooter,
  SidebarToggle,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarInset,
  useSidebar,
  SIDEBAR_LABEL_MOTION,
} from "./sidebar";
import { AppHeader, UserMenu } from "./AppHeader";
import { useT } from "@/components/i18n/I18nProvider";
import { usePathname } from "next/navigation";
import Link from "next/link";
import {
  BarChart3,
  BookOpen,
  LayoutDashboard,
  Server,
  Settings,
  Users,
  Wallet,
  FileText,
  FlaskConical,
  Sparkles,
  Megaphone,
  Package,
  type LucideIcon,
} from "lucide-react";
import { AnnouncementBanner } from "@/components/announcements/AnnouncementBanner";
import type { PublicAnnouncement } from "@/lib/announcements/types";

/**
 * Pages whose content manages its own edges against the viewport.
 *
 * The assistant is the only one: it is a single full-height column with a
 * composer pinned to the bottom, so the shell's padding is in the way and the
 * height arithmetic has to account for the app header and nothing else.
 */
const EDGE_TO_EDGE_ROUTES = new Set(["/dashboard/assistant"]);

interface NavItem {
  href: string;
  labelKey: string;
  titleKey?: string;
  icon: LucideIcon;
  exact?: boolean;
  /**
   * Routes this entry also stands for.
   *
   * The provider screens are one screen behind a tab bar; their own routes
   * are kept because they are links people and docs already have. The
   * sidebar has one entry, so it has to light up for all of them — otherwise
   * opening the media tab would look like leaving the section.
   */
  altHrefs?: string[];
}

interface NavSection {
  labelKey: string;
  items: NavItem[];
}

export const USER_NAV: NavSection[] = [
  {
    labelKey: "nav.sidebar.workspace",
    items: [
      // Usage is a section of this page rather than a page beside it, so there
      // is no second entry to send the reader somewhere the balance is repeated.
      { href: "/dashboard", labelKey: "nav.dashboard", titleKey: "dashboard.title", icon: LayoutDashboard, exact: true },
      // Above the models because it answers the same question — what am I
      // allowed to call — for the accounts that are billed upstream instead.
      { href: "/dashboard/plans", labelKey: "nav.plans", titleKey: "dashboard.plans.title", icon: Package },
      { href: "/dashboard/models", labelKey: "nav.models", titleKey: "dashboard.models.title", icon: FlaskConical },
      { href: "/dashboard/assistant", labelKey: "nav.assistant", titleKey: "assistant.title", icon: Sparkles },
      { href: "/dashboard/docs", labelKey: "nav.docs", titleKey: "docs.title", icon: BookOpen },
      // The history the banner cannot show: a notice that has finished, or one
      // the reader closed and wants back. It reads as a page of its own rather
      // than a panel, because "what did this deployment tell me" is a question
      // that spans more than today.
      { href: "/dashboard/announcements", labelKey: "announcements.title", titleKey: "announcements.title", icon: Megaphone },
      { href: "/dashboard/settings", labelKey: "nav.settings", titleKey: "settings.title", icon: Settings },
    ],
  },
];

export const ADMIN_NAV: NavSection[] = [
  {
    labelKey: "nav.sidebar.admin",
    items: [
      { href: "/admin", labelKey: "nav.overview", titleKey: "admin.overview.title", icon: LayoutDashboard, exact: true },
      // Users, groups and keys are one hub: who may use this deployment, what
      // scope they get, and with which credential. Three sidebar entries made an
      // operator walk back to the sidebar between steps of one task; the tab bar
      // inside the page does the same switch in a click.
      {
        href: "/admin/users",
        labelKey: "nav.accounts",
        titleKey: "admin.accounts.hub.title",
        icon: Users,
        altHrefs: ["/admin/groups", "/admin/keys"],
      },
      // One entry: plan usage is a scope tab inside this page, not a page of its
      // own. Its ledger is separate (paid upstream, never deducted here), but
      // the question — what was used, by whom, over what window — is the same.
      { href: "/admin/usage", labelKey: "nav.usage", titleKey: "usage.title", icon: BarChart3 },
      {
        href: "/admin/providers",
        labelKey: "nav.providers",
        titleKey: "admin.providers.hub.title",
        icon: Server,
        altHrefs: ["/admin/media-providers", "/admin/search", "/admin/other-providers", "/admin/plans"],
      },
      // Its own page, at the same level: it is a list over every model the
      // deployment serves, not another field of the system settings.
      { href: "/admin/model-notes", labelKey: "admin.modelNotes.nav", titleKey: "admin.modelNotes.title", icon: FileText },
      // Publishing, not configuration: a notice has a lifetime of its own, which
      // is why it stopped being a field on the settings page.
      { href: "/admin/announcements", labelKey: "nav.announcements", titleKey: "admin.announcements.title", icon: Megaphone },
      { href: "/admin/settings", labelKey: "admin.settings.title", icon: Settings },
      // The operator reference belongs to the admin group, not a separate
      // "reference" group that duplicated the two documents beside each other.
      { href: "/admin/docs", labelKey: "admin.docs.title", titleKey: "admin.docs.title", icon: BookOpen },
    ],
  },
  {
    // Same name, order and label keys as USER_NAV's workspace: an admin's own
    // pages are the same pages a user sees, so "面板 / 套餐 / 测试 / AI 助手 /
    // 文档 / 公告 / 设置" must read identically on both sides.
    labelKey: "nav.sidebar.personal",
    items: [
      { href: "/dashboard", labelKey: "nav.dashboard", titleKey: "dashboard.title", icon: Wallet, exact: true },
      { href: "/dashboard/plans", labelKey: "nav.plans", titleKey: "dashboard.plans.title", icon: Package },
      { href: "/dashboard/models", labelKey: "nav.models", titleKey: "dashboard.models.title", icon: FlaskConical },
      { href: "/dashboard/assistant", labelKey: "nav.assistant", titleKey: "assistant.title", icon: Sparkles },
      { href: "/dashboard/docs", labelKey: "nav.docs", titleKey: "docs.title", icon: BookOpen },
      { href: "/dashboard/announcements", labelKey: "announcements.title", titleKey: "announcements.title", icon: Megaphone },
      { href: "/dashboard/settings", labelKey: "nav.settings", titleKey: "settings.title", icon: Settings },
    ],
  },
];

interface AuthenticatedLayoutProps {
  role: "admin" | "user";
  username: string;
  displayName?: string;
  /**
   * The notices live right now, newest first.
   *
   * Fetched by the segment layout rather than here: this is a client component,
   * and reaching for the database from it would either drag `node:sqlite` into
   * the browser bundle or force a round trip after the shell has painted. The
   * layout already runs on the server for every page under it, so it asks once
   * and passes the answer down.
   */
  announcements?: PublicAnnouncement[];
  /** 系统设置 → 站点信息: the brand shown in the shell. */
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
  return (
    <TooltipProvider delayDuration={300}>
    <SidebarProvider>
      <SidebarShell
        role={role}
        username={username}
        displayName={displayName}
        announcements={announcements}
        siteName={siteName}
        appIconUrl={appIconUrl}
      >
        {children}
      </SidebarShell>
    </SidebarProvider>
    </TooltipProvider>
  );
}

function SidebarShell({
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
  const { collapsed } = useSidebar();
  const sections = role === "user" ? USER_NAV : ADMIN_NAV;

  return (
    <div className="flex min-h-screen w-full flex-1">
      {/*
        One panel, not a bar and a rail.

        The top bar used to span the full width above a floating side panel,
        and the two never quite agreed: the bar was a different shape, a
        different surface and a different edge. Everything the bar carried —
        the brand, the page's name, the language, the theme and the account —
        now lives in the panel, so the layout is one object instead of two.
      */}
      <Sidebar>
        <SidebarHeader>
          <Link href="/" className="flex min-w-0 items-center gap-2">
            {/* 32×32 in both states: the brand mark never changes size or
                position when the panel opens or shuts. */}
            {appIconUrl ? (
              <img
                src={appIconUrl}
                alt=""
                className="h-8 w-8 shrink-0 rounded-lg object-contain"
              />
            ) : (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Server className="h-4 w-4" />
              </span>
            )}
            {/* Kept mounted and clipped instead of unmounting, so the wordmark
                fades away with the rail rather than blinking out first. */}
            <span
              className={cn(
                "truncate font-semibold tracking-tight",
                SIDEBAR_LABEL_MOTION,
                collapsed ? "max-w-0 opacity-0" : "max-w-[120px] opacity-100 delay-150",
              )}
            >
              {siteName}
            </span>
          </Link>
          {/*
            The account used to sit in this corner — and move down to the
            bottom only once the rail shut, which was the one place where the
            two states disagreed. It now lives in the footer in **both** of
            them, so the top of the panel is only the brand.
          */}
        </SidebarHeader>

        <SidebarContent>
          {/*
            No page name here.

            The panel used to repeat the current page's name above the
            navigation — "概览" over a list whose top row was also "概览",
            with that row highlighted. The selected row already says where you
            are; saying it twice is how a panel ends up looking like it was
            assembled from two pieces.
          */}
          {sections.map((section, idx) => (
            <SidebarGroup key={`${section.labelKey}-${idx}`} label={t(section.labelKey)}>
              <SidebarMenu>
                {section.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        href={item.href}
                        icon={<Icon className="h-4 w-4" />}
                        isActive={
                          isNavItemActive(pathname, item.href, { exact: item.exact }) ||
                          (item.altHrefs?.some((href) => isNavItemActive(pathname, href)) ?? false)
                        }
                      >
                        {t(item.labelKey)}
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroup>
          ))}
        </SidebarContent>

        <SidebarFooter>
          {/*
           * One column, always — open panel or icon rail.
           *
           * Two lines: the account and the collapse toggle. The account is
           * the line that used to move: it lived in the panel's top-right
           * corner and dropped to the bottom only when the rail shut. Now it
           * has one home, and nothing in the panel changes place between the
           * two states.
           */}
          <div className="flex flex-col items-start gap-1">
            {/* The account, in its permanent home. In the icon rail it shrinks
                to the bare avatar, because 64px has no room for a name. */}
            <UserMenu
              username={username}
              displayName={displayName}
              role={role}
              variant={collapsed ? "mini" : "panel"}
            />
            <SidebarToggle />
          </div>
        </SidebarFooter>
      </Sidebar>

      <SidebarInset>
        <AppHeader
          username={username}
          displayName={displayName}
          role={role}
          siteName={siteName}
          appIconUrl={appIconUrl}
        />
        {/*
          The notice, above the page and below the header.

          Not on the edge-to-edge routes. The assistant computes its height as
          "the viewport minus the app header" and pins its composer to the bottom
          of it, so a box inserted above the page does not push the content
          down — it pushes the composer *under the fold*, on the one screen whose
          height is exact. Skipping it there is the only arrangement where both
          the notice and the chat can be right; the notice centre still lists it.

          Inside `SidebarInset` rather than over the whole window: the panel is
          the app's frame, and a card crossing it would be a second frame. The
          component brings its own gutters, because it is a floating card on the
          page now rather than a band under the header.
        */}
        {announcements.length > 0 && !EDGE_TO_EDGE_ROUTES.has(pathname) && (
          <AnnouncementBanner announcements={announcements} />
        )}
        {/*
          The assistant owns the whole viewport, and the padding has to go on
          *this* element rather than be cancelled by the chat with negative
          margins. A child that reaches outside its parent is clipped here —
          SectionPageLayout renders the page body in an `overflow-hidden` box —
          so pulling the chat outwards with `-mx-*` cut its top bar and composer
          off at the edges. It looked fine on a desktop only because the centred
          reading column left enough slack to absorb the overflow, and only
          broke once the column was the full width of a phone.

          Dropping the padding here achieves the same edge-to-edge result with
          nothing outside the box, so there is nothing to clip.
        */}
        <main
          className={
            EDGE_TO_EDGE_ROUTES.has(pathname) ? "flex-1" : "flex-1 p-4 sm:p-6 lg:p-8"
          }
        >
          {children}
        </main>
      </SidebarInset>
    </div>
  );
}
