"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { useT } from "@/components/i18n/I18nProvider";
import { tOr } from "@/lib/i18n/dict";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { Input, Textarea } from "@/components/ui/Input";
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
}

/**
 * Add or edit one search backend.
 *
 * The screen is the search adapter protocol made concrete: a backend is a
 * name, an address, a credential and — when the vendor is one this build has
 * no template for — a spec.
 *
 * **The address means one thing.** It is the *service root*, and the spec's
 * path says where the service keeps its search endpoint. That is the change
 * from before, when the same column held a whole endpoint for Tavily and
 * Brave and a service root for SearXNG, and nothing said so. The resolved
 * endpoint is shown under the field, so "where does this actually go" is
 * something the operator reads rather than infers.
 *
 * A row that predates the protocol has no spec, and the form leaves it that
 * way until somebody asks for a template — its address keeps the old meaning
 * until then, so editing a price cannot change where a request goes.
 */
export function SearchProviderForm({ provider, templates, onSaved }: Props) {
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
  const [specText, setSpecText] = useState(
    provider?.spec ? JSON.stringify(provider.spec, null, 2) : "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
   * **The same rules the server uses** (`effectiveSearchConfig`), because a
   * preview that shows an address nobody will request is worse than no
   * preview: the form used to treat every address as a service root, so a
   * Tavily row written before the protocol — whose address is the *whole
   * endpoint* — was previewed as `…/search/search`, a URL that is never
   * requested.
   *
   * Three cases, and they are the three the server has:
   *
   *  - a row with a spec: the address is the root and the spec's path is
   *    appended — unless the path is empty, which means the address *is* the
   *    endpoint;
   *  - a row without a spec, written before the protocol: Tavily and Brave
   *    stored the whole endpoint, SearXNG stored the service root;
   *  - a row with neither: the template's own default, if it has one.
   */
  function resolvedEndpoint(): string | null {
    const root = baseUrl.trim();
    if (!hasSpec) {
      if (kind === "searxng") return root ? `${root.replace(/\/+$/, "")}/search` : null;
      if (kind === "tavily") return root || "https://api.tavily.com/search";
      if (kind === "brave") return root || "https://api.search.brave.com/res/v1/web/search";
      // The OpenAI-compatible address is the endpoint itself: nothing is
      // appended to it, so there is no default to show without one.
      if (kind === "openai-compatible") return root || null;
      return null;
    }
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
    // therefore stay exactly as the template defines them.
    setName(tOr(t, `searchTemplates.${template.id}.name`, template.name));
    setKind(template.id);
    setSpecText(JSON.stringify(template.spec, null, 2));
    const spec = template.spec as { baseUrl?: string };
    // The template's address is a service root. Loading a template therefore
    // replaces an address that used to be a whole endpoint — otherwise the
    // root and the path would be added together and the request would go to
    // `…/search/search`.
    setBaseUrl(spec.baseUrl?.trim() ?? "");
  }

  async function save(): Promise<void> {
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
      const payload: Record<string, unknown> = {
        name: name.trim(),
        // The spec names the vendor; the dropdown only matters for a row that
        // uses a built-in template.
        kind: specVendor ?? kind,
        baseUrl: baseUrl.trim(),
        enabled,
        creditsPerCall: parsedCredits,
      };
      if (parsedPriority !== undefined) payload.priority = parsedPriority;
      // A blank client name resets it to the slug derived from the service
      // name, so an explicit custom id can be removed again.
      if (editing) payload.serviceId = serviceId.trim();
      else if (serviceId.trim()) payload.serviceId = serviceId.trim();
      if (hasSpec) {
        payload.spec = JSON.parse(specText);
      }
      // A blank key in edit mode means "keep the stored one".
      if (apiKey.trim() || !editing) payload.apiKey = apiKey.trim();

      const res = await fetch(
        editing
          ? `/api/admin/search-providers/${provider!.id}`
          : "/api/admin/search-providers",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = (await res.json().catch(() => null)) as
        | { ok: boolean; error?: { code?: string; message?: string } }
        | null;
      if (!data?.ok) {
        setError(apiErrorMessage(t, data?.error?.code, data?.error?.message ?? t("common.failed")));
        return;
      }
      setSaved(true);
      onSaved?.();
      router.refresh();
    } catch {
      setError(t("common.networkError"));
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
        value={serviceId}
        onChange={(e) => setServiceId(e.target.value)}
        placeholder="searxng"
      />

      <Input
        label={t("admin.searchProviders.baseUrl")}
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
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        placeholder={editing ? "••••••" : ""}
      />

      <div className="grid grid-cols-3 gap-4">
        <NumericInput
          allowBlank
          label={t("admin.searchProviders.priority")}
          value={parseNumberShorthand(priority)}
          onChange={(value) => setPriority(value === null ? "" : String(value))}
        />
        <NumericInput
          allowBlank
          integer
          label={t("admin.searchProviders.creditsPerCall")}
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

      <div>
        <label className="mb-1.5 flex flex-wrap items-center gap-3 text-sm font-medium">
          {t("admin.searchProviders.spec")}
          {templates &&
            templates.map((template) => (
              <button
                key={template.id}
                type="button"
                onClick={() => loadTemplate(template)}
                title={tOr(t, `searchTemplates.${template.id}.description`, template.description)}
                className="text-xs font-normal text-primary hover:underline"
              >
                {tOr(t, `searchTemplates.${template.id}.name`, template.name)}
              </button>
            ))}
        </label>
        <Textarea
          value={specText}
          onChange={(e) => setSpecText(e.target.value)}
          rows={14}
          spellCheck={false}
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