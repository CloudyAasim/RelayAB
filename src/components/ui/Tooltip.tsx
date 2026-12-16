/**
 * Tooltip — shadcn/ui style with Radix UI primitives.
 *
 * Look — the Breeze skeleton: hairline border, one soft `shadow-float`,
 * `rounded-lg` corners. A tooltip stays compact (`px-3 py-2`), so it uses
 * less padding than the larger floating panels.
 *
 *   <TooltipProvider>
 *     <Tooltip>
 *       <TooltipTrigger>Hover me</TooltipTrigger>
 *       <TooltipContent>Tooltip text</TooltipContent>
 *     </Tooltip>
 *   </TooltipProvider>
 */
"use client";

import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

const TooltipProvider = TooltipPrimitive.Provider;
const Tooltip = TooltipPrimitive.Root;
const TooltipTrigger = TooltipPrimitive.Trigger;

// Portalled to body: left in place, a tooltip is clipped by the nearest
// `overflow-hidden` / scroll container (a dialog, a card, a scrolling list) and
// the text past the edge is simply never seen. `pointer-events-auto` is needed
// because a modal's DismissableLayer sets `pointer-events: none` on body while
// it is open, and the portal is a child of body, not of the dialog.
const TooltipContent = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 4, ...props }, ref) => (
  <TooltipPrimitive.Portal>
    <TooltipPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      className={cn(
        "pointer-events-auto z-50 max-h-[var(--radix-tooltip-content-available-height)] overflow-x-hidden overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-float",
        "data-[state=delayed-open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=delayed-open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=delayed-open]:zoom-in-95",
        className,
      )}
      {...props}
    />
  </TooltipPrimitive.Portal>
));
TooltipContent.displayName = TooltipPrimitive.Content.displayName;

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider };
