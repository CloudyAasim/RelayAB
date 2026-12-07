"use client";

export interface GrantOption {
  id: string;
  label: string;
  /** A short secondary label — the vendor or kind behind the row. */
  meta?: string;
}

/**
 * A two-column list of grantable rows.
 *
 * The search and plan pickers use the same shape in both the account modal and
 * the group editor; keeping one renderer means a row cannot look interactive
 * in one place and disabled in the other.
 */
export function GrantChecklist({
  options,
  selected,
  disabled = false,
  onToggle,
}: {
  options: GrantOption[];
  selected: Set<string>;
  disabled?: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
      {options.map((option) => (
        <label
          key={option.id}
          className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent"
        >
          <input
            type="checkbox"
            checked={selected.has(option.id)}
            disabled={disabled}
            onChange={() => onToggle(option.id)}
            className="h-4 w-4 rounded border-input text-primary focus:ring-ring disabled:opacity-50"
          />
          <span className="truncate">{option.label}</span>
          {option.meta ? (
            <span className="ml-auto shrink-0 text-xs text-muted-foreground">{option.meta}</span>
          ) : null}
        </label>
      ))}
    </div>
  );
}
