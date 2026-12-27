# SahelFlow — Interface System Authority

> **Status:** Active interface/interaction system authority
> **Established:** 2026-09-09 · **Updated:** 2026-12-27 (FD-089 through FD-094)
> **Governing authority:** `product/EXPERIENCE.md` (capability + journey contract) and
> `product/PRODUCT.md` (public promise). This document does not create product scope;
> it defines the single system every surface must be built from.
> **Precedence:** subordinate to Product, Experience, Architecture and explicit Founder
> decisions. Superior to any per-page styling choice.

## Why this document exists

An interface assembled surface by surface drifts: shared class names merge across stylesheets and resolve by import order, arbitrary values bypass tokens that already exist, type sizes cluster at one or two steps so no screen carries hierarchy, one-off radii and alpha tints multiply, and the same row, field or icon tile is hand-rolled again on every page. No amount of per-page redesign fixes that, because there is nothing for a page to conform to. This document is the thing to conform to. Measured counts of that drift change with every change to the code; read them from the code (`git grep`), not from here. The status of each surface is recorded in `operations/TRANSFORMATION_REGISTER.md`.

---

## 1. The rule that governs every other rule

**A surface may not invent what the system already names.** If a value, a container, a
row, an empty state or a heading style is needed, it comes from this document. If this
document lacks it, this document is amended first — in the same change — and the
primitive is added once, for everyone.

Arbitrary Tailwind values (`[13px]`, `bg-primary/[0.055]`, `[9.5rem]`) are prohibited in
`src/components` and `src/app` except where a genuine one-off geometry is being pinned by
a contract test and is documented inline with the reason.

---

## 2. Type ramp

The single largest defect in the current interface is that everything is 12–13px. The
ramp below is the authority. It is desktop-first, dense enough for operational work, and
carries real hierarchy.

| Token | Size / line-height | Weight | Use |
|---|---|---|---|
| `--text-display` | 30px / 36px | 600, tracking −0.02em | Landing-surface identity (Dashboard) |
| `--text-title-1` | 24px / 32px | 600, tracking −0.015em | Page title |
| `--text-title-2` | 18px / 26px | 600 | Section heading |
| `--text-title-3` | 15px / 22px | 600 | Card, row and panel titles |
| `--text-body` | 14px / 22px | 400 | Default reading size |
| `--text-body-sm` | 13px / 20px | 400 | Secondary text, metadata |
| `--text-caption` | 12px / 16px | 500 | Labels, timestamps, badge text |

**`--text-2xs` (11px) is retired.** `arabic-system.css` lifts it to 12px, but only under
`html[dir="rtl"] [data-sahelflow-shell="desktop"]` — so Arabic is correct inside the dashboard and
falls back to 11px on login, setup, join and storefront, while French and English render 11px
wherever it is still used. The token is still defined; every remaining use migrates to
`--text-caption`. No interface text in this product renders below 12px in any
locale or on any surface, and the floor stops depending on a shell attribute being
present.

**Arabic optical compensation.** At identical nominal size Arabic reads smaller than
Latin. Where a surface is locale-aware, Arabic body and caption sizes step up one level
on the ramp rather than matching Latin nominally.

**Numerals.** Money, counts, IDs, quantities and tracking numbers render with tabular
figures and LTR isolation in every locale. This is already correct in the codebase
(`.technical-value`, `.numeric-value`, `bidi-isolate`) and stays mandatory.

---

## 3. Radius

Three radii. Nothing else.

| Token | Value | Use |
|---|---|---|
| `--radius-control` → `rounded-control` | 6px | Inputs, buttons, badges, chips, checkboxes |
| `--radius-surface` → `rounded-surface` | 10px | Cards, panels, dialogs, popovers, media |
| `rounded-full` | 9999px | Avatars, pills, status dots, circular controls |

`rounded-xs`, `rounded-sm`, `rounded-md`, `rounded-lg`, `rounded-xl`, `rounded-2xl`,
`rounded-3xl` and the bare `rounded` are retired from component code. `rounded-none`
survives as the deliberate absence of a radius (line-variant tabs, edge-to-edge cards),
not as a fourth step.

