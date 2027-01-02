# RelayAB Design Specification — Daylight Worktop

Version: 5.0.0

## Visual Theme & Mood

- **Theme**: A calm operations surface. Light mode is a layered grey-blue canvas with white work panels; dark mode is the same room at night — blue-grey, equal contrast, no neon.
- **Mood**: Clear, layered, restrained. Ink-blue type does the reading; one cobalt signal marks the primary action.
- **Inspiration**: the switchboard task layout — name the task, state its scope and status, put the view tools just above the work, then the work itself.
- **Dark Mode**: A complete first-class alternative, not an inversion.

## Color Palette

All colours live as CSS custom properties in `src/app/globals.css` and are consumed through Tailwind semantic roles in `tailwind.config.ts`. Components must use theme tokens, never raw palette classes or hex values.

### Semantic Tokens (Required)

| Token | Light | Dark | Role |
|---|---|---|---|
| `background` | `#ECEFF4` | `#10151C` | Grey-blue canvas / blue-grey night canvas |
| `surface` | `#FFFFFF` | `#171E28` | White work panel / night panel (`--card`) |
| `primary-text` | `#1B2733` | `#E1E7EF` | Ink-blue main text (`--foreground`) |
| `muted-text` | `#55677A` | `#97A5B5` | Secondary text and metadata (`--muted-foreground`) |
| `accent` | `#2456A6` | `#7BA7E1` | One restrained cobalt signal: primary action, active focus (`--primary`) |

### Extended Tokens (Optional)

- **border**: `#D4DBE4` light / `#2A3441` dark
- **input**: `#B6C1CE` light / `#3A4656` dark
- **error**: `#B3372E` light / `#E57368` dark (`--destructive`)
- **success**: `#1E7A46` light / `#5FBF8F` dark
- **warning**: `#9A5B00` light / `#D9A054` dark
- **info**: `#20647F` light / `#6FB6D9` dark
- **sidebar**: `#E4E9F0` light / `#131922` dark (a layer between canvas and panel)

## Typography

### Font Families (max 2)

- **Interface**: Instrument Sans (self-hosted woff2 latin, OFL at `/fonts/OFL-InstrumentSans.txt`) with sans CJK fallback (`PingFang SC`, `Hiragino Sans GB`, `Microsoft YaHei`, `Noto Sans CJK SC`). Headings, body and controls.
- **Technical**: JetBrains Mono (self-hosted woff2 latin) for code, endpoints, keys and figures. Its stack also ends in the same sans CJK fallbacks so a Chinese glyph inside a `font-mono` figure never drops to a serif face.

### Typographic Scale

- **display**: 30–36px, weight 600, line-height 1.1, tracking -0.02em — landing hero only.
- **headline**: 20–24px, weight 600, line-height 1.2, tracking -0.01em — page titles.
- **section**: 16–18px, weight 600 — block titles inside a page.
- **body**: 14–16px, weight 400, line-height 1.6 — reading content.
- **caption**: 12–14px, weight 400–500, line-height 1.4 — labels, table heads, metadata.

No type below 12px. No oversized or heavy display headings inside the app.

## Component Styling

### Border Radius

- **sm**: 4px (`rounded-sm`) — tags, chips, small controls.
- **md**: 6px (`rounded-md`) — buttons, inputs, nav items.
- **lg**: 8px (`rounded-lg`, `--radius`) — panels, cards, modals, sheets.
- **pill**: 9999px (`rounded-full`) — dots, avatars and bar ends only.

### Buttons

- **Primary**: cobalt fill with `primary-foreground` text; one primary action per area.
- **Outline**: transparent fill with `input` hairline border.
- **Ghost**: hover uses the blue-tinted `accent`.
- **Focus**: 2px `ring`; press feedback `active:scale-[0.98]`; pointer cursor.
- **Touch**: at least 44px tall on mobile, compact from `sm` upward.

### Inputs

- Background `card`, 1px `input` border, `rounded-md`, mobile 44px / desktop 36px height; mono text for keys and identifiers.
- Focus: 2px `ring`. Errors set `aria-invalid="true"`, `aria-describedby`, `role="alert"`.
- Labels are always visible; warnings use the `warning` token only.

### Cards and Tables

