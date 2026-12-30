# RelayAB Design Specification — Signal Ledger

Version: 2.0.0

## Visual Theme & Mood

- **Theme**: Paper-ledger surfaces with workbench density; editorial serif headings, hairline tables, one signal orange accent.
- **Mood**: Calm, literate, technical, trustworthy.
- **Inspiration**: Signal Workbench layouts (Plexus, PostHog) + Paper Ledger editorial typography (Paperline, Midday).
- **Dark Mode**: Primary-class; every colour role is defined in light and dark.

## Color Palette

All colours live as CSS custom properties in `src/app/globals.css` and are consumed through the Tailwind roles in `tailwind.config.ts`. Components must use theme tokens, never raw palette classes or hex values.

### Semantic Tokens (Required)

| Token | Light | Dark | Role |
|---|---|---|---|
| `background` | `#F4F1EA` | `#121311` | Warm paper / graphite canvas |
| `surface` | `#FBFAF7` | `#1A1C19` | Cards, tables, panels (`--card`) |
| `primary-text` | `#181714` | `#F3F0E8` | Ink: body and headings (`--foreground`) |
| `muted-text` | `#6E6A61` | `#A09C92` | Secondary text, metadata (`--muted-foreground`) |
| `accent` | `#B93B12` | `#FF7A45` | Single signal orange: primary action, active item, key number (`--primary`) |

### Extended Tokens (Optional)

- **border**: `#D8D3C6` light / `#30332D` dark
- **input**: `#C9C3B6` light / `#3A3D37` dark
- **error**: `#B33A32` light / `#F0756A` dark (`--destructive`)
- **success**: `#2E6B4A` light / `#6CCB92` dark
- **warning**: `#9A4E06` light / `#F0A94E` dark
- **info**: `#2C5F7C` light / `#7FB8D8` dark
- **selection tint**: `--accent` is a warm paper tint for hover/current rows, not a second accent.

Status colours are reserved for real state. Single accent carries every interactive emphasis.

## Typography

### Font Families (max 2)

- **Display / editorial headings**: Newsreader (self-hosted woff2) with Chinese fallback `"Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif`. Applied to h1/h2/h3 and large figures.
- **Interface / body**: Inter (self-hosted variable woff2) with the system CJK stack (PingFang SC, Microsoft YaHei, Noto Sans CJK SC).
- **Code / identifiers**: system monospace stack, used for code, endpoints, protocol names, keys, and small metadata — never for decorative headings.

### Typographic Scale

- **display**: 48–72px, weight 500, line-height 1.0 — landing hero and login statement.
- **headline**: 24–36px, weight 500, line-height 1.1–1.3 — page and section titles.
- **body**: 15–16px, weight 400, line-height 1.6 — reading content.
- **caption**: 12–14px, weight 400–500, line-height 1.4 — labels, table headers, metadata.

No type below 12px. Uppercase tracking is limited to table headers and short mono metadata; not a decorative eyebrow over every heading.

## Component Styling

### Border Radius

- **sm**: 2px (`rounded-sm`) — tags, chips.
- **md**: 4px (`rounded`, `rounded-md`) — buttons, inputs, small panels.
- **lg**: 6px (`rounded-lg`, `--radius`) — modals, sheets, larger surfaces.
- **pill**: 9999px (`rounded-full`) — avatars and circular icon buttons only.

### Buttons

- **Primary**: signal orange fill with `primary-foreground` text; one primary action per area.
- **Outline**: transparent background with `input` border.
- **Ghost**: hover uses warm `accent` tint.
- **Focus**: 2px `ring` ring with offset.
- **Press**: `cursor-pointer`, subtle `active:scale-[0.98]`; reduced-motion suppresses scale.
- **Touch**: at least 44px tall on mobile, compact from `sm` upward.

### Inputs

- Background `card`, 1px `input` border, `md` radius, mobile 44px / desktop 36px height.
- Focus: 2px `ring`. Errors set `aria-invalid="true"`, `aria-describedby` to the message id and `role="alert"`.
- Labels are always visible; placeholders never replace labels.
- Warning notices use the `warning` token, never raw amber/orange classes.

### Cards and Tables

- Cards: flat `card` surface, hairline border, no default shadow; used only for bounded objects (forms, usage boards, plan cards).
- Tables are the primary object: edge-to-edge, head strip on `muted/40`, hairline row rules, single warm hover tint, tabular numerals.
- Avoid cards inside cards inside cards.

