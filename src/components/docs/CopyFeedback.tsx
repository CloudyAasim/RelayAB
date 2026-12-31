import { cn } from "@/lib/utils";

export function CopyFeedback({
  message,
  className,
}: {
  message: string | null;
  className?: string;
}) {
  if (!message) return null;
  return (
    <span
      role="alert"
      className={cn("block max-w-full break-words text-xs leading-snug text-destructive", className)}
    >
      {message}
    </span>
  );
}
