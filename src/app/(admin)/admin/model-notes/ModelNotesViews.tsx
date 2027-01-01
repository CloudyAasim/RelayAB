"use client";

/**
 * Two sibling views over the same page: the model configuration and the
 * parameter-guide pages. Both stay mounted (the inactive one is hidden), so
 * switching never discards a half-typed draft or the operator's own folding,
 * and each keeps its own save. No programmatic clicking: the guide editor
 * opens by default on its own, and whatever the operator folds stays folded.
 */
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n/I18nProvider";

const IDS = ["config", "guide"] as const;
type View = (typeof IDS)[number];

export function ModelNotesViews({ config, guide }: { config: ReactNode; guide: ReactNode }) {
  const t = useT();
  const [view, setView] = useState<View>("config");
  const tabs = [
    { id: "config", label: t("admin.modelNotes.tab.config") },
    { id: "guide", label: t("admin.modelNotes.tab.guide") },
  ] as const;
  return (
    <div className="space-y-3">
      <div
        role="tablist"
        aria-label={t("admin.modelNotes.title")}
        className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1"
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          const i = IDS.indexOf(view);
          const step = event.key === "ArrowRight" ? 1 : IDS.length - 1;
          const next = IDS[(i + step) % IDS.length];
          setView(next);
          (event.currentTarget.querySelector(`#mn-tab-${next}`) as HTMLElement | null)?.focus();
        }}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            id={`mn-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={view === tab.id}
            aria-controls={`mn-panel-${tab.id}`}
            tabIndex={view === tab.id ? 0 : -1}
            onClick={() => setView(tab.id)}
            className={cn(
              "min-h-10 rounded-md px-3 py-1.5 text-sm transition-colors",
              view === tab.id
                ? "bg-card font-medium text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="mn-panel-config"
        aria-labelledby="mn-tab-config"
        hidden={view !== "config"}
      >
        {config}
      </div>
      <div
        role="tabpanel"
        id="mn-panel-guide"
        aria-labelledby="mn-tab-guide"
        hidden={view !== "guide"}
      >
        {guide}
      </div>
    </div>
  );
}