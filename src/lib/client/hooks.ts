"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiClientError, errorDetails, type ApiClientErrorShape } from "./api";

export function useMutation<TInput, TResult>(
  fn: (input: TInput) => Promise<TResult>,
  opts: { onSuccess?: (result: TResult) => void; onError?: (error: ApiClientErrorShape) => void } = {},
) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiClientErrorShape | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]> | undefined>();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(
    async (input: TInput): Promise<TResult | null> => {
      setPending(true);
      setError(null);
      setFieldErrors(undefined);
      try {
        const result = await fn(input);
        if (mounted.current) opts.onSuccess?.(result);
        return result;
      } catch (err) {
        const details = errorDetails(err);
        if (mounted.current) {
          setError(details);
          setFieldErrors(err instanceof ApiClientError ? err.fieldErrors : undefined);
          opts.onError?.(details);
        }
        return null;
      } finally {
        if (mounted.current) setPending(false);
      }
    },
    [fn, opts],
  );

  return {
    run,
    pending,
    error,
    fieldErrors,
    reset: () => {
      setError(null);
      setFieldErrors(undefined);
    },
  };
}

export function useAsyncResource<T>(
  load: (signal: AbortSignal) => Promise<T>,
  deps: unknown[],
  initial?: T,
) {
  const [data, setData] = useState<T | undefined>(initial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientErrorShape | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    load(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setData(value);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(errorDetails(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, loading, error, setData };
}
