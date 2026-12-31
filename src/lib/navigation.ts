import {
  BarChart3,
  BookOpen,
  Boxes,
  FileText,
  FlaskConical,
  Image,
  KeyRound,
  Layers,
  LayoutDashboard,
  Megaphone,
  Package,
  Search,
  Server,
  Settings,
  Sparkles,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  labelKey: string;
  titleKey?: string;
  icon: LucideIcon;
  exact?: boolean;
  altHrefs?: string[];
}

export interface NavSection {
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
        href: "/admin/accounts/users",
        labelKey: "nav.accounts",
        titleKey: "admin.accounts.hub.title",
        icon: Users,
        altHrefs: ["/admin/accounts/groups", "/admin/accounts/keys"],
      },
      {
        href: "/admin/providers",
        labelKey: "nav.providers",
        titleKey: "admin.providers.hub.title",
        icon: Server,
        altHrefs: [
          "/admin/providers/media",
          "/admin/providers/search",
          "/admin/providers/other",
          "/admin/providers/plans",
        ],
      },
      { href: "/admin/model-notes", labelKey: "admin.modelNotes.nav", titleKey: "admin.modelNotes.title", icon: FileText },
      { href: "/admin/announcements", labelKey: "nav.announcements", titleKey: "admin.announcements.title", icon: Megaphone },
      { href: "/admin/docs", labelKey: "admin.docs.title", titleKey: "admin.docs.title", icon: BookOpen },
      { href: "/admin/settings", labelKey: "admin.settings.title", titleKey: "admin.settings.title", icon: Settings },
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

/**
 * The two workspaces. A route's prefix decides which space is active; an admin
 * can switch between them, a normal user only ever has the personal one.
 */
export type WorkspaceSpace = "personal" | "admin";

/** The four high-frequency destinations pinned in the top bar / mobile tab bar. */
export const PERSONAL_PRIMARY_HREFS = [
  "/dashboard",
  "/dashboard/models",
  "/dashboard/assistant",
  "/dashboard/docs",
];
export const ADMIN_PRIMARY_HREFS = [
  "/admin",
  "/admin/accounts/users",
  "/admin/providers",
  "/admin/usage",
];

export function spaceForPath(pathname: string | null | undefined): WorkspaceSpace {
  return pathname && pathname.startsWith("/admin") ? "admin" : "personal";
}

/**
 * Subpage destinations expanded from a hub, so 更多 / ⌘K can jump straight to a
 * group, a key list or a provider kind. Hubs stay pinned in the primary bar;
 * the directory lists the children instead, so only one entry is ever active.
 */
export const SUBPAGES: Record<string, NavItem[]> = {
  "/admin/accounts/users": [
    { href: "/admin/accounts/users", labelKey: "admin.accounts.tabs.users", titleKey: "admin.accounts.tabs.users", icon: Users, exact: true },
    { href: "/admin/accounts/groups", labelKey: "admin.accounts.tabs.groups", titleKey: "admin.accounts.tabs.groups", icon: Layers, exact: true },
    { href: "/admin/accounts/keys", labelKey: "admin.accounts.tabs.keys", titleKey: "admin.accounts.tabs.keys", icon: KeyRound, exact: true },
  ],
  "/admin/providers": [
    { href: "/admin/providers", labelKey: "admin.providers.tabs.models", titleKey: "admin.providers.tabs.models", icon: Server, exact: true },
    { href: "/admin/providers/media", labelKey: "admin.providers.tabs.media", titleKey: "admin.providers.tabs.media", icon: Image, exact: true },
    { href: "/admin/providers/search", labelKey: "admin.providers.tabs.search", titleKey: "admin.providers.tabs.search", icon: Search, exact: true },
    { href: "/admin/providers/other", labelKey: "admin.providers.tabs.others", titleKey: "admin.providers.tabs.others", icon: Boxes, exact: true },
    { href: "/admin/providers/plans", labelKey: "admin.providers.tabs.plans", titleKey: "admin.providers.tabs.plans", icon: Package, exact: true },
  ],
};

/**
 * 更多 grouped by function, not a replica of the old sidebar list. ⌘K keeps the
 * flat directory; the panel reads these groups so fourteen admin entries land
 * in four labelled clusters.
 */
export const MORE_GROUPS: Record<WorkspaceSpace, Array<{ labelKey: string; hrefs: string[] }>> = {
  admin: [
    { labelKey: "nav.group.overview", hrefs: ["/admin", "/admin/usage"] },
    { labelKey: "nav.group.accounts", hrefs: ["/admin/accounts/users", "/admin/accounts/groups", "/admin/accounts/keys"] },
    { labelKey: "nav.group.providers", hrefs: ["/admin/providers", "/admin/providers/media", "/admin/providers/search", "/admin/providers/other", "/admin/providers/plans"] },
    { labelKey: "nav.group.system", hrefs: ["/admin/model-notes", "/admin/announcements", "/admin/docs", "/admin/settings"] },
  ],
  personal: [
    { labelKey: "nav.group.workbench", hrefs: ["/dashboard", "/dashboard/plans", "/dashboard/announcements"] },
    { labelKey: "nav.group.dev", hrefs: ["/dashboard/models", "/dashboard/assistant"] },
    { labelKey: "nav.group.help", hrefs: ["/dashboard/docs", "/dashboard/settings"] },
  ],
};

/** The directory with hubs expanded into their subpages (for 更多 / ⌘K). */
export function directorySections(space: WorkspaceSpace): NavSection[] {
  return sectionsForSpace(space).map((section) => ({
    ...section,
    items: section.items.flatMap((item) => SUBPAGES[item.href] ?? [item]),
  }));
}

/** The directory (grouped) for a space: everything reachable in 更多 / ⌘K. */
export function sectionsForSpace(space: WorkspaceSpace): NavSection[] {
  return space === "admin"
    ? ADMIN_NAV.filter((section) => section.labelKey === "nav.sidebar.admin")
    : USER_NAV;
}

/** The pinned primary items for a space, in priority order. */
export function primaryItems(space: WorkspaceSpace): NavItem[] {
  const hrefs = space === "admin" ? ADMIN_PRIMARY_HREFS : PERSONAL_PRIMARY_HREFS;
  const all = flattenNav(sectionsForSpace(space));
  return hrefs
    .map((href) => all.find((item) => item.href === href))
    .filter((item): item is NavItem => Boolean(item));
}

/** Every navigable destination, used by the command palette and tests. */
export function flattenNav(sections: NavSection[]): NavItem[] {
  return sections.flatMap((section) => section.items);
}

export function navTitleKey(sections: NavSection[], pathname: string, isActive: (href: string, item: NavItem) => boolean): string | null {
  for (const section of sections) {
    for (const item of section.items) {
      if (isActive(pathname, item)) return item.titleKey ?? item.labelKey;
    }
  }
  return null;
}
