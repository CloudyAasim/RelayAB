"use client";

/**
 * Try a search backend, in the same three configurations the model testers use:
 *
 *   本账号      the deployment's own search, billed to this account (admin only)
 *   服务密钥    paste an `sk-relay-…` key and call `/v1/search` with it
 *   其他服务商  ask a vendor directly, with that vendor's own parameters
 *
 * The configuration names used to be 本站搜索 / 其他服务商 here, which read as a
 * different concept from the one on the text and media tabs; they are the same
 * question ("who answers, and who pays"), so they are the same three choices.
 *
 * The account path is admin-only and **billed**: it goes through the same
 * settlement as `POST /v1/search`, so the account that presses the button pays
 * the price and the call shows up in the usage tables.
 */
import { useState } from "react";

import { Card, CardHeader } from "@/components/ui/Card";
import { OtherSearchProbe, type OtherSearchLabels } from "./OtherSearchProbe";
import type { RawRequestLabels } from "./RawRequestPanel";
import { Input } from "@/components/ui/Input";
import { MarkdownText } from "@/components/i18n/MarkdownText";
import { searchResultsToMarkdown } from "@/lib/search/markdown";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError, type ApiResponseSnapshot } from "@/lib/client/api";
import { meApi, type SearchTestResult } from "@/features/me/api";
import { CallInspector, type CallRecord } from "./CallInspector";
import { CopyFeedback } from "@/components/docs/CopyFeedback";
import { useCopyFeedback } from "@/components/docs/use-copy-feedback";

export interface SearchTestLabels {
  title: string;
  desc: string;
  query: string;
  placeholder: string;
  run: string;
  charged: string;
  latency: string;
  empty: string;
  unavailable: string;
  failed: string;
  /** The label of the service picker, when there is more than one. */
  whichService: string;
  /** The picker's "nobody chose" entry. */
  whichServiceNone: string;
  /** The picker's entry when the deployment has exactly one service. */
  whichServiceNoneOne: string;
  /** The result view toggle and copy control. */
  viewList: string;
  viewMarkdown: string;
  copy: string;
  copied: string;
}

/** What `POST /api/me/search-test` answers with — declared once, in `features/me/api.ts`. */
type TestResult = SearchTestResult;

type Mode = "account" | "key" | "other";

/** `/v1/search` and the admin route both cap the result count at this. */
const OWN_SEARCH_MAX = 8;

function ResultViewToggle({
  view,
  onChange,
  labels,
}: {
  view: "list" | "markdown";
  onChange: (view: "list" | "markdown") => void;
  labels: { list: string; markdown: string };
}) {
  return (
    <div className="flex gap-1">
      {(
        [
          { id: "list" as const, label: labels.list },
          { id: "markdown" as const, label: labels.markdown },
        ]
      ).map((entry) => (
        <button
          key={entry.id}
          type="button"
          onClick={() => onChange(entry.id)}
          className={
            view === entry.id
              ? "rounded-md border border-primary bg-primary/5 px-2 py-0.5 text-xs font-medium text-foreground"
              : "rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted/50"
          }
        >
          {entry.label}
        </button>
      ))}
    </div>
  );
}

