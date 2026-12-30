/**
 * SectionPageLayout — compound component for individual page layouts.
 *
 * Responsive: title and actions stack on narrow, inline on wider.
 */
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type SlotProps = { children?: ReactNode };

function Title(_props: SlotProps): ReactNode { return null; }
Title.displayName = "SectionPageLayout.Title";

/**
 * One sentence under the title: what this page is for, and — where it matters
 * — what the thing on this page will do.
 *
 * A page whose title is its only label makes the reader guess. This sentence
 * is the one place on the page that can answer "what am I looking at, and
 * what happens if I touch it" before they touch anything.
 */
function Description(_props: SlotProps): ReactNode { return null; }
Description.displayName = "SectionPageLayout.Description";

function Actions(_props: SlotProps): ReactNode { return null; }
Actions.displayName = "SectionPageLayout.Actions";

function Content(_props: SlotProps): ReactNode { return null; }
Content.displayName = "SectionPageLayout.Content";

function Breadcrumb(_props: SlotProps): ReactNode { return null; }
Breadcrumb.displayName = "SectionPageLayout.Breadcrumb";

export interface SectionPageLayoutProps {
  children: ReactNode;
  scrollContent?: boolean;
  /** Keep the title and its actions on one row on phones as well. */
  headerInline?: boolean;
  /** Applied to the centred column — for the rare page that needs a wider one. */
  className?: string;
}

export function SectionPageLayout({
  children,
  scrollContent = true,
  headerInline = false,
  className,
}: SectionPageLayoutProps) {
  let title: ReactNode = null;
  let description: ReactNode = null;
  let actions: ReactNode = null;
  let content: ReactNode = null;
  let breadcrumb: ReactNode = null;
  const dropped: ReactNode[] = [];

  Children.forEach(children, (node) => {
    if (!isValidElement(node)) return;
    const child = node as ReactElement<SlotProps>;
    if (child.type === Title) title = child.props.children;
    else if (child.type === Description) description = child.props.children;
    else if (child.type === Actions) actions = child.props.children;
    else if (child.type === Content) content = child.props.children;
    else if (child.type === Breadcrumb) breadcrumb = child.props.children;
    else dropped.push(node);
  });

  // A child that is not one of the four slots renders nowhere. That is a
  // silent, total failure: the page shows its title and nothing else, with no
  // error anywhere. It has happened once already, so say something.
  if (dropped.length > 0 && process.env.NODE_ENV !== "production") {
    console.warn(
      `[SectionPageLayout] ${dropped.length} child element(s) are not inside a ` +
        `Title / Actions / Content / Breadcrumb slot and will NOT be rendered. ` +
        `Wrap page content in <SectionPageLayout.Content>.`,
      dropped,
    );
  }

  // A page with no title, breadcrumb or actions renders none of that row. The
  // assistant page does exactly that on purpose - its own top bar carries the
  // name, and a second one above it would be the same screen saying its name
  // twice - but the wrapper and its bottom padding were still being emitted,
  // which measured 16px of dead height on a screen whose whole point is how
  // much of it the conversation gets. (Only the padding: the empty heading has
  // no line box, so it cost nothing on its own.)
  const hasHeader = title != null || breadcrumb != null || actions != null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/*
        One centred column for the whole page.

        Breeze keeps its content on a single reading column that never runs
        edge to edge: the page is centred and capped, so a wide table gets
        room while a paragraph does not get a 1280px line. The gutter itself
        belongs to the shell (`main` already pads), so this only caps and
        centres.
      */}
      <div
        className={cn(
          "mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 flex-col space-y-5 sm:space-y-7",
          className,
        )}
      >
        {hasHeader && (
          // No padding of its own: the column's `space-y-6` already sets the
          // gap to the content below, and a second 16px on top of it made
          // every page open with a hole in it. The marker keeps the block
          // assertable — an empty div is easy to bring back by accident.
          <div data-page-header>
            {breadcrumb != null && <div className="mb-2">{breadcrumb}</div>}
            <div
              className={cn(
                headerInline
                  ? "flex flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2"
                  : "flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:gap-x-4",
              )}
            >
              <div className="min-w-0">
                <h2 className="font-serif text-3xl font-medium leading-[1.1] tracking-tight text-foreground sm:text-4xl">
                  {title}
                </h2>
                {description != null && (
                  <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                    {description}
                  </p>
                )}
              </div>
              {actions != null && (
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {actions}
                </div>
              )}
            </div>
          </div>
        )}
        <div className={scrollContent ? "min-h-0 flex-1" : "min-h-0 flex-1 overflow-hidden"}>
          {content}
        </div>
      </div>
    </div>
  );
}

SectionPageLayout.Title = Title;
SectionPageLayout.Description = Description;
SectionPageLayout.Actions = Actions;
SectionPageLayout.Content = Content;
SectionPageLayout.Breadcrumb = Breadcrumb;