**One carve-out: the seller's storefront.** `StorefrontRadius` (`soft | rounded | sharp`,
`lib/storefront/presentation-types.ts:13`) is a published shop's visual identity, chosen
by the seller and already live on their storefront. This system governs SahelFlow's
*operations interface*; it does not restyle a seller's shop. Those three settings resolve
through `--radius-storefront-soft` (14px) and `--radius-storefront-round` (18px), named in
`globals.css` so they are system values rather than arbitrary ones. Collapsing them onto
`control`/`surface` would make two of the three options render identically and delete a
shipped product control — that is a functional regression wearing a conformance costume.

---

## 4. Surface and elevation

Surfaces are named, not tinted ad hoc.

| Token | Role |
|---|---|
| `--surface-0` | Page canvas |
| `--surface-1` | Rails, sidebars, inset regions |
| `--surface-2` | Cards and panels resting on the canvas |
| `--surface-3` | Raised transient surfaces (popover, dropdown, dialog) |

Elevation is behavioural, not decorative:

- **0** — anything that sits in the page flow. Cards use a hairline border, never a shadow.
- **`--elevation-2`** — popovers, dropdowns, command palette.
- **`--elevation-3`** — modal dialogs and sheets.

In dark mode, depth is expressed by surface step, not by shadow.

### Atmospheric Theme System (FD-090)

SahelFlow replaces flat light/dark surfaces with an **atmospheric multi-layer theme system** defined in `src/app/theme-preset-system.css`:

- **Modes:** Light and Dark, each with calibrated canvas-to-card luminance separation and WCAG AA/AAA semantic contrast (including dark-mode negative net-profit contrast guarantees).
- **Seven Color Presets:** `Sahel` (default), `Atlas`, `Oasis`, `Dune`, `Sky`, `Ruby`, and `Slate`. All semantic tints (`subtle` / `soft` / `strong`) derive dynamically via `color-mix` from the active preset and mode.

### Navigation, Tables & Zero-Friction Seller OS (FD-090, FD-092)

- **Sidebar & Top Bar:** Navigation groups scroll cleanly inside the sidebar rail; the Collapse toggle lives in the top-left brand header alongside the SahelFlow mark; Settings is pinned to the bottom; Import/Export sit inside the scrollable navigation flow; the top-bar profile badge displays the seller's configured profile name dynamically.
- **KPI-First & Unified StatCards:** Dashboard renders primary KPI StatCards at the top; Orders, Deliveries, Confirmation Queue, and Accounting share the same unified StatCard grammar.
- **Auto-Optimized Responsive Tables:** The legacy Normal/Compressed table density toggle is retired; tables calibrate row rhythm and column visibility automatically across desktop viewports.
- **Zero-Friction Progressive Disclosure:** High-complexity surfaces (Settings, Risk Engine, Automations, Store Studio) foreground 1-click seller presets, searchable pickers, and 3-step launch flows while collapsing advanced parameters behind native `<details>` disclosures and smart-docked Inspectors (`2xl` permanent dock, floating drawer on `< 1536px` in Store Studio).
- **Desktop Residency:** Closing the main window minimizes to the Windows system tray (`src-tauri/src/tray.rs`) with native Windows desktop push notifications; Settings → Security sessions lists stay bounded.

### Native Android Companion Design Parity (FD-094)

`SahelFlow Mobile` (`mobile/src/theme/tokens.ts`) mirrors the desktop visual grammar for touch devices: Light/Dark/System modes, Emerald/Sky/Ruby/Slate accent themes, AR RTL / FR / EN parity, 44px+ touch targets, tabular numerals, and thumb-first bottom navigation.

### Semantic tints

The 20+ ad-hoc alpha values (`/[0.025]`, `/[0.045]`, `/[0.055]`, `/[0.06]`, `/[0.07]`,
`/[0.09]`…) collapse into three per semantic color:

