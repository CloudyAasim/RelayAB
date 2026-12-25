"use client";

/**
 * src/app/(admin)/admin/providers/form/use-provider-form.ts
 *
 * The state behind both provider forms.
 */
import { useCallback, useState } from "react";
import {
  buildProviderPayload,
  headersToText,
  routesFromProvider,
  upstreamDialectsFromProvider,
  type ProviderFormValues,
  type ProviderPayloadOptions,
  type ProviderRecord,
} from "@/lib/admin/provider-payload";
import { rowsFromProvider, type ProviderModelRow } from "@/app/(admin)/admin/providers/model-rows";
import { validateTextSpecs } from "@/lib/protocol/text-specs";
import {
  normalizeProtocolMode,
  passthroughRoutes,
  presetRoutes,
  type Dialect,
  type ProtocolMode,
  type SurfaceRoutes,
} from "@/lib/protocol/surface-routes";

const EMPTY_MODEL_ROWS: ProviderModelRow[] = [];

/** The state a new provider starts from. */
export function emptyFormValues(): ProviderFormValues {
  return {
    name: "",
    kind: "openai",
    baseUrl: "",
    apiKey: "",
    priority: "1",
    enabled: true,
    headers: "",
    anthropicBaseUrl: "",
    modelRows: EMPTY_MODEL_ROWS,
    textSpecs: [],
    protocolMode: "passthrough",
    upstreamDialects: ["chat"],
    routes: passthroughRoutes(["chat"]),
    realtimeUrl: "",
  };
}

export function formValuesFromProvider(provider: ProviderRecord): ProviderFormValues {
  const upstreamDialects = upstreamDialectsFromProvider(provider);
  const protocolMode = normalizeProtocolMode(provider.protocolMode, {
    hasRoutes: (provider.surfaceRoutes ?? []).length > 0,
    upstreamDialects,
  });
  return {
    name: provider.name,
    kind: provider.kind,
    baseUrl: provider.baseUrl ?? "",
    apiKey: "",
    priority: String(provider.priority ?? "1"),
    enabled: provider.enabled,
    headers: headersToText(provider.headers),
    anthropicBaseUrl: provider.anthropicBaseUrl ?? "",
    modelRows: rowsFromProvider(provider.modelMapping, provider.modelConfigs),
    textSpecs: provider.textSpecs ?? [],
    protocolMode,
    upstreamDialects,
    routes: routesFromProvider(provider),
    realtimeUrl: provider.realtimeUrl ?? "",
  };
}

export function useProviderForm(
  initial: ProviderFormValues | (() => ProviderFormValues) = emptyFormValues,
) {
  const [values, setValues] = useState<ProviderFormValues>(() =>
    typeof initial === "function" ? initial() : initial,
  );

  const protocolMode = values.protocolMode;
  const setProtocolMode = useCallback((next: ProtocolMode) => {
    setValues((prev) => {
      if (next === prev.protocolMode) return prev;
      let routes: SurfaceRoutes;
      if (next === "passthrough") {
        routes = passthroughRoutes(prev.upstreamDialects);
      } else if (next === "preset") {
        routes = presetRoutes(prev.upstreamDialects.length > 0 ? prev.upstreamDialects : ["chat"]);
      } else {
        // Switching to custom starts from the routing that was in effect, so
        // the operator edits a real table instead of an empty one.
        routes =
          prev.protocolMode === "custom"
            ? prev.routes
            : prev.protocolMode === "passthrough"
              ? passthroughRoutes(prev.upstreamDialects)
              : presetRoutes(prev.upstreamDialects.length > 0 ? prev.upstreamDialects : ["chat"]);
      }
      return { ...prev, protocolMode: next, routes };
    });
  }, []);

  const setRoutes = useCallback(
    (routes: SurfaceRoutes) => setValues((prev) => ({ ...prev, routes })),
    [],
  );
  const setUpstreamDialects = useCallback((upstreamDialects: Dialect[]) => {
    setValues((prev) => ({
      ...prev,
      upstreamDialects,
      routes:
        prev.protocolMode === "preset"
          ? presetRoutes(upstreamDialects.length > 0 ? upstreamDialects : ["chat"])
          : prev.protocolMode === "passthrough"
            ? passthroughRoutes(upstreamDialects)
            : prev.routes,
    }));
  }, []);

  const patch = useCallback((next: Partial<ProviderFormValues>) => {
    setValues((prev) => ({ ...prev, ...next }));
  }, []);

  const setModelRows = useCallback(
    (next: ProviderModelRow[] | ((prev: ProviderModelRow[]) => ProviderModelRow[])) =>
      setValues((prev) => ({
        ...prev,
        modelRows: typeof next === "function" ? next(prev.modelRows) : next,
      })),
    [],
  );
  const setTextSpecs = useCallback(
    (next: string[] | ((prev: string[]) => string[])) =>
      setValues((prev) => ({
        ...prev,
        textSpecs: typeof next === "function" ? next(prev.textSpecs) : next,
      })),
    [],
  );

  const specVerdict = validateTextSpecs(values.textSpecs);

  const reset = useCallback((next: ProviderFormValues = emptyFormValues()) => {
    setValues(next);
  }, []);

  const load = useCallback((provider: ProviderRecord) => {
    setValues(formValuesFromProvider(provider));
  }, []);

  const buildPayload = useCallback(
    (options: ProviderPayloadOptions = {}) => buildProviderPayload(values, options),
    [values],
  );

  return {
    values,
    patch,
    setModelRows,
    setTextSpecs,
    protocolMode,
    setProtocolMode,
    setRoutes,
    setUpstreamDialects,
    specVerdict,
    reset,
    load,
    buildPayload,
  };
}

export type ProviderForm = ReturnType<typeof useProviderForm>;