- Panels: `card` surface, 1px hairline border, `rounded-lg`, one soft `shadow-paper` at most. Elevation above that is reserved for overlays.
- Tables: flat ledger rows, quiet head strip (no uppercase tracking), hairline row rules, tabular numerals. No whole-row highlight; the row is not tinted on hover or selection.
- The actions column of a long table is sticky to the right on narrow viewports so the action is always reachable.

## Layout & Spacing

### Console navigation

A persistent left sidebar carries the whole destination set, grouped by space (personal / admin), because the page count outgrew a horizontal bar. Personal primary: 工作台 / 测试 / 助手 / 文档; admin primary: 总览 / 账号 / 服务商 / 用量. 更多 remains a COMPACT functional directory of SECONDARY destinations (admin = 账号子页 / 服务商四类 / 内容与系统; personal = 套餐 / 公告 / 设置) and ⌘K searches every destination incl. subpages; `src/lib/navigation.ts` is the only nav source.
- Workspace: admins see the current space and switch in one step from the sidebar (and the mobile drawer); a normal user only ever has the personal space.
- ⌘K / Ctrl+K palette: searches labels, parent group words and paths; ↑/↓ move, Enter opens, the highlight auto-scrolls; Esc closes only the focused layer; reopening clears the query; IME composition never triggers a jump; 更多 and the palette never stack (opening one closes the other). Focus returns to the trigger on close.

### Switchboard

Pages that carry a task use the switchboard grid (`.switchboard` in `globals.css`): `title` and `scope` share the first row on wide screens, `tools` sit just above `work`, and everything stacks on a phone. The scope slot states the account/task status (balance + allowed range together); the work slot holds the tables and charts.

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

Use the Tailwind spacing scale; no arbitrary bracket spacing values.

### Grid

- Console shell: a left sidebar (sticky, full height) holds the brand, the admin-only workspace switch, the grouped navigation with the current page highlighted, and a collapse control; at lg+ it is 232px expanded (64px icon rail when collapsed), at md it defaults to the 64px rail and expands through the overlay drawer so the work surface keeps its width. A slim utility top bar (56px desktop / 48px mobile) over the content carries only 更多 / search (⌘K) / announcements / account — no page navigation.
- Every destination stays reachable: the sidebar lists the space's sections, 更多 and ⌘K list every destination incl. subpage hubs with accurate highlighting; collapsing the sidebar never hides a destination (the drawer / 更多 / ⌘K still reach it).
- Mobile adds a fixed bottom tab bar with four labelled primaries + 更多, safe-area inset aware; the hamburger and 更多 open one left drawer (the full sidebar). Immersive routes (the assistant) drop the bottom tab bar so it never covers the composer but keep the hamburger. The drawer is focus-managed and returns focus to its trigger.
- Spaces are isolated: a normal user sees only the personal space; the admin switch appears only for admins. Announcements, preferences, language, logout and ⌘K remain reachable from the bar/account.
- Data pages and reading pages share the centred 1200px work surface (see "Unified width & work surface"); only the top bar background stays full-bleed.
- Landing: 1200px grid (same cap as the work surface); hero pairs a message (headline, subtitle, way in) with the interactive protocol terminal, then a hairline-led how-it-works flow and a two-column user/admin capability guide. Real guidance only — no invented figures or marketing bands.

### Unified width & work surface

- Logged-in content and the top bar's INNER row share one centred container: `max-width: 1200px` with side gutters, so the reading body lands near 1144px. The top bar's background and hairline stay full-bleed; only its inner row is capped.
- Mobile keeps the safe-area bottom padding and the 48px bar; the cap never introduces horizontal scroll at 320px.
- Reading columns (`.prose`) stay narrower (75ch) than the work surface; long settings forms keep their own multi-column rhythm inside the cap.
- The assistant keeps its viewport-height math (48px mobile / 56px desktop bar) and is never wrapped by the reading cap.
- Provider workspaces are ONE white work surface split by a light vertical hairline: directory left (~260px), detail right. Selected rows are softly tinted and rounded; kind icons sit on distinguishing token-tinted chips; the add action lives at the list bottom; address / key-status read as light input-style full rows (the key itself is never recoverable).
- Service panels: the personal dashboard features two large clickable tiles (keys / usage) with real small summaries plus a compact secondary nav; the admin overview is a top data strip of genuine totals — each cell a one-step link, a failed read draws an em dash titled "unavailable", never a forged zero — above a directory grouped by function (账号 / 服务商 / 内容与系统), with the compact usage preview kept at the bottom. Both share `ServicePanelTiles` and the 1200px cap.
- No fancy shadows or oversized type: surfaces use the hairline border and `shadow-paper` at most; headings stay at the section scale.

