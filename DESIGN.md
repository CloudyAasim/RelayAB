# RelayAB Design Specification

Version: 1.0.0

## Visual Theme & Mood

- **Theme**: Flat, calm, data-dense administration interface with hairline borders and one soft shadow.
- **Mood**: Focused, trustworthy, technical without decoration.
- **Inspiration**: KDE Breeze colour schemes, Plasma Blue accent, compact operations dashboards.
- **Dark Mode**: Secondary but first-class; every colour role is defined in both light and dark themes.

## Color Palette

All colours live as CSS custom properties in `src/app/globals.css` and are consumed through the Tailwind roles in `tailwind.config.ts`. Components must use theme tokens (for example `bg-card`, `text-muted-foreground`, `border-border`, `text-primary`), never a raw palette class or hex value.

### Semantic Tokens (Required)

| Token | Light | Dark | Role |
|---|---|---|---|
| `background` | `#EFF0F1` | `#202326` | Page and window background |
| `surface` | `#FFFFFF` | `#141618` | Cards, panels, modals (`--card` / `--popover`) |
| `primary-text` | `#232629` | `#FCFCFC` | Main body and heading text (`--foreground`) |
| `muted-text` | `#64707B` | `#A1A9B1` | Secondary text, labels, metadata (`--muted-foreground`) |
| `accent` | `#1C6EA4` | `#3DAEE9` | Single accent: primary actions, links, selected states (`--primary`) |

The light accent is Plasma Blue one step darker so white button text reaches 5.5:1; the dark theme keeps bright Plasma Blue with a dark label (6.3:1).

### Extended Tokens (Optional)

- **border**: `#CDD2D6` light / `#3A3E44` dark — hairlines and input outlines (`--border`, `--input`)
- **error**: `#B83A47` light / `#E46978` dark (`--destructive`)
- **success**: `#1E7D47` light / `#49C27E` dark (`--success`)
- **warning**: `#B35600` light / `#E89B2E` dark (`--warning`)
- **info**: `#1C6EA4` light / `#3DAEE9` dark (`--info`)
- **accent tint**: `--accent` is the pastel selection surface, not a second accent.

Status colours are reserved for real state: enabled/disabled, warnings, errors, success confirmations. One accent carries every interactive emphasis.

## Typography

### Font Families (max 2)

- **Display and body**: Inter, with the system CJK stack (PingFang SC, Microsoft YaHei, Noto Sans CJK SC) as fallback.
- **Monospace**: JetBrains Mono / system monospace, used only for code, identifiers, keys, and literal protocol names — never for decorative headings or eyebrows.

### Typographic Scale

- **display**: 48px, weight 600–700, line-height 1.1 — landing hero only (`text-5xl` on desktop).
- **headline**: 24–32px, weight 600, line-height 1.3 — page titles and section headings (`text-2xl` / `text-3xl`).
- **body**: 16px, weight 400, line-height 1.6 — paragraphs and primary reading content (`text-base`).
- **caption**: 12–14px, weight 400, line-height 1.4 — labels, metadata, table headers, helper text (`text-xs` / `text-sm`).

No type below 12px. Uppercase tracking is limited to table header labels; it is not used as a decorative eyebrow above titles.

## Component Styling

### Border Radius

- **sm**: 6px (`rounded-sm`) — compact chips and inline tags.
- **md**: 8px (`rounded-md`) — buttons, inputs, selects, menu items.
- **lg**: 10px (`rounded-lg`, `--radius`) — cards, modals, sheets, floating panels.
- **pill**: 9999px (`rounded-full`) — status badges and avatars only.

### Buttons

- **Primary**: `primary` background with `primary-foreground` text; one primary action per screen area.
- **Secondary / outline**: `surface` or `secondary` background with a hairline `border`.
- **Ghost**: transparent until hover, used for icon-only navigation controls.
- **Focus**: 2px `ring` ring with offset; never remove focus indication.
- **Press**: pointer cursor on every control and a subtle `active:scale-[0.98]` on buttons; disabled for reduced motion.
- **Touch**: controls are at least 44px tall on mobile and compact from `sm` upward; tiny switches expand their hit area with a transparent pseudo-element instead of growing the drawn control.

### Inputs

- Background: `background`; border: 1px solid `input`; radius: `md`.
- Focus: 2px `ring`; errors use `destructive` border and text with a visible message.
- Labels are always visible; placeholders do not replace labels. Password fields use `type="password"` and `autocomplete` appropriate to the flow.
- Field errors set `aria-invalid="true"` and `aria-describedby` to the message id; error text carries `role="alert"`. Hints use the same `aria-describedby` wiring with no invalid state.
- Warning banners and warning text use the `warning` token (`border-warning/40 bg-warning/10 text-warning-foreground dark:text-warning`), never raw amber/orange classes.

### Cards and Surfaces

- Resting surface: `surface` background, hairline `border`, `shadow-paper`, `lg` radius.
- A card has one level of nested content; avoid cards inside cards inside cards.
- Use whitespace, rules, and type hierarchy before adding a container.

## Layout & Spacing

### Spacing Scale (8px base, 4px half-step minimum)

