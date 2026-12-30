import { cn } from "@/lib/utils";
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { InfoHint } from "./InfoHint";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  /** An explanation shown on demand beside the label, instead of under the field. */
  labelHint?: ReactNode;
  hint?: string;
  error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, labelHint, hint, error, id, ...rest }, ref) => {
    const generatedId = useId();
    const inputId = id ?? rest.name ?? generatedId;
    const hintId = `${inputId}-hint`;
    const errorId = `${inputId}-error`;
    const describedBy =
      [error ? errorId : hint ? hintId : null, rest["aria-describedby"]]
        .filter(Boolean)
        .join(" ") || undefined;
    return (
      <div className="space-y-1.5">
        {label && (
          <div className="flex items-center gap-1.5">
            <label htmlFor={inputId} className="block text-sm font-medium text-foreground">
              {label}
            </label>
            {labelHint ? <InfoHint text={labelHint} label={label} /> : null}
          </div>
        )}
        <input
          id={inputId}
          ref={ref}
          className={cn(
            "flex h-11 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors sm:h-9",
            "placeholder:text-muted-foreground",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            "disabled:cursor-not-allowed disabled:opacity-50",
            error && "border-destructive focus-visible:ring-destructive",
            className,
          )}
          {...rest}
          aria-invalid={error ? true : rest["aria-invalid"]}
          aria-describedby={describedBy}
        />
        {hint && !error && (
          <p id={hintId} className="text-xs text-muted-foreground">
            {hint}
          </p>
        )}
        {error && (
          <p id={errorId} role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  },
);
Input.displayName = "Input";

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  /** An explanation shown on demand beside the label, instead of under the field. */
  labelHint?: ReactNode;
  hint?: string;
  error?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, label, labelHint, hint, error, id, ...rest }, ref) => {
    const generatedId = useId();
    const tid = id ?? rest.name ?? generatedId;
    const hintId = `${tid}-hint`;
    const errorId = `${tid}-error`;
    const describedBy =
      [error ? errorId : hint ? hintId : null, rest["aria-describedby"]]
        .filter(Boolean)
        .join(" ") || undefined;
    return (
      <div className="space-y-1.5">
        {label && (
          <div className="flex items-center gap-1.5">
            <label htmlFor={tid} className="block text-sm font-medium text-foreground">
              {label}
            </label>
            {labelHint ? <InfoHint text={labelHint} label={label} /> : null}
          </div>
        )}
        <textarea
          id={tid}
          ref={ref}
          className={cn(
            "flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono shadow-xs transition-colors",
            "placeholder:text-muted-foreground",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            "disabled:cursor-not-allowed disabled:opacity-50",
            error && "border-destructive focus-visible:ring-destructive",
            className,
          )}
          {...rest}
          aria-invalid={error ? true : rest["aria-invalid"]}
          aria-describedby={describedBy}
        />
        {hint && !error && (
          <p id={hintId} className="text-xs text-muted-foreground">
            {hint}
          </p>
        )}
        {error && (
          <p id={errorId} role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  },
);
Textarea.displayName = "Textarea";
