"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { useT } from "@/components/i18n/I18nProvider";
import { tOr } from "@/lib/i18n/dict";
import { specForLegacyRow } from "@/lib/search/templates";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
import { Input, Textarea } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { NumericInput } from "@/components/ui/NumericInput";
import { parseNumberShorthand } from "@/lib/format/number";
import { FormFooter, FormStatus } from "@/components/ui/FormStatus";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { Save } from "lucide-react";

/** The vendors that ship with a template, plus whatever a row names itself. */
export const BUILTIN_KINDS = ["searxng", "tavily", "brave", "openai-compatible"] as const;

export interface SearchTemplateOption {
  id: string;
  name: string;
  description: string;
  spec: unknown;
}

export interface SearchProviderRow {
  id: string;
  name: string;
  /** The name a client uses to ask for this service. */
  serviceId?: string;
  kind: string;
  baseUrl: string;
  enabled: boolean;
  priority: number;
  /** Whole credits this backend charges per call. */
  creditsPerCall: number;
  hasApiKey: boolean;
  /** The row's own spec, when it has one. */
  spec?: unknown;
}

interface Props {
  /** Present → edit mode (PATCH); absent → create mode (POST). */
  provider?: SearchProviderRow;
  /** Starting points shown as buttons. */
  templates?: SearchTemplateOption[];
  onSaved?: () => void;
  /** Open straight onto one template (the detail apply-latest-template action). */
  initialTemplateId?: string;
}

/**
 * The spec the form opens with.
 *
 * A stored spec wins. A row whose spec is missing opens with its built-in
 * template filled in, so opening an older row and saving repairs it instead of
 * refusing every save until the operator clicks a template.
 */
function initialSpecText(provider: SearchProviderRow | undefined): string {
  if (provider?.spec) return JSON.stringify(provider.spec, null, 2);
  if (!provider) return "";
  const spec = specForLegacyRow(provider.kind, provider.baseUrl);
  return spec ? JSON.stringify(spec, null, 2) : "";
}

/**
 * Add or edit one search backend.
 *
 * The screen is the search adapter protocol made concrete: a backend is a
 * name, an address, a credential and a spec. Picking a template fills the
 * spec; a vendor this build has no template for can write one directly.
 *
 * **The address means one thing.** It is the *service root*, and the spec's
 * path says where the service keeps its search endpoint. The resolved
 * endpoint is shown under the field, so "where does this actually go" is
 * something the operator reads rather than infers.
 */
