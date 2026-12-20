"use client";

import { useState, type ReactNode } from "react";

/**
 * Table rows that fold after a short preview.
 *
 * The key list on the dashboard grows without bound, and a long list buries
 * the usage section below it. Only the first `initial` rows render until the
 * reader asks for the rest.
 */
export function ExpandableTableRows({
  rows,
  initial,
  colSpan,
  moreLabel,
  lessLabel,
}: {
  rows: ReactNode[];
  initial: number;
  colSpan: number;
  moreLabel: string;
  lessLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const hidden = rows.length - initial;
  if (hidden <= 0) return <>{rows}</>;
  const shown = open ? rows : rows.slice(0, initial);
  return (
    <>
      {shown}
      <tr>
        <td colSpan={colSpan} className="px-3 py-1.5 text-center">
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            className="text-xs font-medium text-primary underline-offset-2 hover:underline"
          >
            {open ? lessLabel : moreLabel}
          </button>
        </td>
      </tr>
    </>
  );
}
