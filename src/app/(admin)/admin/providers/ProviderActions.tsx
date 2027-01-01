"use client";

import { forwardRef, useImperativeHandle, useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
import { RefreshCw, Pencil, Trash2, Zap } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/Tooltip";
import { mergeFetchedModels } from "./model-rows";
import { ModelPickerModal, type PickedEntry } from "./ModelPickerModal";
import { toPickedEntries } from "./model-entries";
import { ProviderForm } from "./form/ProviderForm";
import { FormFooter, FormStatus } from "@/components/ui/FormStatus";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { useAdminMutation } from "@/components/admin/useAdminMutation";
import { formValuesFromProvider, useProviderForm } from "./form/use-provider-form";

interface Props {
  providerId: string;
  providerName: string;
}

interface Provider {
  id: string;
  name: string;
  kind: string;
  baseUrl: string | null;
  modelMapping: Record<string, string>;
  modelConfigs: Record<string, unknown>;
  enabled: boolean;
  priority: number;
  /** Read back into the headers box; editable here now that both forms carry it. */
  headers?: Record<string, string> | null;
  anthropicBaseUrl?: string | null;
  textSpecs?: string[];
  protocolMode?: string | null;
  upstreamDialects?: string[];
  surfaceRoutes?: string[];
}

type TestResult =
  | { phase: "idle" }
  | { phase: "testing" }
  | { phase: "ok"; status: number; latencyMs: number }
  | { phase: "fail"; status: number; latencyMs: number; error: string };

export interface ProviderActionsHandle {
  /** Opens the existing edit flow (where additive model sync lives). */
  openEdit: () => void;
  /** Runs the real connection test. */
  runTest: () => void;
  /** Opens the edit flow and enters the existing additive sync directly. */
  openSync: () => void;
}

export const ProviderActions = forwardRef<ProviderActionsHandle, Props>(function ProviderActions(
  { providerId, providerName }: Props,
  ref,
) {
  const t = useT();
  const router = useRouter();
  const { busy: running, error, setError, run } = useAdminMutation();
  useImperativeHandle(ref, () => ({
    openEdit: () => {
      setRowError(null);
      void openEdit();
    },
    runTest: () => void runTest(),
    openSync: () => {
      setRowError(null);
      setAutoSync(true);
      void openEdit();
    },
  }));
  const [rowError, setRowError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [test, setTest] = useState<TestResult>({ phase: "idle" });
  const [busy, setBusy] = useState<"" | "test" | "fetch" | "delete" | "save">("");
  const [editOpen, setEditOpen] = useState(false);
  const [autoSync, setAutoSync] = useState(false);
  const [provider, setProvider] = useState<Provider | null>(null);

  function describeFailure(err: unknown): string {
    if (!(err instanceof ApiClientError)) return t("common.networkError");
    const base = apiErrorMessage(t, err.code, err.message);
    const fields = Object.entries(err.fieldErrors ?? {}).flatMap(([field, messages]) =>
      messages.map((message) => `${field}: ${message}`),
    );
    return fields.length > 0 ? `${base} (${fields.join("; ")})` : base;
  }

  async function runTest() {
    setBusy("test");
    setTest({ phase: "testing" });
    try {
      const result = await adminApi.providers.test(providerId);
      if (result.reachable) {
        setTest({ phase: "ok", status: result.httpStatus, latencyMs: result.latencyMs });
      } else {
        setTest({
          phase: "fail",
          status: result.httpStatus,
          latencyMs: result.latencyMs,
          error: result.detail ?? t("common.failed"),
        });
      }
    } catch (err) {
      setTest({ phase: "fail", status: 0, latencyMs: 0, error: describeFailure(err) });
    } finally {
      setBusy("");
    }
  }

  async function openEdit() {
    setBusy("fetch");
    try {
      const data = await adminApi.providers.get(providerId);
      setProvider(data.provider as Provider);
      setEditOpen(true);
    } catch (err) {
      setRowError(describeFailure(err));
    } finally {
      setBusy("");
    }
  }

  async function confirmRemove() {
    const ok = await run(() => adminApi.providers.remove(providerId));
    if (ok) setDeleteOpen(false);
  }

  return (
    <>
      {/* Left-aligned with the header: the action column is an ordinary text
          column (see `components/ui/Table.tsx`). */}
      <TooltipProvider delayDuration={300}>
        <div className="flex flex-row items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className="h-10 w-10 sm:h-10 sm:w-10"
                onClick={runTest}
                loading={busy === "test"}
                aria-label={t("admin.providers.test")}
              >
                <Zap className="h-4 w-4" aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("admin.providers.test")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className="h-10 w-10 sm:h-10 sm:w-10"
                onClick={() => { setRowError(null); void openEdit(); }}
                loading={busy === "fetch"}
                aria-label={t("common.edit")}
              >
                <Pencil className="h-4 w-4" aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("common.edit")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className="h-10 w-10 sm:h-10 sm:w-10"
                onClick={() => { setError(null); setDeleteOpen(true); }}
                loading={busy === "delete"}
                aria-label={t("common.delete")}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("common.delete")}</TooltipContent>
          </Tooltip>
        </div>
      </TooltipProvider>
      <FormStatus error={rowError} />
      {test.phase === "ok" && (
        <span className="ml-2 text-xs font-mono text-success whitespace-nowrap">
          ✓ {test.latencyMs}ms
        </span>
      )}
      {test.phase === "fail" && (
        <span className="ml-2 text-xs font-mono text-destructive whitespace-nowrap">
          ✗ {test.error}
        </span>
      )}
      {test.phase === "testing" && (
        <span className="ml-2 text-xs font-mono text-muted-foreground">…</span>
      )}

      {provider && (
        <EditProviderModal
          open={editOpen}
          onClose={() => {
            setEditOpen(false);
            setAutoSync(false);
          }}
          autoSync={autoSync}
          provider={provider}
          onSaved={() => {
            setEditOpen(false);
            router.refresh();
          }}
        />
      )}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(o) => { if (!running) setDeleteOpen(o); }}
        title={t("admin.confirmDelete.title")}
        description={t("admin.providers.confirmDelete", { name: providerName })}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        destructive
        busy={running}
        error={error}
        onConfirm={confirmRemove}
      />
    </>
  );
});

