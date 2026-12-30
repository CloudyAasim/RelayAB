import {
  BarChart3,
  BookOpen,
  FileText,
  FlaskConical,
  LayoutDashboard,
  Megaphone,
  Package,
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
