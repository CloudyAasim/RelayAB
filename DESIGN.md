# RelayAB Design Specification — Night Relay

Version: 3.0.0

## Visual Theme & Mood

- **Theme**: Dark-first operations console: near-black graphite surfaces, sharp 2–4px geometry, monospaced data, one acid-lime signal accent; light theme is a cool mist "daylight instrument".
- **Mood**: Focused, precise, calm, technical.
- **Inspiration**: developer control rooms and telemetry consoles, inspired by Signal Workbench data density and terminal/command-deck clarity.
- **Dark Mode**: Primary; light mode is a complete first-class alternative.

## Color Palette

All colours live as CSS custom properties in `src/app/globals.css` and are consumed through Tailwind semantic roles in `tailwind.config.ts`. Components must use theme tokens, never raw palette classes or hex values.

### Semantic Tokens (Required)

| Token | Light | Dark | Role |
|---|---|---|---|
| `background` | `#EEF0EA` | `#07090B` | Cool mist / near-black canvas |
| `surface` | `#F8F9F5` | `#0E1215` | Panel, table, input surface (`--card`) |
| `primary-text` | `#111417` | `#E8ECE7` | Main text (`--foreground`) |
| `muted-text` | `#5E6862` | `#99A29B` | Secondary text and metadata (`--muted-foreground`) |
| `accent` | `#3F5A00` | `#C8F26A` | Single acid-lime signal: primary action, active nav, key focus (`--primary`) |

### Extended Tokens (Optional)

- **border**: `#C7CEC7` light / `#20272B` dark
- **input**: `#B4BDB5` light / `#2C353B` dark
- **error**: `#B23A32` light / `#F07167` dark (`--destructive`)
- **success**: `#2A6B47` light / `#59D499` dark
- **warning**: `#8F5200` light / `#F2B65A` dark
- **info**: `#1E607F` light / `#64C7E8` dark

## Typography

### Font Families (max 2)

- **Interface**: IBM Plex Sans (self-hosted woff2 latin) with system CJK fallback (`PingFang SC`, `Microsoft YaHei`, `Noto Sans CJK SC`). Used for headings, body and controls.
- **Technical**: JetBrains Mono (self-hosted woff2 latin) for code, endpoints, keys, protocol names, numbers, labels and command chips.

### Typographic Scale

- **display**: 48–60px, weight 600, line-height 1.05, tracking -0.03em — landing hero.
- **headline**: 24–36px, weight 600, line-height 1.15, tracking -0.02em — page titles and sections.
- **body**: 15–16px, weight 400, line-height 1.6 — reading content.
- **caption**: 12–14px, weight 400–500, line-height 1.4 — labels, table heads, metadata.

No type below 12px.

## Component Styling

### Border Radius

- **sm**: 2px (`rounded-sm`) — tags, chips, small controls.
- **md**: 4px (`rounded`, `rounded-md`) — buttons, inputs, panels.
- **lg**: 4px (`rounded-lg`, `--radius`) — modals, sheets.
- **pill**: 9999px (`rounded-full`) — dots and avatars only.

### Buttons

- **Primary**: acid-lime fill with dark `primary-foreground` text; one primary action per area.
- **Outline**: transparent fill with `input` hairline border.
- **Ghost**: hover uses lime-tinted `accent`.
- **Focus**: 2px `ring`; press feedback `active:scale-[0.98]`; pointer cursor.
- **Touch**: at least 44px tall on mobile, compact from `sm` upward.

### Inputs

- Background `card`, 1px `input` border, sharp `rounded-sm` radius, mobile 44px / desktop 36px height, mono text for keys and identifiers.
- Focus: 2px `ring`. Errors set `aria-invalid="true"`, `aria-describedby`, `role="alert"`.
- Labels are always visible; warnings use the `warning` token only.

### Cards and Tables

