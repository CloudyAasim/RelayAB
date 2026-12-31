"use client";

import { useState } from "react";

import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal, ModalBody, ModalContent, ModalDescription, ModalHeader, ModalTitle } from "@/components/ui/Modal";

interface TestResult {
  backend: string;
  results: Array<{ title: string; url: string; snippet?: string }>;
  latencyMs: number;
  /** Whole 积分 this call cost. */
  credits: number;
  /** The account's remaining balance after the call. */
  remaining: number | null;
}

/**
 * One query, through one provider — **billed**.
 *
 * The test goes through the same settlement as a real search, at this row's
 * price: the operator pays the vendor either way, so a free test is a free
 * ride on a paid API, and the only place that shows up is the invoice.
 *
 * A modal rather than a fixed diagnostic query: "does this vendor answer *my*
 * kinds of searches" is the question, and a hardcoded one answers a different
 * one.
 */
export function SearchProviderTestModal({
  providerId,
  providerName,
  open,
  onClose,
}: {
  providerId: string;
  providerName: string;
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]> | null>(null);
  const [result, setResult] = useState<TestResult | null>(null);

  async function run(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors(null);
    setResult(null);
    try {
      const result = await adminApi.searchProviders.test(providerId, { query, limit: 5 });
      setResult(result);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(err.fieldErrors ?? null);
        setError(err.fieldErrors?.query?.length ? null : apiErrorMessage(t, err.code, err.message));
      } else {
        setError(t("common.networkError"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) (onClose)(); }}>
      <ModalContent wide>
        <ModalHeader>
          <ModalTitle>{t("admin.searchProviders.testTitle", { name: providerName })}</ModalTitle>
          <ModalDescription>{t("admin.searchProviders.testHint")}</ModalDescription>
        </ModalHeader>
        <ModalBody>
          <form onSubmit={run} className="space-y-4">
            <Input
              label={t("admin.searchProviders.testQuery")}
              error={fieldErrors?.query?.[0]}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("admin.search.test.placeholder")}
              required
            />
            <div className="flex items-center gap-3">
              <Button type="submit" loading={busy} disabled={!query.trim()}>
                {t("admin.searchProviders.test")}
              </Button>
              <span className="text-xs text-muted-foreground">
                {t("admin.searchProviders.testBilled")}
              </span>
            </div>
          </form>

          {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
          {result && (
            <div className="mt-4 space-y-2">
              <p className="text-sm text-muted-foreground">
                {t("admin.search.test.latency", { ms: result.latencyMs, backend: result.backend })}
              </p>
              <p className="text-sm text-muted-foreground">
                {t("admin.search.test.charged", {
                  credits: result.credits,
                  remaining: result.remaining ?? 0,
                })}
              </p>
              {result.results.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("admin.search.test.empty")}</p>
              ) : (
                <ol className="list-decimal space-y-2 pl-5">
                  {result.results.map((r) => (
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
            </div>
          )}
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
