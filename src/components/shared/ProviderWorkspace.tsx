"use client";

/**
 * The provider worktop: a searchable, status-filterable directory on the left
 * and the selected provider's server-rendered detail on the right. Selection
 * is the only client state; every detail panel is rendered on the server bound
 * to its own provider and merely hidden when not selected, so switching can
 * never cross data and no secret ever reaches the client. On phones the
 * directory and the detail trade places, with a way back to the list.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Boxes, Image as ImageIcon, Package, Search, Server } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/Input";

export interface WorkspaceItem {
  id: string;
  name: string;
  enabled: boolean;
  meta?: string;
  icon?: "server" | "image" | "search" | "boxes" | "package";
}

const ICON_BG: Record<NonNullable<WorkspaceItem["icon"]>, string> = {
  server: "bg-primary/10 text-primary",
  image: "bg-info/10 text-info",
  search: "bg-success/10 text-success",
  boxes: "bg-warning/10 text-warning",
  package: "bg-chart-5/10 text-chart-5",
};

const ICONS = {
  server: Server,
  image: ImageIcon,
  search: Search,
  boxes: Boxes,
  package: Package,
} as const;

export function ProviderWorkspace({
  items,
  details,
  addSlot,
  empty,
  labels,
}: {
  items: WorkspaceItem[];
  /** Server-rendered detail panels keyed by provider id. */
  details: Record<string, ReactNode>;
  addSlot?: ReactNode;
  empty?: ReactNode;
  labels: {
    list: string;
    search: string;
    filter: string;
    all: string;
    enabled: string;
    disabled: string;
    noMatch: string;
    /** Empty directory (no providers at all) — distinct from a search miss. */
    empty: string;
    back: string;
  };
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "enabled" | "disabled">("all");
  const [selected, setSelected] = useState<string | null>(items[0]?.id ?? null);
  const [mobileDetail, setMobileDetail] = useState(false);

  const q = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      items.filter(
        (item) =>
          (filter === "all" || (filter === "enabled" ? item.enabled : !item.enabled)) &&
          (!q ||
            item.name.toLowerCase().includes(q) ||
            item.id.toLowerCase().includes(q) ||
            (item.meta ?? "").toLowerCase().includes(q)),
      ),
    [items, q, filter],
  );
  const selectedVisible = visible.some((item) => item.id === selected);
  const current = selectedVisible ? selected : (visible[0]?.id ?? null);

  // Deleting / filtering away the selected provider returns phones to the list
  // instead of silently showing somebody else's detail.
  useEffect(() => {
    if (selected && !selectedVisible) {
      setSelected(null);
      setMobileDetail(false);
    }
  }, [selected, selectedVisible]);
  useEffect(() => {
    if (!current) setMobileDetail(false);
  }, [current]);

  const filters = [
    { id: "all", label: labels.all },
    { id: "enabled", label: labels.enabled },
    { id: "disabled", label: labels.disabled },
  ] as const;

  return (
    <div className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-card md:flex-row md:items-stretch">
      <div className={cn("w-full shrink-0 border-b border-border md:w-[288px] md:border-b-0 md:border-r", mobileDetail && "hidden md:block")}>
        <div>
          <div className="space-y-2 border-b border-border p-2">
            <Input
              label={labels.search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div role="group" aria-label={labels.filter} className="flex gap-1 rounded-md bg-muted p-0.5">
              {filters.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={filter === option.id}
                  onClick={() => setFilter(option.id)}
                  className={cn(
                    "min-h-8 flex-1 rounded px-2 text-xs transition-colors",
                    filter === option.id
                      ? "bg-card font-medium text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <ul
            role="listbox"
            aria-label={labels.list}
            className="max-h-[60dvh] overflow-y-auto p-1"
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
              if (visible.length === 0) return;
              event.preventDefault();
              const index = visible.findIndex((item) => item.id === current);
              const step = event.key === "ArrowDown" ? 1 : visible.length - 1;
              const next = visible[(Math.max(index, 0) + step) % visible.length];
              setSelected(next.id);
              (event.currentTarget.querySelector(`#pw-opt-${next.id}`) as HTMLElement | null)?.focus();
            }}
          >
            {visible.map((item) => {
              const Icon = ICONS[item.icon ?? "server"];
              const active = item.id === current;
              return (
                <li key={item.id}>
                  <button
                    id={`pw-opt-${item.id}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      setSelected(item.id);
                      setMobileDetail(true);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm transition-colors",
                      active
                        ? "bg-sidebar-accent font-medium text-sidebar-foreground"
                        : "text-foreground hover:bg-accent",
                    )}
                  >
                    <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-md", ICON_BG[item.icon ?? "server"])}>
                      <Icon className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    <span
                      className={cn(
                        "h-2 w-2 shrink-0 rounded-full",
                        item.enabled ? "bg-success" : "bg-muted-foreground/40",
                      )}
                      title={item.enabled ? labels.enabled : labels.disabled}
                      aria-hidden
                    />
                  </button>
                </li>
              );
            })}
            {visible.length === 0 && (
              <li className="px-3 py-4 text-sm text-muted-foreground">
                {items.length === 0 ? labels.empty : labels.noMatch}
              </li>
            )}
          </ul>
          {addSlot && <div className="border-t border-border p-2">{addSlot}</div>}
        </div>
      </div>

      <div className={cn("min-w-0 flex-1 p-4 sm:p-5", !mobileDetail && "hidden md:block")}>
        <button
          type="button"
          onClick={() => setMobileDetail(false)}
          className="mb-2 inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
        >
          {labels.back}
        </button>
        {items.length === 0 ? (
          empty
        ) : current ? (
          <div key={current}>{details[current]}</div>
        ) : (
          <p className="py-6 text-sm text-muted-foreground">{labels.noMatch}</p>
        )}
      </div>
    </div>
  );
}