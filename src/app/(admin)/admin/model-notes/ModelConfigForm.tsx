"use client";

/**
 * src/app/(admin)/admin/model-notes/ModelConfigForm.tsx
 *
 * Every model the deployment serves, one collapsible row each, and the whole
 * section collapsible too.
 *
 * **Why collapsible.** Fifteen rows of eleven fields is two hundred controls on
 * one screen, and the operator's actual question is usually "what does this one
 * model do" — so a row is a summary line until it is asked for. The count of
 * annotated rows is on the header, which is the other question ("what have I
 * already written").
 *
 * **What a row edits.** Both halves, because they describe the same model: the
 * gateway configuration that decides how it behaves on the OpenAI-compatible
 * surface, and the prose the documentation shows. Media rows show their gateway
 * fields as read-only facts, because a media model is driven by its spec — see
 * `lib/admin/model-config.ts`.
 *
 * The fields inside an open row are grouped — identity, gateway, pricing, docs —
 * so eleven inputs do not read as one undifferentiated wall.
 */
import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { InfoHint } from "@/components/ui/InfoHint";
import { Badge } from "@/components/ui/Badge";
import { CollapsibleCard } from "@/components/ui/CollapsibleCard";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { MarkdownText } from "@/components/i18n/MarkdownText";
import { sanitizeLevelList } from "@/lib/providers/reasoning-levels";
import { cn } from "@/lib/utils";
import {
  modelConfigPayload,
  rowProblem,
  rowSummary,
  type ModelConfigRow,
} from "@/lib/admin/model-config";
import type { ModelPurpose } from "@/lib/db/types";