| Token | Alpha | Use |
|---|---|---|
| `--color-<semantic>-subtle` → `bg-<semantic>-subtle` | 0.04 | Resting background of an informational region |
| `--color-<semantic>-soft` → `bg-<semantic>-soft` | 0.08 | Hover, selected row, active chip |
| `--color-<semantic>-strong` → `bg-<semantic>-strong` | 0.14 | Emphasis, armed destructive state |

Defined for `primary`, `success`, `warning`, `destructive` and `info`. Each is built with
`color-mix`, so a tint resolves against the active preset and mode at the use site rather
than pinning a literal alpha.

---

## 5. Density and spacing

- Base grid: **4px**. Every margin, padding and gap is a multiple.
- One control height: `--control-height` (36px desktop). Touch targets honour
  `--touch-target` (44px) on coarse pointers.
- One list-row height per density mode; rows do not vary by page.
- Section rhythm: 24px between sections, 12px between a heading and its content,
  16px panel padding, 20px page gutter.

---

## 6. The primitive layer (the missing middle)

Between shadcn atoms and page components sits a primitive layer, so that a page does not re-derive rows, fields and sections inside one large file. Where each primitive lives, and whether it exists yet, is stated in the Status column; read `src/components/system/index.ts` for the barrel.

| Primitive | Replaces | Contract | Status |
|---|---|---|---|
| `PageShell` | Per-page ad-hoc shells; the `sr-only` `<h1>` pattern | Visible page identity, optional actions, optional rail. **The target is every route.** | In `system/`. Which routes render through it, and which still use `PageHeader` (`shared/`), is read from the code (`git grep PageShell src`), not from here. |
| `Section` | Hand-rolled heading + description + spacing | Title, optional description, content, consistent rhythm | In `system/` (`Section`, `SectionStack`) |
| `Row` | Bespoke settings-panel geometry | Label + description on one side, control on the other, hairline separated | In `system/` (`Row`, `RowGroup`) |
| `Field` | Per-form label/help/error markup | Label, control, help text, error, required state, `aria-describedby` wiring | In `system/` |
| `Panel` | Ad-hoc `<Card>` + border + radius combinations | One radius, one padding, one border treatment | In `system/` (with `PanelHeader`, `PanelTitle`, `PanelDescription`, `PanelContent`, `PanelFooter`) |
| `IconTile` | Hand-rolled icon tiles | 3 sizes, semantic tone, no per-site tint | In `system/` |
| `StateSurface` (promoted) | Parallel empty-state components | The canonical empty / loading / failure surface: tone, size, actions, details, live region. Adopted rather than replaced — it was the best-built of the alternatives. | Implemented in `shared/state-surface.tsx`; `shared/empty-state.tsx` composes it. |
| `Rail` | The always-present Agents/Inbox rails | Disclosure-capable side surface that is present only when it carries content | **Not implemented** (target) |
| `Toolbar` | Per-surface filter/action rows | Consistent control grouping, wrap behaviour, RTL-safe | In `system/` (`Toolbar`, `ToolbarGroup`, `ToolbarSpacer`) |
| `DataTable` | Per-page table markup | Sorting, selection, empty/loading/error, sticky header, virtualization hook | Implemented in `components/data-table/` (not in `system/`) |
| `EntryShell` | Four bespoke centred cards on setup, sign-in, join and the licence lockout | One brand rail (identity, promise, three proof points, support line) beside one task column with the language switch; the rail folds into an identity row below the large breakpoint | In `system/` |

Rules:

1. One authority per concept. A second implementation of an existing primitive is a defect.
2. A primitive owns its own empty, loading, error and disabled states.
3. A primitive never hardcodes copy. All strings arrive as props from the locale layer.
4. A primitive is RTL-correct by construction using logical properties only.

---

## 7. Page grammar

The target is that every route renders through `PageShell` (which routes do is read from the code, not from here) and therefore has:

- a page title — **visible** on document routes. Full-height workspaces (Inbox,
  Agents) whose canvas already carries identity keep an `sr-only` `<h1>` so the
  heading exists for assistive tech without a second chrome band. the Founder rejected the
  visible workspace `PageHeader` on those two surfaces (installed build of 2026-09-11);
- a single place for page-level actions;
- consistent gutter, max content width and section rhythm;
- a skeleton that mirrors *this page's* layout, not a generic full-page shimmer.