interface EditModalProps {
  open: boolean;
  onClose: () => void;
  provider: Provider;
  onSaved: () => void;
}

/**
 * Editing a provider.
 *
 * All the state, the field layout and the request body come from
 * `useProviderForm` / `ProviderForm`, the same ones the create modal uses. What
 * is left here is the three things that are genuinely about *editing*: which
 * URL to PATCH, that the key is optional here, and that an empty protocol list
 * has to be sent (not omitted) so a saved list can be cleared.
 */
function EditProviderModal({ open, onClose, provider, onSaved, autoSync = false }: EditModalProps & { autoSync?: boolean }) {
  const syncStarted = useRef(false);
  const t = useT();
  const [loading, setLoading] = useState(false);

  function describeFailure(err: unknown): string {
    if (!(err instanceof ApiClientError)) return t("common.networkError");
    const base = apiErrorMessage(t, err.code, err.message);
    const fields = Object.entries(err.fieldErrors ?? {}).flatMap(([field, messages]) =>
      messages.map((message) => `${field}: ${message}`),
    );
    return fields.length > 0 ? `${base} (${fields.join("; ")})` : base;
  }
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  /** What the last fetch found, and whether the operator is choosing from it. */
  const [fetchedEntries, setFetchedEntries] = useState<PickedEntry[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const form = useProviderForm(() => formValuesFromProvider(provider));
  const { load, specVerdict, buildPayload, values } = form;

  /**
   * Re-read the row when the modal opens, or when the row itself changes.
   *
   * Keyed on `provider.id`, not on `provider`. The object comes back from JSON,
   * so any re-render that re-fetches it produces a new identity — and this
   * effect calling `load` re-derives the mode from the row, which for a provider
   * with a rule is "advanced". That made the mode impossible to leave: click
   * simple, and the next unrelated render put it back.
   */
  useEffect(() => {
    if (open) load(provider);
    // `load` is stable; `provider` is deliberately absent, hence `id`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, provider.id, load]);

  // "Sync models" enters the existing sync flow directly: fetch upstream, merge
  // additively into the form, and let the operator confirm by saving.
  useEffect(() => {
    if (!open || !autoSync) {
      syncStarted.current = false;
      return;
    }
    if (syncStarted.current) return;
    syncStarted.current = true;
    void syncModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, autoSync, provider.id]);

  /**
   * Pull the upstream model list and merge it into the mapping being edited.
   *
   * Uses the *stored* provider credentials, so it picks up whatever was saved
   * last. The merge is additive: existing aliases are never overwritten.
   */
  async function syncModels() {
    setSyncing(true);
    setError("");
    try {
      const result = await adminApi.providers.syncModels(provider.id);
      if (!result.reachable) {
        setError(
          t("admin.providers.fetchFailed", {
            error: result.detail ?? t("common.unknown"),
          }),
        );
        return;
      }
      const entries = toPickedEntries(result.models);
      setFetchedEntries(entries);
      // An empty sync answers inline; it must not pop an empty picker.
      if (entries.length > 0) setPickerOpen(true);
      else setError(t("admin.providers.fetchEmpty"));
    } catch (err) {
      setError(t("admin.providers.fetchFailed", { error: describeFailure(err) }));
    } finally {
      setSyncing(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // The fields are sent whichever mode is open: a protocol governs the
    // parameters on the way, it does not decide which endpoint is called.
    if (values.protocolMode === "custom" && !specVerdict.ok) {
      setError(specVerdict.errors[0]);
      return;
    }
    setLoading(true);
    setError("");

    try {
      await adminApi.providers.update(
        provider.id,
        buildPayload({
          // Blank means "keep the stored key".
          apiKey: values.apiKey || undefined,
        }),
      );
      onSaved();
    } catch (err) {
      setError(t("admin.providers.saveFailed", { error: describeFailure(err) }));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Modal open={open} onOpenChange={(o) => { if (!o) (onClose)(); }}>
        <ModalContent wide>
          <ModalHeader>
            <ModalTitle>{t("admin.providers.edit")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <form onSubmit={handleSubmit} className="space-y-4">
              <ProviderForm
                form={form}
                baseUrlRequired={false}
                apiKeyRequired={false}
                modelsActions={
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={syncModels}
                    loading={syncing}
                  >
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    {t("admin.providers.fetchModels")}
                  </Button>
                }
              />

              <FormStatus error={error} />

              <FormFooter>
                <Button type="button" variant="ghost" onClick={onClose}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" loading={loading}>
                  {t("common.save")}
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
        form.setModelRows((prev) => mergeFetchedModels(prev, chosen));
        setPickerOpen(false);
      }}
    />
    </>
  );
}