const num = (v: string, fallback: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * A price that is allowed to be blank.
 *
 * `num("")` answers 0, which for the cache prices means "this cache is free" —
 * so a field nobody touched would quietly reprice every cached request. Blank is
 * a value here: it means "charge the input price", which is the default a model
 * configured before caching existed must keep.
 */
const optionalNum = (v: string): number | undefined => {
  const raw = v.trim();
  if (raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * A comma- or space-separated list of level names, in the order written.
 *
 * Not lowercased and not validated against anything: the level a vendor calls
 * `xhigh` or `THINK_HIGH` is the level it calls that, and the value goes on the
 * wire exactly as typed. Only the separators and the duplicates go, so the list
 * reads the same on the way back.
 */
function parseLevelList(raw: string): string[] {
  return sanitizeLevelList(raw.split(/[,，\s]+/));
}

/** The identity of a row for both the open-set and the problem map. */
const rowKey = (r: ModelConfigRow): string =>
  r.store === "media" ? `m:${r.providerId}:${r.clientId}` : `p:${r.providerId}:${r.clientId}`;

/** A named cluster of fields inside an open row. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </p>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

export function ModelConfigForm({
  rows,
  defaultOpen = true,
}: {
  rows: ModelConfigRow[];
  /** The settings page folds this card; here it is the page content. */
  defaultOpen?: boolean;
}) {
  const t = useT();
  const [list, setList] = useState<ModelConfigRow[]>(rows);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  const update = (index: number, next: Partial<ModelConfigRow>) =>
    setList((prev) => prev.map((r, i) => (i === index ? { ...r, ...next } : r)));

  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const problemsAt = new Map<string, string>();
  list.forEach((r) => {
    const p = rowProblem(t, r);
    if (p) problemsAt.set(rowKey(r), p);
  });
  const ok = problemsAt.size === 0;

  const q = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      list
        .map((row, index) => ({ row, index }))
        .filter(
          ({ row }) =>
            !q ||
            row.clientId.toLowerCase().includes(q) ||
            row.providerName.toLowerCase().includes(q) ||
            (row.capability ?? "").toLowerCase().includes(q) ||
            row.displayName.toLowerCase().includes(q),
        ),
    [list, q],
  );

  const visibleKeys = visible.map(({ row }) => rowKey(row));
  const allOpen = visibleKeys.length > 0 && visibleKeys.every((k) => open.has(k));
  const expandAll = () => setOpen(new Set(visibleKeys));
  const collapseAll = () => setOpen(new Set());

  const annotated = list.filter(
    (r) =>
      r.note.trim() ||
      r.tags.trim() ||
      r.hidden ||
      (r.displayName.trim() && r.displayName.trim() !== r.clientId),
  ).length;
  const disabled = list.filter((r) => !r.enabled).length;

  /**
   * Its own endpoint, not the settings one.
   *
   * A model row writes to the *provider* record — the context window, the
   * prices, whether the gateway routes to it at all — as well as to the
   * documentation note. That is a different resource with a different failure
   * mode, and sending it to `/api/admin/settings` would be a lie about where the
   * data goes.
   */
  async function save() {
    if (!ok) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/model-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(modelConfigPayload(list)),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok: boolean; error?: { code?: string; message?: string } }
        | null;
      if (json?.ok) setMessage({ text: t("common.success"), ok: true });
      else
        setMessage({
          text: apiErrorMessage(t, json?.error?.code, json?.error?.message ?? `HTTP ${res.status}`),
          ok: false,
        });
    } catch {
      setMessage({ text: t("common.networkError"), ok: false });
    } finally {
      setBusy(false);
    }
  }

  return (
    <CollapsibleCard
      title={t("admin.modelConfig.title")}
      description={t("admin.modelConfig.desc")}
      meta={t("admin.modelConfig.summary", { total: list.length, annotated, disabled })}
      defaultOpen={defaultOpen}
      keepMounted
    >
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <Input
            label={t("admin.docsSettings.filter")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={expandAll}
          disabled={visible.length === 0 || allOpen}
        >
          {t("admin.modelConfig.expandAll")}
        </Button>
        <Button size="sm" variant="outline" onClick={collapseAll} disabled={open.size === 0}>
          {t("admin.modelConfig.collapseAll")}
        </Button>
      </div>

      <p className="mb-3 text-xs text-muted-foreground">
        {t("admin.modelConfig.summary", { total: list.length, annotated, disabled })}
        {q && (
          <>
            {" · "}
            {t("admin.modelConfig.showing", { shown: visible.length, total: list.length })}
          </>
        )}
      </p>

      <div className="space-y-3">
        {visible.map(({ row, index }) => {
          const key = rowKey(row);
          const isOpen = open.has(key);
          const problem = problemsAt.get(key);

          return (
            <div
              key={key}
              className={cn(
                "rounded-md border",
                problem ? "border-destructive/50" : "border-border",
              )}
            >
              <button
                type="button"
                onClick={() => toggle(key)}
                aria-expanded={isOpen}
                aria-controls={isOpen ? `mc-fields-${key}` : undefined}
                className="flex w-full items-center gap-2 px-3 py-2 text-left"
              >
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                    !isOpen && "-rotate-90",
                  )}
                />
                <code className="font-mono text-xs">{row.clientId}</code>
                <Badge tone={row.kind === "media" ? "purple" : "neutral"}>{row.kind}</Badge>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                  {rowSummary(t, row)}
                </span>
                {!row.enabled && (
                  <Badge tone="danger" className="shrink-0">
                    {t("admin.modelConfig.off")}
                  </Badge>
                )}
              </button>

              {/* Outside the folded fields: a refused row has to say so while it
                  is shut, or the list looks healthy and the save button refuses
                  to work for no visible reason. */}
              {problem && (
                <p className="px-3 pb-2 pl-9 text-xs text-destructive">{problem}</p>
              )}

              {isOpen && (
                <div id={`mc-fields-${key}`} className="space-y-4 border-t border-border px-3 pb-3 pt-3">
                  <Group title={t("admin.modelConfig.group.identity")}>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        label={t("admin.docsSettings.displayName")}
                        value={row.displayName}
                        onChange={(e) => update(index, { displayName: e.target.value })}
                      />
                      <div>
                        <label className="block text-sm font-medium text-foreground">
                          {t("admin.providers.create.clientModel")}
                        </label>
                        <div className="mt-1 flex h-9 items-center rounded-md border border-input bg-muted/40 px-3 font-mono text-sm text-muted-foreground">
                          {row.clientId}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          <MarkdownText text={t("admin.modelConfig.clientIdHint")} />
                        </p>
                      </div>
                      {row.gatewayEditable && (
                        <div>
                          <div className="flex items-center gap-1.5">
                            <label className="text-sm font-medium text-foreground">
                              {t("admin.modelConfig.purpose")}
                            </label>
                            <InfoHint text={t("admin.modelConfig.purposeHint")} />
                          </div>
                          <select
                            value={row.purpose ?? "chat"}
                            onChange={(e) =>
                              update(index, { purpose: e.target.value as ModelPurpose })
                            }
                            className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <option value="chat">{t("admin.modelConfig.purpose.chat")}</option>
                            <option value="embedding">
                              {t("admin.modelConfig.purpose.embedding")}
                            </option>
                            <option value="rerank">
                              {t("admin.modelConfig.purpose.rerank")}
                            </option>
                            <option value="moderation">
                              {t("admin.modelConfig.purpose.moderation")}
                            </option>
                          </select>
                        </div>
                      )}
                    </div>
                  </Group>

                  <Group title={t("admin.modelConfig.group.gateway")}>
                    {row.gatewayEditable ? (
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        <Input
                          label={t("admin.providers.create.upstreamModel")}
                          value={row.upstreamId}
                          onChange={(e) => update(index, { upstreamId: e.target.value })}
                        />
                        <Input
                          type="number"
                          label={t("admin.providers.create.contextLength")}
                          labelHint={t("admin.modelConfig.factsHint")}
                          value={String(row.contextLength)}
                          onChange={(e) =>
                            update(index, { contextLength: num(e.target.value, row.contextLength) })
                          }
                        />
                        <Input
                          type="number"
                          label={t("admin.providers.create.maxOutput")}
                          value={String(row.maxOutputTokens)}
                          onChange={(e) =>
                            update(index, {
                              maxOutputTokens: num(e.target.value, row.maxOutputTokens),
                            })
                          }
                        />
                        {/*
                          The thinking levels, declared here like the window
                          and the cap beside it.

                          They used to be reachable only by scraping a
                          vendor's model list, which means they were
                          unreachable for every vendor that does not publish
                          them — and most do not. So the answer to "which
                          levels does this model take" was whatever this
                          system guessed, for the models that matter most.

                          Comma separated, because that is how a vendor's
                          documentation writes them, and the wire value is
                          passed through exactly as typed.
                        */}
                        <Input
                          label={t("admin.providers.create.reasoningLevels")}
                          labelHint={t("admin.providers.create.reasoningLevelsHint")}
                          placeholder="minimal, low, medium, high"
                          value={(row.reasoningLevels ?? []).join(", ")}
                          onChange={(e) =>
                            update(index, {
                              reasoningLevels: parseLevelList(e.target.value),
                            })
                          }
                        />
                        {/*
                          The declaration, and the reason it is a checkbox
                          rather than more empty state.

                          Leaving the levels blank is ambiguous: it reads the
                          same for "nobody has written them down yet" and for
                          "this model has none, the vendor ignores the
                          parameter" — which is a fact about a real model
                          here, and the one that must switch the assistant's
                          control off. Only somebody who has read the vendor's
                          documentation can tell the two apart, so the box
                          asks them to. Left ticked by default, because a model
                          nobody has checked must keep a working control.
                        */}
                        <label className="flex items-start gap-2 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={row.reasoningEffortSupported !== false}
                            onChange={(e) =>
                              update(index, {
                                reasoningEffortSupported: e.target.checked,
                              })
                            }
                          />
                          <span>
                            {t("admin.providers.create.reasoningEffortSupported")}
                          </span>
                        </label>
                        {/*
                          The switch, and it is a separate box because the two
                          fail differently. A model that cannot take an effort
                          may still obey a disable, and one that obeys a
                          disable may have no levels at all. Ticking both off
                          is a real configuration — it is a model that thinks
                          on its own terms and answers in one shot.
                        */}
                        <label className="flex items-start gap-2 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={row.thinkingSwitchSupported !== false}
                            onChange={(e) =>
                              update(index, {
                                thinkingSwitchSupported: e.target.checked,
                              })
                            }
                          />
                          <span>
                            {t("admin.providers.create.thinkingSwitchSupported")}
                          </span>
                        </label>
                      </div>
                    ) : (
                      <div className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                        {t("admin.modelConfig.mediaReadonly", {
                          capability: row.capability ?? "—",
                          endpoint: row.endpoint ?? "—",
                          price: String(row.pricePerItem ?? 0),
                        })}
                      </div>
                    )}
                    <label className="flex items-center gap-2 text-sm text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={row.enabled}
                        disabled={!row.gatewayEditable}
                        onChange={(e) => update(index, { enabled: e.target.checked })}
                      />
                      {t("admin.modelConfig.gatewayEnabled")}
                    </label>
                  </Group>

                  {row.gatewayEditable && (
                    <Group title={t("admin.modelConfig.group.pricing")}>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        <Input
                          type="number"
                          label={t("admin.providers.create.inputCost")}
                          value={String(row.inputCost)}
                          onChange={(e) =>
                            update(index, { inputCost: num(e.target.value, row.inputCost) })
                          }
                        />
                        <Input
                          type="number"
                          label={t("admin.providers.create.outputCost")}
                          value={String(row.outputCost)}
                          onChange={(e) =>
                            update(index, { outputCost: num(e.target.value, row.outputCost) })
                          }
                        />
                        {/*
                          Blank-capable, unlike the two above. `num("")`
                          would answer 0, and here 0 means "this cache is
                          free" — so a field the operator never touched
                          would silently reprice every cached request.
                          Blank has to stay blank.
                        */}
                        <Input
                          type="number"
                          label={t("admin.providers.create.cachedInputCost")}
                          hint={t("admin.providers.create.cachedInputCostSame")}
                          labelHint={t("admin.providers.models.cacheCostHint")}
                          value={row.cachedInputCost === undefined ? "" : String(row.cachedInputCost)}
                          onChange={(e) =>
                            update(index, {
                              cachedInputCost: optionalNum(e.target.value),
                            })
                          }
                        />
                        <Input
                          type="number"
                          label={t("admin.providers.create.cacheWriteCost")}
                          hint={t("admin.providers.create.cachedInputCostSame")}
                          value={row.cacheWriteCost === undefined ? "" : String(row.cacheWriteCost)}
                          onChange={(e) =>
                            update(index, { cacheWriteCost: optionalNum(e.target.value) })
                          }
                        />
                      </div>
                    </Group>
                  )}

                  <Group title={t("admin.modelConfig.group.docs")}>
                    <div>
                      <label htmlFor={`mc-note-${key}`} className="block text-sm font-medium text-foreground">
                        {t("admin.docsSettings.note")}
                      </label>
                      <textarea
                        id={`mc-note-${key}`}
                        rows={3}
                        value={row.note}
                        onChange={(e) => update(index, { note: e.target.value })}
                        className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        label={t("admin.docsSettings.tags")}
                        hint={t("admin.docsSettings.tagsHint")}
                        value={row.tags}
                        onChange={(e) => update(index, { tags: e.target.value })}
                      />
                      <div className="flex flex-col justify-end gap-2 pb-1">
                        <label className="flex items-center gap-2 text-sm text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={row.hidden}
                            onChange={(e) => update(index, { hidden: e.target.checked })}
                          />
                          {t("admin.docsSettings.hidden")}
                        </label>
                      </div>
                    </div>
                  </Group>
                </div>
              )}
            </div>
          );
        })}

        {visible.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("admin.modelNotes.noMatch")}</p>
        )}
      </div>

      {/* Pinned to the bottom of the viewport while the list scrolls, so the
          save button and its refusal message stay reachable on a long list. */}
      <div className="sticky bottom-0 z-10 mt-4 flex flex-wrap items-center gap-3 rounded-md border border-border bg-card px-3 py-2">
        <Button onClick={save} disabled={busy || !ok}>
          {busy ? t("admin.docsSettings.saving") : t("admin.docsSettings.save")}
        </Button>
        {!ok && (
          <span className="text-sm text-destructive">
            {t("admin.modelConfig.fixFirst", { n: problemsAt.size })}
          </span>
        )}
        {ok && message && (
          <span className={`text-sm ${message.ok ? "text-muted-foreground" : "text-destructive"}`}>
            {message.text}
          </span>
        )}
      </div>
    </CollapsibleCard>
  );
}
