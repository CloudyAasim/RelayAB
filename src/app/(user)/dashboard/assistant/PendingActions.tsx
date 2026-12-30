"use client";

/**
 * app/(user)/dashboard/assistant/PendingActions.tsx
 *
 * The human half of the assistant's write path.
 *
 * Every card here is a change the assistant *wants* to make. Nothing has
 * happened yet — the provider layer is untouched until 确认 is pressed, and the
 * diff shown is computed from the current row, not from what the assistant
 * believed the row to be.
 *
 * The approve button disables itself the moment it is pressed. That is not
 * cosmetic: the server claims the action with a `status = 'pending'` predicate,
 * so a double-click or a second tab is reported as "already handled" instead of
 * writing twice, and the UI should not pretend otherwise.
 */
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { announcePendingChanged, onPendingChanged } from "@/lib/assistant/pending-bus";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";

export interface AssistantActionView {
  id: string;
  kind: string;
  targetId: string | null;
  summary: string;
  diff: string;
  status: "pending" | "applied" | "rejected" | "failed";
  result: string | null;
  createdAt: string;
}

const STATUS_TONE: Record<AssistantActionView["status"], "warning" | "success" | "slate" | "danger"> = {
  pending: "warning",
  applied: "success",
  rejected: "slate",
  failed: "danger",
};

/** A create cannot be completed without a key, and the key is not in the action. */
const CREATE_KINDS = new Set(["provider.create", "media_provider.create", "search_provider.create"]);

/**
 * Why the last decision was refused, held above the drawer.
 *
 * This component is rendered *inside* a Radix `Sheet`, and the sheet unmounts
 * its content on close. Two fixes ago the banner was moved above the
 * empty-state early return so it would survive the queue emptying — which it
 * does — but the queue emptying is not the only way this component stops
 * being on screen. Closing the drawer unmounts it outright, and the reason an
 * apply failed went with it: the banner appeared, the administrator read it,
 * they went back to the conversation, and reopening the drawer found an empty
 * queue with no account of why. There is nowhere else to look — the panel
 * reads pending only, so the row the server wrote the reason into is not in
 * this list at all.
 *
 * Context rather than props because the element is built by the server page
 * and handed down as `pendingPanel`; threading a callback into it from there
 * would mean the page holding client state it has no business holding.
 */
const PendingErrorContext = createContext<PendingErrorState>([null, () => {}]);
type PendingErrorState = [string | null, (message: string | null) => void];

export function PendingErrorProvider({
  error,
  onError,
  children,
}: {
  error: string | null;
  onError: (message: string | null) => void;
  children: React.ReactNode;
}) {
  return <PendingErrorContext.Provider value={[error, onError]}>{children}</PendingErrorContext.Provider>;
}

/** For tests and for anything rendering the queue without the drawer. */
export function usePendingError(): PendingErrorState {
  return useContext(PendingErrorContext);
}

/**
 * The pending-proposal queue.
 *
 * Only the reason a decision was refused is owned above this boundary. The
 * rest stays here, and should: `actions` is refetched on mount, and a key draft
 * is something an administrator abandons by closing the drawer — keeping that
 * across the boundary would put a secret in a tab after the thing it was for
 * is gone.
 */
export function PendingActions({ isAdmin }: { isAdmin: boolean }) {
  const t = useT();
  const [error, setError] = usePendingError();
  const [actions, setActions] = useState<AssistantActionView[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await fetch("/api/assistant/actions?status=pending", { cache: "no-store" });
    const json = (await res.json().catch(() => null)) as
      | { data?: { actions?: AssistantActionView[] } }
      | null;
    setActions(json?.data?.actions ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * The other half of the page.
   *
   * This list used to be read on mount and after this component's own approve
   * or reject, and at no other time. A turn that created proposals updated the
   * badge above and left this list showing nothing, and returning to a tab left
   * both showing whatever was true when it was last looked at.
   */
  useEffect(() => onPendingChanged(() => void load()), [load]);

  async function decide(id: string, decision: "approve" | "reject") {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/assistant/actions/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok: boolean; error?: { code?: string; message?: string } }
        | null;
      if (!json?.ok) {
        setError(
          apiErrorMessage(t, json?.error?.code, json?.error?.message ?? `HTTP ${res.status}`),
        );
        await load();
        return;
      }
      await load();
      // The badge over this panel keeps its own copy of the count. Announcing
      // after the list settles means the two are never briefly disagreeing.
      announcePendingChanged();
    } catch {
      setError(t("common.networkError"));
    } finally {
      setBusyId(null);
    }
  }

  /**
   * The failure banner.
   *
   * It used to be rendered *inside* the list, below the empty-state return. That
   * made it disappear in precisely the case it exists for: the server marks a
   * failed apply `failed` before it answers, so the reload that follows removes
   * the card from the pending queue, the queue empties, and the component took
   * the early return — unmounting the message that explained why the apply had
   * just failed. What the administrator saw was a sentence that appeared for one
   * round trip and was gone before it could be read.
   *
   * It is above that return now, so it survives the queue becoming empty. It is
   * the server's own wording — for a media provider that is the list of every
   * field it objected to — and there is nowhere else for an administrator to
   * read it: the queue is pending-only, so the row the server wrote the reason
   * into is not in this list at all.
   */
  const errorBanner = error ? (
    <pre className="overflow-x-auto rounded-md bg-destructive/10 p-3 text-xs text-destructive">
      {error}
    </pre>
  ) : null;

  if (actions.length === 0) {
    // Inside the drawer this used to render nothing at all, which reads as a
    // broken panel rather than an empty queue.
    return (
      <div className="space-y-3">
        {errorBanner}
        <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
          {t("actions.empty")}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {errorBanner}
      {actions.map((a) => (
        <div key={a.id} className="space-y-2 rounded-md border border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONE[a.status]}>{t(`actions.status.${a.status}`)}</Badge>
            <span className="text-xs text-muted-foreground">{a.kind}</span>
          </div>
          <p className="text-sm font-medium">{a.summary}</p>
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-muted/40 p-2 text-xs">
            {a.diff}
          </pre>
          {a.status === "pending" && isAdmin && (
            <div className="space-y-2">
              {/* The secret never passes through this panel: it is typed into
                  the assistant's secure input box, encrypted server-side, and
                  consumed at apply time. This screen only shows the change. */}
              {CREATE_KINDS.has(a.kind) && (
                <p className="text-xs text-muted-foreground">{t("actions.secureKeyNote")}</p>
              )}
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  disabled={busyId === a.id}
                  onClick={() => decide(a.id, "approve")}
                >
                  {t("actions.approve")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyId === a.id}
                  onClick={() => decide(a.id, "reject")}
                >
                  {t("actions.reject")}
                </Button>
              </div>
            </div>
          )}
          {a.status === "pending" && !isAdmin && (
            <p className="text-xs text-muted-foreground">{t("actions.adminOnly")}</p>
          )}
        </div>
      ))}
    </div>
  );
}