## Layout & Spacing

### Spacing Scale (4px grid, 8px base)

| Token | Value | Use |
|---|---|---|
| `space-1` | 4px | Icon gaps, compact inline padding |
| `space-2` | 8px | Control gaps and inner padding |
| `space-3` | 16px | Component internal spacing |
| `space-4` | 24px | Section padding and gutters |
| `space-5` | 32px | Between major components |
| `space-6` | 48px | Between major page sections |
| `space-8` | 64px | Page-level separation |

No arbitrary bracket spacing values (`p-[3px]`, `gap-[2px]`).

### Grid

- App shell: full-width 56px top bar + 64px icon rail expanding to 224px; content fills remaining width, capped at 1440px.
- Reading pages: max 1200px, prose column ~72ch.
- Landing: 1200px editorial grid with generous whitespace; sections separated by hairlines and spacing, not cards.
- Mobile: single column before `sm`, 44px touch targets.

## Depth & Shadow System

- **elevation-0**: no shadow — page, tables, flat panels.
- **elevation-1**: `shadow-paper` — reserved for subtle paper lift where needed.
- **elevation-2**: `shadow-float` — modals, sheets, popovers, dropdowns, tooltips, toasts.
- **elevation-3**: overlay scrim `bg-foreground/40` behind floating panels.

No gradients, glows, glass blur, or decorative shadows.

## Design Guidelines & Anti-patterns

### UI Hard Constraints

- At most one `h1` per page; at most 6–8 sections per landing page.
- At most 2 font families; no type below 12px.
- One accent colour (`--primary`); status tokens only for real state.
- Maximum 3 levels of visual nesting; prefer whitespace and hairlines over containers.
- Touch targets at least 44×44px on mobile.
- Every interactive element has a visible label or `aria-label` and a visible keyboard focus ring.
- Copy is literal and task-focused.
- Docs follow Diátaxis modes: tutorial linear, how-to goal steps, reference dry and complete, explanation prose.

### Anti-patterns (Forbidden)

- `floating-badge` — badges detached from content or standing for nothing.
- `generic-card-layout` — identical bordered cards repeated as main page structure.
- `dashboard-grid-as-homepage` — welcome pages styled as metric widgets.
- `competing-ctas` — multiple equal-weight primary CTAs in one decision area.
- `color-only-differentiation` — status conveyed only by colour.
- `decorative-overload` — illustrations, gradients, glows, endless motion.
- `triple-nesting` — bordered card inside bordered card.
- `rainbow-accents` — extra purple/orange/pink accents beside the single accent.
- `gradient-text`, `transition-all`, arbitrary spacing, emoji-as-icon, decorative side stripes, coloured glows.

## Responsive Behavior

### Breakpoints (Mobile-first)

- **base**: `< 640px` — phones; single column, 44px targets, drawer nav.
- **sm**: `≥ 640px` — tablets; action rows and grids go horizontal.
- **md**: `≥ 768px` — secondary table columns appear.
- **lg**: `≥ 1024px` — persistent icon rail, docs sidebar, assistant three-pane.
- **xl**: `≥ 1280px` — icon rail expands by default, dense tables show remaining columns.
- **2xl**: `≥ 1536px` — optional low-priority columns.

### Rules

- Mobile-first CSS; no page-level horizontal scroll.
- Wide tables scroll inside their own wrapper.
- Modals/sheets cap height with `100dvh`; only the body scrolls.
- Motion is functional only; honour `prefers-reduced-motion: reduce`.

## Agent Prompt References

### Style Summary

Signal Ledger: warm paper canvas and ink typography with an editorial serif display face, square-ish controls, hairline tables, and one signal orange accent. The application shell is a top command bar plus icon rail; the landing page and login are editorial split layouts; data screens are ledger-like tables rather than card stacks.

### Key Constraints for AI Generation

- Use semantic theme tokens only; never raw palette classes or hex in components.
- One primary CTA per area; secondary actions are outline or ghost.
- One top heading per page; no decorative eyebrows, badge rows, or slogans.
- Use the spacing scale; no arbitrary `[px]` spacing or `transition-all`.
- Mobile touch targets ≥44px; verify light and dark themes.
- When a token or component rule changes, update this file and the design guard tests in the same change.

### Tone

Calm, literal, operational. Every visual choice orients the reader, shows real state, or exposes the next action.