Full-height workspaces use the shell's workspace variant. They do not opt out of
the page system, and they do not stack a page title on top of a surface that
already names itself.

---

## 8. Layout and responsiveness

- Layout branches in **CSS**, at the system's breakpoints. Hardcoded JavaScript media
  queries at `1500px` / `1280px` / `1024px` are retired: the product must not have a
  different information architecture per monitor.
- Content is the priority column. Secondary rails are disclosure, not permanent furniture.
- A rail that would render empty does not render. An empty rail is never acceptable as a
  third of the screen.
- Every surface holds its layout, without overlap or clipping, from 1024px to 2560px, in
  both LTR and RTL, in all three locales.

---

## 9. Emptiness, loading and failure

Three states, designed once, per surface:

- **Empty** — says what the surface is for and offers the action that fills it. It never
  repeats the same sentence twice, and never renders as several stacked cards each
  announcing that they are empty.
- **Loading** — a skeleton with the shape of the real content. Spinners are for inline
  pending actions only.
- **Failure** — states what failed in the user's language, names the recovery, and
  preserves what the user had typed or selected.

Implementation detail never surfaces to the seller: no raw counts of internal results,
no provider error codes as titles, no debug artifacts.

---

## 10. Motion

Motion communicates causality and nothing else: what appeared, what it came from, what is
still working. Durations 120–200ms, standard easing, and every animation respects
`prefers-reduced-motion`. Decorative motion is not shipped.

---

## 11. Copy and localization

- **One copy authority.** The three locale files are the system of record. Inline TypeScript
  translation modules are migrated into them as their surfaces are rebuilt.
- Every string that reaches a seller exists in AR, FR and EN at parity.
- Seeded and demo content is locale-aware. Content in one language inside an interface in
  another is a defect, not a placeholder.
- Terminology is fixed across surfaces: one word per concept per locale.

---

## 12. Accessibility floor

- No interface text below 12px in any locale.
- Contrast: 4.5:1 for body text, 3:1 for large text and meaningful UI boundaries, in both
  themes and every preset.
- Every interactive element is keyboard reachable, has a visible focus ring, and an
  accessible name.
- Async regions announce with `aria-live`; streaming and long operations expose `aria-busy`.
- Heading order is sequential; every page has exactly one `<h1>` and it is visible.
- Dialogs trap focus and restore it to the invoking control.

---

## 13. Component-size discipline

A component over **400 lines** is a defect to be split: large single files are the mechanism by
which patterns get re-derived. The components that still exceed it are tracked in
`operations/TRANSFORMATION_REGISTER.md` and decomposed as their surfaces are rebuilt.

---

## 14. Conformance

A surface is conformant when it:

1. renders through `PageShell` with a visible title (or, for a full-height workspace, the workspace variant with an `sr-only` title);
2. introduces no arbitrary values, radii, tints or type sizes outside this system;
3. uses the primitive layer for every row, field, section, panel, empty state and tile;
4. holds layout from 1024px to 2560px in LTR and RTL across all three locales;
5. has designed empty, loading and failure states;
6. meets the accessibility floor;
7. contains no component over 400 lines;
8. sources every string from the locale authority.

Conformance is verified per surface and recorded in
`operations/TRANSFORMATION_REGISTER.md`. Source conformance is not installed evidence;
the existing evidence discipline in `AGENTS.md` and `operations/WORKFLOW.md` is unchanged
by this document.

---

## 15. Where the system lives

`src/components/system/` is the primitive layer and the only place a shared
interface concept may be defined. Import through the barrel:

```ts
import { PageShell, Section, Row, RowGroup, Field, Panel, IconTile, Toolbar } from "@/components/system";
```

`src/components/ui/` remains the shadcn atom layer (Button, Input, Dialog, …)
and is consumed *by* the primitives. `src/components/shared/` is legacy: its
members either migrate into `system/` or retire as their surfaces are rebuilt.
`StateSurface` is the canonical empty / loading / failure surface; it is re-exported
through the barrel and its implementation still lives in `shared/state-surface.tsx`.