export function SearchProviderForm({ provider, templates, onSaved, initialTemplateId }: Props) {
  const t = useT();
  const router = useRouter();
  const editing = Boolean(provider);

  const [name, setName] = useState(provider?.name ?? "");
  const [serviceId, setServiceId] = useState(provider?.serviceId ?? "");
  const [kind, setKind] = useState<string>(provider?.kind ?? "searxng");
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? "");
  const [apiKey, setApiKey] = useState("");
  const [priority, setPriority] = useState(String(provider?.priority ?? 1));
  const [creditsPerCall, setCreditsPerCall] = useState<number | null>(
    provider?.creditsPerCall ?? 1,
  );
  const [enabled, setEnabled] = useState(provider?.enabled ?? true);
  const [specText, setSpecText] = useState(() => initialSpecText(provider));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]> | null>(null);
  const [saved, setSaved] = useState(false);

  const hasSpec = specText.trim().length > 0;

  /**
   * The vendor the spec names.
   *
   * A row that carries its own spec is free to be any vendor, and the spec
   * says which one — so the `kind` follows the spec rather than the other way
   * round. A form that let the two disagree would record a row whose usage
   * statistics name a vendor the request never went to.
   */
  const specVendor: string | null = (() => {
    if (!hasSpec) return null;
    try {
      const parsed = JSON.parse(specText) as { vendor?: unknown };
      return typeof parsed.vendor === "string" && parsed.vendor.trim() ? parsed.vendor.trim() : null;
    } catch {
      return null;
    }
  })();

  /**
   * The endpoint this row would talk to, as far as the form can tell.
   *
   * The same rule the server uses (`effectiveSearchConfig`): the address is
   * the root and the spec's path is appended — unless the path is empty,
   * which means the address *is* the endpoint.
   */
  function resolvedEndpoint(): string | null {
    const root = baseUrl.trim();
    if (!hasSpec) return null;
    try {
      const spec = JSON.parse(specText) as { transport?: { path?: string }; baseUrl?: string };
      const base = root || spec.baseUrl?.trim() || "";
      if (!base) return null;
      const path = spec.transport?.path ?? "";
      if (!path) return base;
      return `${base.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
    } catch {
      return null;
    }
  }

  function loadTemplate(template: SearchTemplateOption): void {
    // The name is display-only data, so the prefill follows the locale in force
    // when the operator clicks; `kind` and the spec are what route requests and
    // therefore stay exactly as the template defines them. Editing keeps the
    // operator's own display name.
    if (!editing || !name.trim()) {
      setName(tOr(t, `searchTemplates.${template.id}.name`, template.name));
    }
    setKind(template.id);
    setSpecText(JSON.stringify(template.spec, null, 2));
    const spec = template.spec as { baseUrl?: string };
    const templateBase = spec.baseUrl?.trim() ?? "";
    // A template that carries its own address replaces the old one — including
    // a legacy row whose stored address was the whole endpoint, which would
    // otherwise become `…/search/search`. A template without one (SearXNG)
    // must keep the operator's address instead of clearing it.
    if (templateBase || !baseUrl.trim()) setBaseUrl(templateBase);
  }

  // Open straight onto a template when the caller asked for one, once per mount.
  const appliedInitial = useRef<string | null>(null);
  useEffect(() => {
    if (!initialTemplateId || appliedInitial.current === initialTemplateId) return;
    const template = templates?.find((candidate) => candidate.id === initialTemplateId);
    if (!template) return;
    appliedInitial.current = initialTemplateId;
    loadTemplate(template);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTemplateId, templates]);

  function fieldError(field: string): string | undefined {
    return fieldErrors?.[field]?.[0];
  }

  async function save(): Promise<void> {
    setFieldErrors(null);
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      if (creditsPerCall === null || !Number.isInteger(creditsPerCall) || creditsPerCall < 0) {
        setError(t("admin.searchProviders.creditsInvalid"));
        return;
      }
      const parsedCredits = creditsPerCall;
      /**
       * The priority, read as a number **or left alone**.
       *
       * It used to be `Number(priority) || 0`, which turned an empty box into
       * zero — the highest priority in the deployment — and did it silently,
       * on every save, including the ones where the operator had come to
       * change the name. A blank field now means "do not touch it".
       */
      const trimmedPriority = priority.trim();
      let parsedPriority: number | undefined;
      if (trimmedPriority !== "") {
        const n = parseNumberShorthand(trimmedPriority);
        if (n === null || !Number.isInteger(n) || n < 0) {
          setError(t("admin.searchProviders.priorityInvalid"));
          return;
        }
        parsedPriority = n;
      }
      if (!hasSpec) {
        setError(t("admin.searchProviders.specRequired"));
        return;
      }
      let parsedSpec: unknown;
      try {
        parsedSpec = JSON.parse(specText);
      } catch {
        setError(t("admin.searchProviders.specInvalidJson"));
        return;
      }
      const payload: Record<string, unknown> = {
        name: name.trim(),
        // The spec names the vendor, so the `kind` follows it.
        kind: specVendor ?? kind,
        baseUrl: baseUrl.trim(),
        enabled,
        creditsPerCall: parsedCredits,
        spec: parsedSpec,
      };
      if (parsedPriority !== undefined) payload.priority = parsedPriority;
      // A blank client name resets it to the slug derived from the service
      // name, so an explicit custom id can be removed again.
      if (editing) payload.serviceId = serviceId.trim();
      else if (serviceId.trim()) payload.serviceId = serviceId.trim();
      // A blank key in edit mode means "keep the stored one".
      if (apiKey.trim() || !editing) payload.apiKey = apiKey.trim();

      if (editing) await adminApi.searchProviders.update(provider!.id, payload);
      else await adminApi.searchProviders.create(payload);
      setSaved(true);
      onSaved?.();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(apiErrorMessage(t, err.code, err.message));
        setFieldErrors(err.fieldErrors ?? null);
      } else {
        setError(t("common.networkError"));
      }
    } finally {
      setBusy(false);
    }
  }

  const endpoint = resolvedEndpoint();

  return (
    <div className="space-y-4">
      {/* Identity and vendor in one row, exactly like the normal provider form. */}
      <div className="grid grid-cols-2 gap-4">
        <Input
          label={t("admin.searchProviders.name")}
          error={fieldError("name")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <div>
          <label className="mb-1.5 block text-sm font-medium">
            {t("admin.searchProviders.kind")}
          </label>
          <select
            value={specVendor ?? kind}
            onChange={(e) => setKind(e.target.value)}
            disabled={Boolean(specVendor)}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm disabled:opacity-70"
          >
            {BUILTIN_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`admin.searchProviders.kinds.${k}`)}
              </option>
            ))}
            {specVendor && !BUILTIN_KINDS.includes(specVendor as (typeof BUILTIN_KINDS)[number]) && (
              <option value={specVendor}>{specVendor}</option>
            )}
            {!specVendor && !BUILTIN_KINDS.includes(kind as (typeof BUILTIN_KINDS)[number]) && (
              <option value={kind}>{kind}</option>
            )}
          </select>
        </div>
      </div>

      <Input
        label={t("admin.searchProviders.serviceId")}
        labelHint={t("admin.searchProviders.serviceIdHint")}
        error={fieldError("serviceId")}
        value={serviceId}
        onChange={(e) => setServiceId(e.target.value)}
        placeholder="searxng"
      />

      <Input
        label={t("admin.searchProviders.baseUrl")}
        error={fieldError("baseUrl")}
        value={baseUrl}
        onChange={(e) => setBaseUrl(e.target.value)}
        placeholder={kind === "searxng" ? "http://relay-search.web:8080" : "https://api.example.com"}
        {...(endpoint ? { hint: `→ ${endpoint}` } : {})}
      />

      <Input
        type="password"
        label={
          editing
            ? `${t("admin.searchProviders.apiKey")} (${t("admin.providers.edit.leaveBlank")})`
            : t("admin.searchProviders.apiKey")
        }
        error={fieldError("apiKey")}
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        placeholder={editing ? "••••••" : ""}
      />

      <div className="grid grid-cols-3 gap-4">
        <NumericInput
          allowBlank
          label={t("admin.searchProviders.priority")}
          error={fieldError("priority")}
          value={parseNumberShorthand(priority)}
          onChange={(value) => setPriority(value === null ? "" : String(value))}
        />
        <NumericInput
          allowBlank
          integer
          label={t("admin.searchProviders.creditsPerCall")}
          error={fieldError("creditsPerCall")}
          value={creditsPerCall}
          onChange={setCreditsPerCall}
        />
        <label
          htmlFor="search-provider-enabled"
          className="flex items-center gap-2 pt-6 text-sm"
        >
          <Switch id="search-provider-enabled" checked={enabled} onCheckedChange={setEnabled} />
          {t("dashboard.status.enabled")}
        </label>
      </div>

      <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium text-foreground">
            {t("admin.searchProviders.spec")}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("admin.searchProviders.specHint")}
          </p>
        </div>

        {templates && templates.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="search-provider-spec-template"
              className="shrink-0 text-xs text-muted-foreground"
            >
              {t("admin.searchProviders.specTemplate")}
            </label>
            <Select
              id="search-provider-spec-template"
              value=""
              onChange={(e) => {
                const template = templates.find((row) => row.id === e.target.value);
                if (template) loadTemplate(template);
              }}
              className="h-8 w-auto max-w-full min-w-[12rem] py-1 text-xs"
            >
              <option value="">{t("admin.searchProviders.specTemplatePlaceholder")}</option>
              {templates.map((template) => (
                <option
                  key={template.id}
                  value={template.id}
                  title={tOr(t, `searchTemplates.${template.id}.description`, template.description)}
                >
                  {tOr(t, `searchTemplates.${template.id}.name`, template.name)}
                </option>
              ))}
            </Select>
          </div>
        )}

        <Textarea
          value={specText}
          onChange={(e) => setSpecText(e.target.value)}
          rows={12}
          spellCheck={false}
          error={fieldError("spec")}
          aria-label={t("admin.searchProviders.spec")}
          className="bg-background font-mono text-xs leading-relaxed"
        />
      </div>

      <FormStatus error={error} saved={saved} savedText={t("admin.searchProviders.saved")} />

      <FormFooter>
        <Button type="button" loading={busy} onClick={save}>
          <Save className="mr-1.5 h-4 w-4" />
          {t("common.save")}
        </Button>
      </FormFooter>
    </div>
  );
}