export function SearchTester({
  embedded = false,
  isAdmin = false,
  otherLabels,
  rawLabels,
  config,
  resultCount,
  serviceKey,
  notAdmin,
  configLabel,
  labels,
  backendName,
  services = [],
}: {
  /** Rendered inside the test card's tab instead of its own card. */
  embedded?: boolean;
  /** Only an administrator may run the deployment's own search. */
  isAdmin?: boolean;
  labels: SearchTestLabels;
  /** The 其他服务商 form's labels. */
  otherLabels: OtherSearchLabels;
  rawLabels: RawRequestLabels;
  /** What the three configurations are called. */
  config: { account: string; key: string; other: string };
  resultCount: string;
  serviceKey: string;
  notAdmin: string;
  configLabel: string;
  /** The backend `/v1/search` is using, or null when none is configured. */
  backendName: string | null;
  /** The deployment's search services, by client-visible names. */
  services?: Array<{ id: string; name: string }>;
}) {
  const t = useT();
  const [mode, setMode] = useState<Mode>(isAdmin ? "account" : "key");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState("6");
  const [relayKey, setRelayKey] = useState("");
  const [service, setService] = useState("");
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Per-field sentences from a `validation_failed` envelope, keyed by field name. */
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]> | null>(null);
  const [test, setTest] = useState<TestResult | null>(null);
  const [raw, setRaw] = useState<unknown>(null);
  const [view, setView] = useState<"list" | "markdown">("list");
  const { status: copyStatus, copy: copyResults, reset: resetCopy } = useCopyFeedback();
  const [latency, setLatency] = useState<number | null>(null);
  const [call, setCall] = useState<CallRecord | null>(null);

  const available = Boolean(backendName);

  /** The first sentence the server wrote about one field, if it wrote any. */
  function fieldError(field: string): string | undefined {
    return fieldErrors?.[field]?.[0];
  }

  /** Field sentences with no input of their own on this form. */
  const otherFieldErrors = Object.entries(fieldErrors ?? {}).filter(
    ([field]) => !["query", "limit"].includes(field),
  );

  async function runAccount(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    resetCopy();
    setTesting(true);
    setError(null);
    setFieldErrors(null);
    setTest(null);
    setCall(null);
    const body = { query, limit: Number(limit) || 6, ...(service ? { service } : {}) };
    const headers = { "Content-Type": "application/json" };
    const started = Date.now();
    const observed: { response: ApiResponseSnapshot | null } = { response: null };
    try {
      const data = await meApi.searchTest(body, {
        onResponse: (response) => {
          observed.response = response;
        },
      });
      const response = observed.response;
      setCall({
        method: "POST",
        // The path is shown, not called: the request itself goes through
        // `meApi` → `apiFetch`, which owns the URL and the envelope.
        url: "/api/me/search-test",
        headers,
        body,
        // The callback sees the real exchange before apiFetch decides
        // success/failure; do not replace its status, headers or body.
        status: response?.status ?? 0,
        latencyMs: data.latencyMs ?? Date.now() - started,
        responseHeaders: response?.headers,
        responseBody: response?.body,
      });
      setTest(data);
    } catch (err) {
      if (err instanceof ApiClientError) {
        const response = observed.response;
        // The inspector still shows the failure the route answered with, and
        // the sentence the user reads comes from the code, not the server's
        // English.
        setCall({
          method: "POST",
          url: "/api/me/search-test",
          headers,
          body,
          status: response?.status ?? err.status,
          latencyMs: Date.now() - started,
          responseHeaders: response?.headers,
          responseBody: response
            ? response.body
            : {
                ok: false,
                error: {
                  code: err.code,
                  message: err.message,
                  ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
                  ...(err.details !== undefined ? { details: err.details } : {}),
                },
              },
        });
        setError(apiErrorMessage(t, err.code, err.message));
        setFieldErrors(err.fieldErrors ?? null);
      } else {
        setError(t("common.networkError"));
      }
    } finally {
      setTesting(false);
    }
  }

  async function runKey(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!relayKey.trim()) return;
    resetCopy();
    setTesting(true);
    setError(null);
    // The gateway path carries no field sentences of its own; whatever the
    // account path left behind must not stay on screen.
    setFieldErrors(null);
    setRaw(null);
    setLatency(null);
    setCall(null);
    const body = { query, limit: Math.min(Number(limit) || 6, OWN_SEARCH_MAX) };
    const headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${relayKey.trim()}`,
    };
    const started = Date.now();
    try {
      const res = await fetch("/v1/search", {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      const responseHeaders = Object.fromEntries(res.headers.entries());
      const rawText = await res.text().catch(() => "");
      let responseBody: unknown = rawText;
      try {
        responseBody = JSON.parse(rawText);
      } catch {
        /* non-JSON failure body */
      }
      setLatency(Date.now() - started);
      setCall({
        method: "POST",
        url: "/v1/search",
        headers,
        body,
        status: res.status,
        latencyMs: Date.now() - started,
        responseHeaders,
        responseBody,
      });
      if (!res.ok) {
        const err = (responseBody as { error?: { code?: string; message?: string } } | null)?.error;
        // `rate_limited` here is the search backend throttling us, not someone
        // guessing a password: the sign-in sentence ("too many failed attempts")
        // would accuse the operator of something they did not do, so the
        // backend's own words are shown instead.
        setError(
          err?.code === "rate_limited"
            ? err.message ?? t("common.failed")
            : apiErrorMessage(t, err?.code, err?.message ?? `HTTP ${res.status}`),
        );
        return;
      }
      setRaw(responseBody);
    } catch {
      setError(t("common.networkError"));
    } finally {
      setTesting(false);
    }
  }

  const content = (
    <div className="space-y-4">
      <Select
        label={configLabel}
        value={mode}
        onChange={(e) => setMode(e.target.value as Mode)}
        hint={!isAdmin ? notAdmin : undefined}
      >
        <option value="account" disabled={!isAdmin}>
          {config.account}
        </option>
        <option value="key">{config.key}</option>
        <option value="other">{config.other}</option>
      </Select>

      {mode === "other" ? (
        <OtherSearchProbe labels={otherLabels} rawLabels={rawLabels} />
      ) : mode === "key" ? (
        <form onSubmit={runKey} className="space-y-3">
          <Input
            label={serviceKey}
            type="password"
            autoComplete="off"
            placeholder="sk-relay-..."
            value={relayKey}
            onChange={(e) => setRelayKey(e.target.value)}
          />
          <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
            <Input
              label={labels.query}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={labels.placeholder}
            />
            <Input
              label={resultCount}
              type="number"
              min={1}
              max={OWN_SEARCH_MAX}
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
            />
          </div>
          <div className="rounded-md border border-border bg-muted/30 p-2">
            <p className="text-xs text-muted-foreground">POST /v1/search</p>
            <code className="break-all text-xs text-foreground">Authorization: Bearer sk-relay-…</code>
          </div>
          <Button type="submit" loading={testing} disabled={!query.trim() || !relayKey.trim()}>
            {labels.run}
          </Button>
        </form>
      ) : !available ? (
        <p className="text-sm text-muted-foreground">{labels.unavailable}</p>
      ) : (
        <>
          <form onSubmit={runAccount} className="flex flex-wrap items-end gap-2">
            {services.length > 0 && (
              <div className="min-w-[200px]">
                <label className="mb-1.5 block text-sm font-medium" htmlFor="search-test-service">
                  {labels.whichService}
                </label>
                <select
                  id="search-test-service"
                  value={service}
                  onChange={(e) => setService(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">
                    {services.length === 1 ? labels.whichServiceNoneOne : labels.whichServiceNone}
                  </option>
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="min-w-[240px] flex-1">
              <Input
                label={labels.query}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={labels.placeholder}
                error={fieldError("query")}
              />
            </div>
            <div className="w-28">
              <Input
                label={resultCount}
                type="number"
                min={1}
                max={OWN_SEARCH_MAX}
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                error={fieldError("limit")}
              />
            </div>
            <Button type="submit" loading={testing} disabled={!query.trim()}>
              {labels.run}
            </Button>
          </form>
        </>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}
      {otherFieldErrors.length > 0 && (
        <ul className="list-disc pl-4 text-xs text-destructive">
          {otherFieldErrors.map(([field, messages]) => (
            <li key={field}>
              {field}: {messages.join("; ")}
            </li>
          ))}
        </ul>
      )}

      {test && (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            {labels.latency.replace("{ms}", String(test.latencyMs)).replace("{backend}", test.backend)}
          </p>
          <p className="text-sm text-muted-foreground">
            {labels.charged
              .replace("{credits}", String(test.credits))
              .replace("{remaining}", String(test.remaining ?? 0))}
          </p>
          {test.results.length === 0 ? (
            <p className="text-xs text-muted-foreground">{labels.empty}</p>
          ) : (
            <>
              <ResultViewToggle
                view={view}
                onChange={setView}
                labels={{ list: labels.viewList, markdown: labels.viewMarkdown }}
              />
              {view === "markdown" ? (
                <div className="space-y-2">
                  <MarkdownText
                    text={searchResultsToMarkdown(query, test.results, { provider: test.provider })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-busy={copyStatus === "copying" || undefined}
                    onClick={() =>
                      void copyResults(
                        searchResultsToMarkdown(query, test.results, { provider: test.provider }),
                      )
                    }
                  >
                    {copyStatus === "copied" ? labels.copied : labels.copy}
                  </Button>
                  {copyStatus === "failed" && (
                    <CopyFeedback message={t("docs.copy.failed")} />
                  )}
                </div>
              ) : (
                <ol className="list-decimal space-y-2 pl-5">
                  {test.results.map((r) => (
                    <li key={r.url} className="text-sm">
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-primary hover:underline"
                      >
                        {r.title}
                      </a>
                      <p className="break-all text-xs text-muted-foreground">{r.url}</p>
                      {r.snippet && <p className="mt-0.5 text-muted-foreground">{r.snippet}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </div>
      )}

      {raw !== null && (
        <div className="space-y-2">
          {Array.isArray((raw as { results?: unknown }).results) &&
            (raw as { results: Array<{ title?: string; url: string; snippet?: string }> }).results.length > 0 && (
              <>
                <ResultViewToggle
                  view={view}
                  onChange={setView}
                  labels={{ list: labels.viewList, markdown: labels.viewMarkdown }}
                />
                {view === "markdown" && (
                  <MarkdownText
                    text={searchResultsToMarkdown(
                      query,
                      (raw as { results: Array<{ title?: string; url: string; snippet?: string }> }).results,
                    )}
                  />
                )}
              </>
            )}
          {latency !== null && (
            <p className="text-sm text-muted-foreground">{latency} ms</p>
          )}
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-muted/30 p-3 text-xs">
            {JSON.stringify(raw, null, 2)}
          </pre>
        </div>
      )}

      {call && <CallInspector call={call} />}
    </div>
  );

  if (embedded) return content;
  return (
    <Card>
      <CardHeader title={labels.title} description={labels.desc} />
      {content}
    </Card>
  );
}