| Token | Value | Use |
|---|---|---|
| `space-1` | 4px | Icon gaps, compact inline padding (`p-1`, `gap-1`) |
| `space-2` | 8px | Default control gaps and inner padding (`p-2`, `gap-2`) |
| `space-3` | 16px | Component internal spacing (`p-3`, `gap-3`) |
| `space-4` | 24px | Section padding and gutters (`p-4`, `gap-4`) |
| `space-5` | 32px | Between major components (`p-5`, `gap-5`) |
| `space-6` | 48px | Between major page sections (`py-6`, `space-y-6`) |
| `space-8` | 64px | Page-level separation (`py-8`, `space-y-8`) |

All spacing uses the scale above or its Tailwind equivalents. Arbitrary bracket values (`p-[3px]`, `gap-[2px]`) are forbidden; Tailwind's 0.5/1/2/3/4/5/6/8 steps map onto this scale. Vertical `space-y-*` remains on the 4px grid.

### Grid

- **Page column**: max width `max-w-7xl`, centred, page gutter supplied by the shell (`p-4` mobile, `sm:p-6`, `lg:p-8`).
- **Reading column**: prose capped around `max-w-2xl`.
- **Dashboard**: 12-column-capable responsive grids; mobile is always single-column before `sm`.

## Depth & Shadow System

- **elevation-0**: no shadow — flat elements on the page.
- **elevation-1**: `shadow-paper` — cards and stat tiles at rest.
- **elevation-2**: `shadow-float` — modals, sheets, popovers, dropdowns, tooltips, toasts.
- **elevation-3**: overlay — `bg-foreground/40 backdrop-blur-sm` behind floating panels.

Depth is expressed with shadow, border, and scrim only. No gradient glows, coloured shadows, glass panels, or decorative blur behind content.

## Design Guidelines & Anti-patterns

### UI Hard Constraints

- At most one `h1` per page; dashboard pages use the single `SectionPageLayout` page title as their top heading.
- At most 6 sections per page; landing and docs content stay scannable.
- At most 2 font families; no type below 12px.
- One accent colour (`--primary`); status tokens are used only for real state.
- Maximum 3 levels of visual nesting; prefer whitespace over containers.
- Touch targets are at least 44×44px on mobile.
- Every interactive element has a visible label or `aria-label` and a keyboard focus ring.
- Copy is literal and task-focused: titles state the object or action; helper text states a consequence or constraint, not a slogan.
- Documentation follows Diátaxis modes: tutorials are linear and runnable, how-tos are goal-titled steps, reference is dry and complete, explanation is prose with reasoning.

### Anti-patterns (Forbidden)

- `floating-badge` — badges detached from content or standing for nothing; badges only mark real status.
- `generic-card-layout` — identical bordered cards repeated as the main explanation of a page; use numbered/typographic sections.
- `dashboard-grid-as-homepage` — marketing or welcome pages styled as a grid of metric widgets.
- `competing-ctas` — two or more equal-weight primary buttons in one decision area.
- `color-only-differentiation` — status conveyed only by colour; pair with text or an icon.
- `decorative-overload` — illustrations, gradients, glows, or perpetual motion with no state behind them.
- `triple-nesting` — bordered card inside bordered card inside bordered card.
- `rainbow-accents` — extra purple/orange/pink accents beside the single primary accent.
- `gradient-text`, `transition-all`, arbitrary spacing values, emoji-as-icon, decorative side stripes, and coloured glows (see `tests/unit/design-system.test.ts`).

## Responsive Behavior

### Breakpoints (Mobile-first)

- **base**: `< 640px` — phones; single column, 44px touch targets, drawer navigation.
- **sm**: `≥ 640px` — large phones and small tablets; forms and action rows go horizontal.
- **md**: `≥ 768px` — tablets; secondary table columns appear.
- **lg**: `≥ 1024px` — laptops; persistent sidebar rail, two-column docs.
- **xl**: `≥ 1280px` — desktops; sidebar expands, dense tables show remaining columns.
- **2xl**: `≥ 1536px` — wide screens; optional low-priority columns.

### Rules

- Write base styles for mobile first and add `sm:`/`md:`/`lg:`/`xl:` overrides.
- No horizontal page scroll; wide tables scroll inside their own wrapper.
- Controls stack on phones and align in rows from `sm`.
- Modals and sheets cap height with `100dvh`, keep headers/footers visible, and scroll only the body.
- Motion is functional only; honour `prefers-reduced-motion: reduce`.

## Agent Prompt References

### Style Summary

Flat KDE Breeze-inspired operations interface: off-white or deep charcoal surfaces, hairline borders, one Plasma Blue accent, Inter with CJK fallbacks, and compact numeric tables. Hierarchy comes from type scale, whitespace, and rules — not decorative containers or motion.

### Key Constraints for AI Generation

- Use semantic theme tokens only (`background`, `card`, `foreground`, `muted-foreground`, `primary`, `border`, status roles); never raw hex or palette classes.
- One primary CTA per area; secondary actions are outline or ghost.
- Every page has one top heading and at most six sections; do not add eyebrows, badge rows, or slogans.
- Use the spacing scale; never introduce arbitrary `[...px]` spacing or `transition-all`.
- Keep mobile touch targets at least 44px; test both light and dark themes.
- When a requirement changes a design token or component rule, update this file and the guard tests in `tests/unit/design-system.test.ts` in the same change.

### Tone

Calm, direct, operational. Every visual choice should orient the reader, show real state, or expose the next action; remove anything that only decorates.
