"use client";

/**
 * A numeric input that also accepts shorthand such as `1M` and `128k`.
 *
 * The state stays a number — storage, validation and submission are unchanged.
 * Only the text box keeps a draft so a shorthand can be typed one character at
 * a time ("1" → "1M") without React overwriting the half-typed suffix with the
 * parsed number. Invalid text leaves the previous valid value in place and
 * reverts on blur.
 */
import { forwardRef, useEffect, useRef, useState } from "react";
import type { ChangeEvent, ComponentProps, FocusEvent } from "react";
import { parseNumberShorthand } from "@/lib/format/number";
import { Input } from "./Input";

type InputProps = ComponentProps<typeof Input>;

export interface NumericInputProps
  extends Omit<InputProps, "value" | "onChange" | "type"> {
  value: number | null | undefined;
  onChange: (value: number | null) => void;
  /** Blank is a real state (e.g. cache price unset). Defaults to false. */
  allowBlank?: boolean;
  /** Refuse fractional results, for token counts. */
  integer?: boolean;
}

export interface NumericDraftOptions {
  allowBlank?: boolean;
  integer?: boolean;
}

function display(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value);
}

/**
 * Hook form of the same behaviour, for callers whose input has its own inline
 * layout instead of the standard labelled `Input`.
 */
export function useNumericDraft(
  value: number | null | undefined,
  onChange: (value: number | null) => void,
  { allowBlank = false, integer = false }: NumericDraftOptions = {},
): {
  text: string;
  setText: (raw: string) => void;
  blur: () => void;
} {
  const [text, setTextState] = useState(() => display(value));
  const emitted = useRef<number | null | undefined>(value);

  useEffect(() => {
    if (emitted.current === value) return;
    emitted.current = value;
    setTextState(display(value));
  }, [value]);

  function emit(parsed: number | null): void {
    if (emitted.current === parsed) return;
    emitted.current = parsed;
    onChange(parsed);
  }

  function setText(raw: string): void {
    setTextState(raw);
    const trimmed = raw.trim();
    if (trimmed === "") {
      if (allowBlank) emit(null);
      return;
    }
    const parsed = parseNumberShorthand(trimmed);
    if (parsed === null) return;
    if (integer && !Number.isInteger(parsed)) return;
    emit(parsed);
  }

  function blur(): void {
    const trimmed = text.trim();
    if (trimmed === "") {
      if (!allowBlank) setTextState(display(value));
      return;
    }
    const parsed = parseNumberShorthand(trimmed);
    if (parsed === null || (integer && !Number.isInteger(parsed))) {
      setTextState(display(value));
    }
  }

  return { text, setText, blur };
}

export const NumericInput = forwardRef<HTMLInputElement, NumericInputProps>(
  function NumericInput(
    { value, onChange, allowBlank = false, integer = false, onBlur, ...rest },
    ref,
  ) {
    const draft = useNumericDraft(value, onChange, { allowBlank, integer });
    return (
      <Input
        ref={ref}
        {...rest}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={draft.text}
        onChange={(e: ChangeEvent<HTMLInputElement>) => draft.setText(e.target.value)}
        onBlur={(e: FocusEvent<HTMLInputElement>) => {
          draft.blur();
          onBlur?.(e);
        }}
      />
    );
  },
);
