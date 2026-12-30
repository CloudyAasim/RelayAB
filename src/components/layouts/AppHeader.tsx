"use client";

import Link from "next/link";
import { ChevronDown, LayoutDashboard, LogOut, Palette } from "lucide-react";
import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/Popover";
import { cn } from "@/lib/utils";
import { logoutAction } from "@/app/(auth)/logout-action";
import { useT } from "@/components/i18n/I18nProvider";
import { ThemeToggle } from "./ThemeToggle";
import { LocaleSwitcher } from "@/components/i18n/LocaleSwitcher";

/**
 * The account menu in the top bar: who you are, how this browser looks, and
 * the way out. Appearance lives here because it belongs to the person, not to
 * the deployment.
 */
export function UserMenu({
  username,
  displayName,
  role,
  variant = "full",
}: {
  username: string;
  displayName?: string;
  role: "admin" | "user";
  variant?: "full" | "panel" | "mini";
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const name = displayName?.trim() || username;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("nav.user.menu")}
          className={cn(
            "rounded border border-border bg-card text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            variant === "mini"
              ? "flex h-8 w-10 items-center justify-start pl-2"
              : variant === "panel"
                ? "flex h-9 w-full items-center gap-2 px-2"
                : "inline-flex h-9 items-center gap-2 px-2.5",
          )}
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
            {username.slice(0, 1).toUpperCase()}
          </span>
          {variant !== "mini" && (
            <span className={variant === "panel" ? "truncate" : "hidden max-w-[10rem] truncate sm:inline"}>
              {username}
            </span>
          )}
          {variant !== "mini" && (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={variant === "panel" ? "top" : "bottom"}
        align={variant === "panel" ? "start" : "end"}
        sideOffset={8}
        className={variant === "panel" ? "w-[calc(var(--sidebar-panel-width)-1.5rem)] p-0" : "w-60 p-0"}
      >
        <div className="border-b border-border px-4 py-3">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="truncate text-xs text-muted-foreground">
            @{username} · {role === "admin" ? t("nav.user.adminBadge") : t("nav.user.userBadge")}
          </p>
        </div>
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <Palette className="h-4 w-4" aria-hidden />
            {t("theme.toggle")}
          </span>
          <ThemeToggle />
        </div>
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <span className="text-sm text-muted-foreground">{t("footer.language")}</span>
          <LocaleSwitcher />
        </div>
        {role === "admin" && (
          <Link
            href="/admin"
            className="flex items-center gap-2 rounded-b px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
            onClick={() => setOpen(false)}
          >
            <LayoutDashboard className="h-4 w-4 text-muted-foreground" aria-hidden />
            {t("nav.user.adminPanel")}
          </Link>
        )}
        <form action={logoutAction}>
          <button
            type="submit"
            className="flex w-full items-center gap-2 border-t border-border px-3 py-2 text-left text-sm text-destructive hover:bg-destructive/10"
          >
            <LogOut className="h-4 w-4" aria-hidden />
            {t("nav.logout")}
          </button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
