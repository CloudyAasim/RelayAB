/**
 * Modal — Dialog with shadcn/ui API on top of Radix Dialog.
 *
 * Provides:
 *   - Focus trap (Radix manages it)
 *   - Escape-to-close (Radix manages it)
 *   - Body scroll lock (Radix manages it)
 *   - aria-modal, aria-labelledby set correctly
 *   - Portal rendering (escapes stacking contexts)
 *
 * Look — the Breeze skeleton: a hairline border, one soft `shadow-float`,
 * a `rounded-lg` panel inset by `py-5` with the header, body and footer
 * carrying `px-5` themselves, a `font-semibold` title over a `text-sm
 * text-muted-foreground` description, and a footer strip with a hairline
 * above it. The header and footer are pinned; only the body scrolls.
 *
 *   <Modal open={open} onOpenChange={setOpen} title="..." description="..." wide>
 *     content
 *     <ModalFooter>
 *       <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
 *       <Button>Save</Button>
 *     </ModalFooter>
 *   </Modal>
 */
"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const Modal = DialogPrimitive.Root;
const ModalTrigger = DialogPrimitive.Trigger;
const ModalClose = DialogPrimitive.Close;
const ModalPortal = DialogPrimitive.Portal;

const ModalOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-foreground/40 backdrop-blur-sm",
      "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
  />
));
ModalOverlay.displayName = DialogPrimitive.Overlay.displayName;

interface ModalContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  /** Wider modal — for forms with many fields (e.g. provider editor). */
  wide?: boolean;
  /** Extra wide modal — for complex forms with tables. */
  extraWide?: boolean;
}

const ModalContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  ModalContentProps
>(({ className, children, wide, extraWide, ...props }, ref) => (
  <ModalPortal>
    <ModalOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        // Breeze's skeleton: a hairline border, one soft shadow, roomy padding.
        // No second accent, no heavy shadow — the panel is paper on paper.
        //
        // The panel itself never scrolls: it is a column whose header and footer
        // stay put and whose middle is the only scrolling part. It used to be a
        // single scroll container, so a long form took its own title and close
        // button off-screen and the reader lost both the context and the exit.
        "fixed left-[50%] top-[50%] z-50 flex max-h-[90vh] w-full translate-x-[-50%] translate-y-[-50%] flex-col gap-4 overflow-hidden rounded-lg border border-border bg-popover py-5 text-popover-foreground shadow-float",
        // `vh` is the visual viewport on desktop but the layout viewport on
        // mobile, where collapsing browser chrome can push the footer off-screen.
        "supports-[height:100dvh]:max-h-[90dvh]",
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
        extraWide && "max-w-5xl",
        wide && "max-w-2xl",
        !wide && !extraWide && "max-w-lg",
        className,
      )}
      {...props}
    >
      {children}
      <DialogPrimitive.Close className="absolute right-4 top-4 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none">
        <X className="h-4 w-4" />
        <span className="sr-only">Close</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </ModalPortal>
));
ModalContent.displayName = DialogPrimitive.Content.displayName;

/**
 * The title block. Pinned, and inset by the panel's own horizontal padding.
 *
 * `pr-10` keeps a long title from running under the close button, which is
 * absolutely positioned over the panel's top-right corner.
 */
function ModalHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex shrink-0 flex-col gap-1.5 px-5 pr-10 text-left", className)}
      {...props}
    />
  );
}
ModalHeader.displayName = "ModalHeader";

const ModalTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-base font-semibold leading-none tracking-tight text-foreground",
      className,
    )}
    {...props}
  />
));
ModalTitle.displayName = DialogPrimitive.Title.displayName;

const ModalDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
ModalDescription.displayName = DialogPrimitive.Description.displayName;

/**
 * The only scrolling region of the panel.
 *
 * `min-h-0` is what makes `flex-1` able to shrink below its content's height —
 * without it a flex child refuses to shrink and the footer is pushed out of the
 * panel instead of the body scrolling. `overscroll-contain` stops the wheel
 * from chaining to the page once the body hits its end.
 */
function ModalBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-5", className)}
      {...props}
    />
  );
}
ModalBody.displayName = "ModalBody";

function ModalFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        // The footer is a strip of its own: a hairline above it and the
        // sand-tinted muted surface below. It is pinned — the panel pads its
        // top and bottom by p-5 and the body does the scrolling — so `-mb-5`
        // is what makes the strip reach the panel's bottom edge instead of
        // floating 20px above it.
        "flex shrink-0 flex-col-reverse gap-2 border-t border-border bg-muted/30 px-5 py-3 sm:flex-row sm:justify-end sm:gap-2",
        "-mb-5 rounded-b-lg",
        className,
      )}
      {...props}
    />
  );
}
ModalFooter.displayName = "ModalFooter";

export {
  Modal,
  ModalTrigger,
  ModalClose,
  ModalContent,
  ModalHeader,
  ModalTitle,
  ModalDescription,
  ModalBody,
  ModalFooter,
};

/* ---------------------------------------------------------------- *
 * Legacy API shim — keep existing callers (open/onClose/title/children)
 * compiling while we migrate them to the new controlled API.
 *
 *   <Modal open={open} onClose={...} title="..." description="..." wide>
 *     children
 *   </Modal>
 *
 * Delete this once all call sites are migrated.
 * ---------------------------------------------------------------- */
interface LegacyModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
  extraWide?: boolean;
}

/**
 * @deprecated Use the controlled <Modal open onOpenChange title description /> API instead.
 * This shim keeps the old call signature compiling during the migration.
 */
function LegacyModal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  wide,
  extraWide,
}: LegacyModalProps) {
  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()}>
      <ModalContent wide={wide} extraWide={extraWide}>
        <ModalHeader>
          <ModalTitle>{title}</ModalTitle>
          {description && <ModalDescription>{description}</ModalDescription>}
        </ModalHeader>
        <ModalBody>{children}</ModalBody>
        {footer && <ModalFooter>{footer}</ModalFooter>}
      </ModalContent>
    </Modal>
  );
}

export { LegacyModal };