## Depth & Shadow System

- **elevation-0**: no shadow — page and flat tables.
- **elevation-1**: `shadow-paper` — a short, slightly blue lift for a work panel.
- **elevation-2**: `shadow-float` — modals, sheets, popovers, dropdowns, toasts.
- **elevation-3**: scrim overlay behind floating panels.

No gradients, glows, glass blur, or decorative shadows. Chart bars are a solid signal colour.

## Information Architecture (Hard Rules)

- Announcements and assistant reminders never take the first screen: the banner sits below the work and a compact indicator in the top bar keeps it discoverable.
- Quota and the allowed model range are answered in the same area; a zero or exhausted balance states the situation and a concrete next step beside it.
- An assistant credential that has not been created is not counted as a key, draws no blank status, and offers exactly one create/enable entry in its row (no duplicate top callout).
- Key actions are reachable in place; a disabled or expired key shows one real status and one clear action entry.
- A failed submit keeps the typed draft; usage filters survive navigation.

## Design Guidelines & Anti-patterns

### UI Hard Constraints

- Page titles are a single layer: title + actions on one wrapping row; no filler subtitle site-wide.
- At most one `h1` per page.
- At most 2 font families; no type below 12px.
- One accent colour (`--primary`); status tokens only for real state.
- Maximum 3 levels of visual nesting; use gaps and hairlines over stacked containers.
- Touch targets at least 44×44px on mobile.
- Every interactive element has a visible label or `aria-label` and keyboard focus ring.
- Copy is literal and task-focused; no invented figures or fake data.

### Anti-patterns (Forbidden)

- `neon` — acid or glowing accents; the signal is a restrained cobalt.
- `oversized-heading` — thick or giant display headings inside the app.
- `whole-row-highlight` — tinting an entire table or nav row; use a left rule or a chip instead.
- `metric-card-row` — a row of identical boxed stat tiles as the page structure.
- `dashboard-grid-as-homepage` — welcome pages styled as fake metric widgets.
- `fake-data` — placeholder numbers presented as real.
- `floating-badge`, `generic-card-layout`, `competing-ctas`, `color-only-differentiation`, `decorative-overload`, `triple-nesting`, `rainbow-accents`, `gradient-text`, `transition-all`, arbitrary spacing, emoji-as-icon, decorative side stripes, coloured glows.

## Responsive Behavior

### Breakpoints (Mobile-first)

- **base**: `< 640px` — phones; single column, 44px targets, drawer nav, sticky table actions.
- **sm**: `≥ 640px` — tablets; action rows and grids go horizontal.
- **md**: `≥ 768px` — secondary table columns appear; the console sidebar shows as a 64px icon rail (expand via the drawer).
- **lg**: `≥ 1024px` — persistent 232px console sidebar.
- **xl**: `≥ 1280px` — dense tables show remaining columns; overview panes pair.

### Rules

- Mobile-first CSS; no page-level horizontal scroll.
- Wide tables and code snippets scroll inside their own wrapper; the actions column stays reachable.
- Modals/sheets cap height with `100dvh`; only the body scrolls.
- Motion is functional only; honour `prefers-reduced-motion: reduce`.

## Agent Prompt References

### Style Summary

Daylight Switchboard: a layered grey-blue canvas with white work panels, ink-blue Instrument Sans type, one restrained cobalt signal, JetBrains Mono for data, soft 4–8px geometry, a full-height sidebar, flat ledger tables with sticky mobile actions, and the switchboard title/scope/tools/work layout. The dark theme is the same room in blue-grey at night.

### Key Constraints for AI Generation

- Use semantic theme tokens only; never raw palette classes or hex in components.
- One primary CTA per area; secondary actions are outline or ghost.
- One top heading per page; no decorative eyebrows, badge rows, or slogans.
- Use the spacing scale; no arbitrary `[px]` spacing or `transition-all`.
- Mobile touch targets ≥44px; verify light and dark themes.
- Keep both locales and both themes; navigation has a single source (`src/lib/navigation.ts`).
- When a token or component rule changes, update this file and the design guard tests in the same change.

### Tone

Clear, calm, operational. Every surface helps locate the next action or read the signal.