- Panels: `card` surface with a 1px hairline border; no default shadow. Elevation is reserved for overlays.
- Tables: dense ledger rows, `muted/40` head strip, hairline row rules, single accent hover tint, tabular numerals.
- Grid-gap dividers (`gap-px bg-border`) may group peer panels without double borders.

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

No arbitrary bracket spacing values.

### Grid

- Console shell: full-height 232px left sidebar on `lg+`; content column with 48px top bar; mobile top bar + drawer.
- Data pages: content up to 1440px, dense tables filling the width; reading pages max 1200px.
- Landing: 1280px grid; hero pairs a message with an interactive protocol terminal; sections flow as full-width bands separated by hairlines.

## Depth & Shadow System

- **elevation-0**: no shadow — page, tables, panels.
- **elevation-1**: `shadow-paper` — subtle panel lift when needed.
- **elevation-2**: `shadow-float` — modals, sheets, popovers, dropdowns, tooltips, toasts.
- **elevation-3**: scrim overlay `bg-black/70` / `bg-foreground/40` behind floating panels.

No gradients, glows, glass blur, or decorative shadows.

## Design Guidelines & Anti-patterns

### UI Hard Constraints

- At most one `h1` per page.
- At most 2 font families; no type below 12px.
- One accent colour (`--primary`); status tokens only for real state.
- Maximum 3 levels of visual nesting; use gaps and hairlines over stacked containers.
- Touch targets at least 44×44px on mobile.
- Every interactive element has a visible label or `aria-label` and keyboard focus ring.
- Copy is literal and task-focused.
- Docs follow Diátaxis modes: tutorial linear, how-to goal steps, reference dry, explanation prose.

### Anti-patterns (Forbidden)

- `floating-badge` — badges detached from content or standing for nothing.
- `generic-card-layout` — identical bordered cards repeated as main page structure.
- `dashboard-grid-as-homepage` — welcome pages styled as fake metric widgets.
- `competing-ctas` — multiple equal-weight primary CTAs in one decision area.
- `color-only-differentiation` — status conveyed only by colour.
- `decorative-overload` — illustrations, gradients, glows, endless motion.
- `triple-nesting` — bordered card inside bordered card.
- `rainbow-accents` — extra accents beside the single lime signal.
- `gradient-text`, `transition-all`, arbitrary spacing, emoji-as-icon, decorative side stripes, coloured glows.

## Responsive Behavior

### Breakpoints (Mobile-first)

- **base**: `< 640px` — phones; single column, 44px targets, drawer nav.
- **sm**: `≥ 640px` — tablets; action rows and grids go horizontal.
- **md**: `≥ 768px` — secondary table columns appear.
- **lg**: `≥ 1024px` — persistent 232px console sidebar and assistant three-pane.
- **xl**: `≥ 1280px` — dense tables show remaining columns.
- **2xl**: `≥ 1536px` — optional low-priority columns.

### Rules

- Mobile-first CSS; no page-level horizontal scroll.
- Wide tables and code snippets scroll inside their own wrapper.
- Modals/sheets cap height with `100dvh`; only the body scrolls.
- Motion is functional only; honour `prefers-reduced-motion: reduce`.

## Agent Prompt References

### Style Summary

Night Relay: dark-first graphite operations console with sharp 2–4px geometry, IBM Plex Sans + JetBrains Mono, one acid-lime signal accent, full-height sidebar, dense tables, and an interactive protocol terminal on the landing page. The light theme is a cool mist instrument mode.

### Key Constraints for AI Generation

- Use semantic theme tokens only; never raw palette classes or hex in components.
- One primary CTA per area; secondary actions are outline or ghost.
- One top heading per page; no decorative eyebrows, badge rows, or slogans.
- Use the spacing scale; no arbitrary `[px]` spacing or `transition-all`.
- Mobile touch targets ≥44px; verify light and dark themes.
- When a token or component rule changes, update this file and design guard tests in the same change.

### Tone

Precise, calm, operational. Every pixel helps locate the next action or read the signal.
