"use client";

/**
 * src/app/(admin)/admin/providers/CreateProviderButton.tsx
 *
 * Provider creation.
 *
 * What is left here after the refactor is the three things that are genuinely
 * about *creating*: the template picker, fetching models with the key being
 * typed in right now, and POSTing. The fields, the state and the request body
 * all come from `ProviderForm` / `useProviderForm` — the same ones the edit
 * modal uses, which is the point: the two used to be separate hand-written
 * forms and they drifted apart in ways only one of them noticed.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { tOr } from "@/lib/i18n/dict";
import { apiErrorMessage, wireErrorMessage } from "@/lib/i18n/api-errors";
import { PROVIDER_TEMPLATES, templateValues } from "@/lib/providers/templates";
import { keyCarrierOfRoutes, presetRoutes } from "@/lib/protocol/surface-routes";
import {
  DEFAULT_CONTEXT_LENGTH,
  DEFAULT_MAX_OUTPUT_TOKENS,
  mergeFetchedModels,
  newModelRow,
} from "./model-rows";
import { ProviderForm } from "./form/ProviderForm";
import { InfoHint } from "@/components/ui/InfoHint";
import { FormFooter, FormStatus } from "@/components/ui/FormStatus";
import { ModelPickerModal, type PickedEntry } from "./ModelPickerModal";
import { toPickedEntries } from "./model-entries";
import { useProviderForm } from "./form/use-provider-form";

interface Props {
  onCreated?: () => void;
}

export function CreateProviderButton({ onCreated }: Props) {
  const t = useT();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);

  const [templateId, setTemplateId] = useState("openai");
  const form = useProviderForm();
  const {
    values,
    patch,
    setModelRows,
    setProtocolMode,
    setUpstreamDialects,
    specVerdict,
    buildPayload,
    reset,
  } = form;

  // Fetch-models state
  const [fetchingModels, setFetchingModels] = useState(false);
  /** What the last fetch found, and whether the operator is choosing from it. */
  const [fetchedEntries, setFetchedEntries] = useState<PickedEntry[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [fetchResult, setFetchResult] = useState<{
    count: number;
    status: number;
    latencyMs: number;
    error?: string;
  } | null>(null);

  // Submit state
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Context/output defaults for rows added by hand follow the selected template.
  const activeTemplate = PROVIDER_TEMPLATES.find((x) => x.id === templateId);
  const activeTemplateModelDefaults = {
    contextLength: activeTemplate?.defaultContextLength ?? DEFAULT_CONTEXT_LENGTH,
    maxOutputTokens: activeTemplate?.defaultMaxOutput ?? DEFAULT_MAX_OUTPUT_TOKENS,
  };

  function applyTemplate(id: string) {
    const tpl = PROVIDER_TEMPLATES.find((x) => x.id === id);
    if (!tpl) return;
    setTemplateId(id);
    const picked = templateValues(tpl);
    patch({
      kind: picked.kind,
      ...(picked.baseUrl ? { baseUrl: picked.baseUrl } : {}),
    });
    /**
     * The template also says **how each surface reaches this vendor**, and
     * that is the part that used to be missing: the route table became the
     * answer, so a template that only filled in the base URL left the routing
     * to whatever the form defaulted to — right for OpenAI, wrong for everyone
     * else. A row created from the Anthropic template used to send a Chat
     * Completions body to `api.anthropic.com/chat/completions`.
     */
    setProtocolMode(picked.protocolMode);
    setUpstreamDialects(picked.upstreamDialects);
    setModelRows(
      Object.entries(tpl.defaultModelMapping).map(([clientId, upstreamId]) =>
        newModelRow({
          clientId,
          upstreamId,
          contextLength: tpl.defaultContextLength ?? DEFAULT_CONTEXT_LENGTH,
          maxOutputTokens: tpl.defaultMaxOutput ?? DEFAULT_MAX_OUTPUT_TOKENS,
        }),
      ),
    );
  }

  async function fetchModels() {
    if (!values.baseUrl || !values.apiKey) return;
    setFetchingModels(true);
    try {
      const res = await fetch("/api/admin/providers/probe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl: values.baseUrl,
          apiKey: values.apiKey,
          kind: values.kind,
          /**
           * How this vendor wants its key — read off the routes on screen, so
           * it follows the operator's choices rather than the template's: a
           * row pointed at Google's API has to ask for its model list with
           * `x-goog-api-key`, and a Bearer-only request is refused.
           */
          keyCarrier: keyCarrierOfRoutes(values.routes),
        }),
      });
      const text = await res.text();
      if (!text) {
        setFetchResult({
          count: 0,
          status: res.status,
          latencyMs: 0,
          error: t("common.networkError") + " (empty response)",
        });
        return;
      }
      let data: {
        ok?: boolean;
        /** Whole entries, not ids: an upstream that publishes a context window
         *  has answered the question, and the id alone would discard it. */
        models?: Array<string | { id: string; contextLength?: number; maxOutputTokens?: number }>;
        status?: number;
        latencyMs?: number;
        error?: string;
        /** Why the list came back empty — what was tried and what each one said. */
        notice?: string;
      };
      try {
        data = JSON.parse(text);
      } catch {
        setFetchResult({
          count: 0,
          status: res.status,
          latencyMs: 0,
          // The snippet stays: a vendor that answers HTML or a truncated body is
          // a fact about the upstream, and the first hundred characters are the
          // only evidence the operator gets.
          error: `${t("common.invalidResponse")} (${text.slice(0, 100)})`,
        });
        return;
      }
      if (data.ok) {
        setFetchResult({
          count: data.models?.length ?? 0,
          status: data.status ?? 0,
          latencyMs: data.latencyMs ?? 0,
          // Said rather than shown as a silent zero: a vendor that publishes only
          // ids leaves the window and the cap to be typed, and a reader who does
          // not know that will assume the fetch filled them.
          ...(data.models?.length === 0 && data.notice ? { error: data.notice } : {}),
        });
        // Asked, not answered for you — same as the edit modal. A template may
        // have pre-filled rows, and the vendor's list is longer than that, so
        // which of it to add is the operator's call.
        setFetchedEntries(toPickedEntries(data.models));
        setPickerOpen(true);
      } else {
        setFetchResult({
          count: 0,
          status: data.status ?? 0,
          latencyMs: data.latencyMs ?? 0,
          error: wireErrorMessage(t, data.error, t("common.failed")),
        });
      }
    } catch {
      setFetchResult({
        count: 0,
        status: 0,
        latencyMs: 0,
        error: t("common.networkError"),
      });
    } finally {
      setFetchingModels(false);
    }
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (values.protocolMode === "custom" && !specVerdict.ok) {
      setError(specVerdict.errors[0]);
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/admin/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          buildPayload({
            // An unnamed provider falls back to the template it was built from.
            nameFallback: templateId,
          }),
        ),
      });

      const text = await res.text();
      if (!text) {
        setError(t("common.emptyResponse"));
        return;
      }
      let data: { ok?: boolean; error?: { code?: string; message?: string } };
      try {
        data = JSON.parse(text);
      } catch {
        setError(t("common.invalidResponse"));
        return;
      }
      if (!data.ok) {
        setError(apiErrorMessage(t, data.error?.code, data.error?.message ?? t("common.failed")));
        return;
      }

      reset();
      setOpen(false);
      onCreated?.();
      router.refresh();
    } catch {
      setError(t("common.networkError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Button
        onClick={() => {
          reset();
          setTemplateId("openai");
          setError(null);
          setOpen(true);
        }}
      >
        {t("admin.providers.create")}
      </Button>
      {/* Same form as the edit dialog, so it gets the same width: the four
          "add service provider" dialogs are all `wide` now. */}
      <Modal open={open} onOpenChange={(o) => { if (!o) (() => setOpen(false))(); }}>
        <ModalContent wide>
          <ModalHeader>
            <ModalTitle>{t("admin.providers.create")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <form onSubmit={onSubmit} className="space-y-4">
              <ProviderForm
                form={form}
                newRowDefaults={activeTemplateModelDefaults}
                aboveFields={
                  <div>
                    {/*
                      The template's description follows the selection, so it is
                      feedback rather than a fixed sentence — it sits behind the
                      label's (i) and changes with the picker instead of taking a
                      line of the dialog for the same text every time.
                    */}
                    <label className="flex items-center gap-1 text-sm font-medium mb-1.5">
                      {t("admin.providers.create.template")}
                      <InfoHint
                        text={tOr(t, `providerTemplates.${templateId}.description`, activeTemplate?.description ?? "")}
                        label={t("admin.providers.create.template")}
                      />
                    </label>
                    <select
                      value={templateId}
                      onChange={(e) => applyTemplate(e.target.value)}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    >
                      {PROVIDER_TEMPLATES.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tOr(t, `providerTemplates.${tpl.id}.label`, tpl.label)}
                        </option>
                      ))}
                    </select>
                  </div>
                }
                modelsActions={
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={fetchModels}
                    loading={fetchingModels}
                    disabled={!values.baseUrl || !values.apiKey}
                  >
                    ↻ {t("admin.providers.create.autoFetch")}
                  </Button>
                }
                modelsHint={
                  <>
                    {fetchingModels && <span className="ml-2">{t("admin.providers.create.fetching")}</span>}
                    {fetchResult && (
                      <span className={fetchResult.error ? "ml-2 text-destructive" : "ml-2 text-success"}>
                        {fetchResult.error
                          ? `✗ ${fetchResult.error}`
                          : `✓ ${t("admin.providers.create.fetchResult", {
                              count: fetchResult.count,
                              status: fetchResult.status,
                              latency: fetchResult.latencyMs,
                            })}`}
                      </span>
                    )}
                  </>
                }
              />

              <FormStatus error={error} />

              <FormFooter>
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" loading={loading || isPending}>
                  {t("admin.providers.create.submit")}
                </Button>
              </FormFooter>
            </form>
          </ModalBody>
        </ModalContent>
      </Modal>

      <ModelPickerModal
        open={pickerOpen}
        entries={fetchedEntries}
        existing={form.values.modelRows.flatMap((r) => [r.clientId, r.upstreamId])}
        onClose={() => setPickerOpen(false)}
        onConfirm={(chosen) => {
          // The template's defaults still apply to whatever gets added, so a
          // model the vendor published no numbers for arrives with the shape the
          // operator chose when they picked the template.
          form.setModelRows((prev) => mergeFetchedModels(prev, chosen, activeTemplateModelDefaults));
          setPickerOpen(false);
        }}
      />
    </>
  );
}
