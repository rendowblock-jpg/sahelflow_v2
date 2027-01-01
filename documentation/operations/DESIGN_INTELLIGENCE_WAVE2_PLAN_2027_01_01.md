# SahelFlow — Wave 2 Master Plan: Visual Design Intelligence & Experience Elevation

**Plan Date:** 2027-01-01  
**Baseline:** `main` @ `d0a81dc08` (post-`1.0.0-internal.63` + Wave 1 Hygiene & Arabic Polish Slices 1–6 `#750`–`#755`)  
**Target Release:** `1.0.0-internal.64` (Flagship Showcase Build: Wave 1 + Wave 2 + Live PC-Mobile QR Pairing)  
**Delivery Strategy:** Execute in **5 clean, sequential, independently verifiable PR slices (`Phase 2A` -> `Phase 2E`)** against `main`.

---

## Why Wave 2 Exists (Beyond Hygiene)

Wave 1 (`#750`–`#755`) cleared 40/45 visual bugs, broken SVGs, RTL layout errors, and Arabic copy defects (verified via 37 Windows Edge/WebView2 screenshots, `0 pageErrors`, `0 overflow`). Wave 2 addresses the **7 deeper Visual Design Intelligence & UX Architecture gaps** that separate *"clean software"* from a **flagship Commerce OS (Linear / Stripe / Shopify craft level)**:

1. Dark Mode surface flatness & over-use of emerald green on clickable table text.
2. Arabic optical typography imbalance (Latin IDs/names visually louder than Arabic headers/badges).
3. "4-KPI Card Clone" syndrome pushing operational tables down on `1366x768` laptops.
4. Double-sidebar claustrophobia on multi-pane workspaces (`Inbox`, `AI Agents`, `Automations Builder`).
5. Settings sprawl (`15` thin tabs crowding the modal sidebar).
6. Page-hopping friction across the daily COD assembly line (`Orders`, `Confirmation Queue`, `Deliveries`, `Returns`).
7. Wireframe empty boxes & "engineer cockpit" complexity exposed upfront instead of progressive disclosure.

---

## Non-Negotiable Architecture & Test Guardrails (Apply to Every Slice)

1. **Preserve All Design & Arabic Copy Constitution Rules:**
   - Maintain 100% key and placeholder parity across `src/lib/i18n/locales/ar.json`, `src/lib/i18n/locales/fr.json`, and `src/lib/i18n/locales/en.json`.
   - Pass `src/lib/i18n/__tests__/arabic-copy-constitution.test.ts` — never reintroduce retired nouns (`طلبية`, `الزبون` in seller UI, `الروتور`, raw `COD` in Arabic UI, dev jargon).
   - Never add inline `locale === "ar" ? ...` ternaries in JSX — use `ar.json`/`fr.json`/`en.json` or runtime i18n modules.
2. **Preserve Strict RTL Bidi Ordering:**
   - Never wrap a full localized currency string (`"-145 100 دج"`) inside `<BdiValue dir="ltr">` — isolate only the signed number (`<BdiValue>-145 100</BdiValue> دج`) so `دج` stays on the natural RTL side while the minus sign stays attached to the number!
3. **Preserve All Automated Contracts (Run Locally Before Every Push!):**
   - `src/components/theme/__tests__/contrast-contract.test.ts` (all 7 presets, Light + Dark).
   - `src/app/__tests__/surface-layering-contract.test.ts`.
   - `src/components/settings/__tests__/settings-workspace-contract.test.ts` (update cleanly in Phase 2C with full legacy `?tab=` alias compatibility).
   - `src/components/data-table/data-table.tsx` Phase 5 contract: **never** add `tabIndex={onRowClick...}` or custom `Enter` key handlers on `<tr>` elements (checked by `scripts/verify-phase5-experience.ts`!). Trigger drawers via proper interactive buttons/links inside cells or dedicated row-open controls.
4. **Offline-First & Zero Test Weakening:**
   - Zero external image URLs (strict same-origin CSP + offline desktop); all demo product assets must be lightweight local files under `public/demo-products/` (`< 250 KB` total).
   - Never `.skip()` tests, never add `@ts-ignore`, never run plain `bun install`.

---

## Phased Execution Roadmap (5 Surgical PR Slices)

### Phase 2A — Global Visual Elevation + 5 Wave 1 Micro-Fixes (`PR 1`)
**Impact:** Instantly elevates 100% of screens globally while closing the final 5 visual micro-misses from Wave 1 verification.

1. **Three-Tier Dark Surface Depth (`src/app/theme-preset-system.css`, `src/app/product-system.css`):**
   - Separate Dark Mode into 3 clear tonal layers across all 7 presets (`sahel`, `atlas`, `oasis`, `dune`, `sky`, `ruby`, `slate`):
     - **Layer 0 (Canvas):** Deepest tinted base.
     - **Layer 1 (Cards / Tables):** Distinct lifted step with subtle `1px` top inner specular highlight (`inset 0 1px 0 hsl(0 0% 100% / 0.04)`) and calmer perimeter border.
     - **Layer 2 (Popovers / Modals / Drawers / Active Controls):** Distinct upper step with crisp shadow separation.
   - Verify `src/components/theme/__tests__/contrast-contract.test.ts` and `src/app/__tests__/surface-layering-contract.test.ts` pass for all 7 presets in Light + Dark.
2. **Emerald Accent Restraint (`src/components/entities/entity-context.tsx`, table column files):**
   - Reserve solid emerald (`bg-primary` / `text-primary`) for the #1 primary CTA, active nav/tab indicator, and explicit positive confirmation states.
   - Switch clickable entity table links (customer names, order codes, tracking codes, product names) from bright green to crisp neutral ink (`text-foreground font-medium hover:text-primary hover:underline underline-offset-4`) and calm muted monospace (`text-foreground/85 font-mono`) for IDs.
3. **Native Arabic Optical Typography (`src/app/arabic-system.css`):**
   - Scoped to `html[dir="rtl"]`: raise Arabic micro-label floor (`12px` -> `13px`) on badges, table headers, and helper captions, apply airy `line-height` (`1.55–1.65`) for Arabic body copy, and subtly balance Latin monospace IDs (`0.92em`) inside Arabic rows so Arabic hierarchy leads visually.
4. **Close the 5 Residual Wave 1 Micro-Misses:**
   - **Dashboard Profit Bar (`src/components/dashboard/dashboard-view.tsx`):** Render signed DZD amounts as `<BdiValue>-145 100</BdiValue> <span>دج</span>` (never flipping `دج` to the right side of the number!).
   - **Inbox Filter Tab (`src/lib/i18n/inbox-list-runtime.ts` / `src/lib/i18n/locales/ar.json`):** Change `لي` -> `محادثاتي`.
   - **Settings Channels Auto-Pull (`src/components/settings/auto-pull-panel.tsx`):** Replace remaining `طلبيات` -> `طلبات` (and remove any inline non-i18n strings).
   - **Settings Pixel Access Token (`src/components/settings/meta-pixel-panel.tsx`):** Set `dir="ltr"` on token/ID inputs so `EAAG...` never reverses to `...EAAG`.
   - **Order Form & Storefronts New (`src/components/orders/order-form-dialog.tsx`, `src/components/shared/wilaya-commune-select.tsx`, `src/components/storefront/studio/storefront-studio-bootstrap.tsx`):** Move inline `searchLabel` ternary into `ar.json`/`fr.json`/`en.json`; replace native `<select>` in `WilayaCommuneSelect` with styled Radix `<Select>` (preserving search/accessibility); format preview price `6 500 دج` and replace `صفحة هبوط COD` with `صفحة هبوط الدفع عند الاستلام`.

---

### Phase 2B — Page Identity & Spatial Rhythm: `WorkbenchSummaryRibbon` (`PR 2`)
**Impact:** Gives decision screens and operational tables distinct visual identities and reclaims ~140–180px of above-the-fold table height on `1366x768` laptops.

1. **Create `WorkbenchSummaryRibbon` (`src/components/system/`):**
   - Sleek `44px–52px` single-row bordered summary strip showing 3–4 scannable metrics separated by subtle hairline vertical dividers.
   - Supports optional clickable filter metrics (e.g., clicking `مخزون منخفض: 2` filters Products to low-stock; clicking `بانتظار التأكيد: 8` filters Orders to pending!).
   - Uses `BdiValue` for currency/percentages and respects RTL logical spacing.
2. **Adopt Across the 5 Operational Workbenches (while keeping Hero KPI Cards on `Dashboard`, `Analytics`, `Accounting`, `Risk`):**
   - **Orders (`src/components/orders/orders-kpi-strip.tsx`, `src/app/(dashboard)/orders/page.tsx`):** Active Orders · Pending Confirmation (clickable) · Delivered Today · Today's Delivered Revenue.
   - **Deliveries (`src/app/(dashboard)/deliveries/page.tsx`):** Active Shipments · Delivered · Returns/Failed (clickable) · Total Shipping Cost.
   - **Returns (`src/app/(dashboard)/returns/page.tsx`):** Total Returns · New/Pending Review (clickable) · Completed · Exchanges.
   - **Products (`src/app/(dashboard)/products/page.tsx`):** Total Products · Active · Low Stock (clickable!) · Inventory Value.
   - **Customers (`src/app/(dashboard)/customers/page.tsx`):** Total Customers · Active · High Risk (clickable!) · Total Spend.
3. **Verification:** Render tests for `WorkbenchSummaryRibbon` (LTR + RTL + clickable filter interaction) and verify >= 8 visible table rows above the fold at `1440x900`.

---

### Phase 2C — Workspace Ergonomics: Smart Auto-Collapse Sidebar & Settings `15 -> 8` (`PR 3`)
**Impact:** Eliminates double-sidebar claustrophobia on split workspaces and turns Settings from 15 cramped tabs into 8 calm merchant chapters (permanently solving bottom-edge sidebar crowding).

1. **Smart Focus-Rail Auto-Collapse (`src/components/layout/sidebar.tsx`, `src/components/layout/dashboard-layout.tsx`):**
   - Define dense multi-pane routes (`/inbox`, `/agents`, `/automations/new`, `/automations/[id]`) as **Focus Rail Routes**.
   - On viewports `< 1600px`, entering a Focus Rail Route automatically collapses the main app sidebar to a sleek `56px` icon rail with crisp Radix tooltips; returning to standard pages restores the seller's preferred expanded state. Explicit manual toggle by the user is always respected on the current route.
2. **Settings Consolidation (`15 -> 8` Purposeful Merchant Chapters in `src/components/settings/settings-pages.tsx`, `src/components/settings/settings-workspace.tsx`, `src/lib/i18n/settings-workspace.ts`):**
   1. **Account & Appearance (`الحساب والمظهر`):** Profile + Appearance (Light/Dark, 7 themes, density).
   2. **Security & Team (`الأمان والفريق`):** Owner PIN, Active Sessions, Team & Roles.
   3. **Store & Reports (`المتجر والتقارير`):** Shops + Daily WhatsApp Reports + Phone Reputation / SahelShield.
   4. **License (`الترخيص`):** Plan status, offline activation, upgrade.
   5. **Delivery Couriers (`شركات التوصيل`):** 36+ Algerian courier credentials + auto-tracking sync.
   6. **Sales Channels & Tracking (`قنوات البيع والتتبع`):** YouCan / Shopify / WooCommerce / Google Sheets + Meta / TikTok / Snapchat Pixel & CAPI.
   7. **AI & WhatsApp (`الذكاء الاصطناعي وواتساب`):** Groq / ChatGPT / Gemini + provider order + WhatsApp Cloud API / Baileys mode.
   8. **Backup & Data (`النسخ الاحتياطي والبيانات`):** Encrypted Backup/Restore + Demo Data + Export & Reset danger zone.
3. **Zero-Breakage Legacy Alias Routing:**
   - Maintain a clean canonical resolver mapping every legacy `?tab=` value (`profile`, `appearance`, `security`, `team`, `shops`, `daily-reports`, `phone-reputation`, `license`, `delivery`, `commerce`, `meta-pixel`, `ai`, `backup`, `demo`, `danger`) to the right consolidated chapter + section anchor so every existing in-app CTA link continues working seamlessly.
   - Update `src/components/settings/__tests__/settings-workspace-contract.test.ts` and add explicit alias-routing tests.

---

### Phase 2D — Seamless Daily COD Assembly Line: Quick-Inspector Drawers (`PR 4`)
**Impact:** Lets sellers confirm orders, book couriers, print A6 bordereaux, and process returns right from a keyboard-driven slide-over drawer without losing table scroll or filter state.

1. **Elevate `EntityInspector` (`src/components/entities/entity-context.tsx`) into a `480px` Slide-Over Quick-Action Drawer:**
   - Slides from the end edge (left in RTL, right in LTR), focus-trapped, `Escape` to close, with **`J` / `K` next/previous stepping buttons** in the drawer header and an **"فتح الصفحة الكاملة ↗" (Open full page)** link to `/orders/[id]`, `/deliveries/[id]`, `/returns/[id]`.
   - **Important Phase 5 Contract Compliance:** Never attach `tabIndex` or custom keyboard handlers to `<tr>` inside `src/components/data-table/data-table.tsx`! Trigger the Quick-Inspector drawer via a clean interactive button/trigger on the primary order/delivery/return cell or the row's Quick Inspect action button.
2. **Wire Across the 4 Daily COD Workbenches:**
   - **Orders (`src/components/orders/orders-data-table.tsx`):** Shows customer phone (1-click copy / WhatsApp), single authoritative Risk verdict, line items + total, 1-click **Confirm / Cancel**, **Book Courier**, and **Print A6 Bordereau**.
   - **Confirmation Queue (`src/components/orders/confirmation-queue-table.tsx`):** Connects directly with existing `J`/`K`/`C`/`R`/`W` workflow so callers fly through pending confirmations with full order context inline.
   - **Deliveries (`src/components/deliveries/deliveries-data-table.tsx`):** Live tracking timeline, sync status button, 1-click **Reprint A6**, and parent order link.
   - **Returns (`src/components/returns/returns-data-table.tsx`):** Return reason, customer/order summary, and inline **Approve / Complete / Reject** actions reusing `src/components/returns/return-detail-actions.tsx`.

---

### Phase 2E — Commerce Tangibility, Guided Empty States & Progressive Disclosure (`PR 5`)
**Impact:** Replaces blank wireframe placeholders with flagship Algerian commerce visuals and moves engineering diagnostics 1 click deeper.

1. **Offline-Safe Local Demo Product Visual Pack (`public/demo-products/`, `scripts/seed-rich.ts`, `src/lib/demo/algerian-demo-year.ts`):**
   - Create a cohesive set of 8–12 crisp, ultra-lightweight local visual assets (`< 250 KB` total, offline/same-origin CSP safe — clean custom studio vector/WebP product cards representing the seeded Algerian catalog: earbuds, smartwatch, power bank, oud perfume, beard oil, prayer rug, tea set, sneakers, handbag, lamp) and wire them as default `imageUrl`s in demo/seed mode so Products, Orders, Storefronts, and Store Studio look unmistakably alive on first launch.
2. **Guided Micro-Preview Empty States (`src/components/shared/state-surface.tsx`):**
   - Add an optional `preview` slot to `StateSurface` for subtle CSS/SVG miniature preview cards, and upgrade the 5 starkest empty states (`COD Reconciliation`, `Storefront Landing Pages`, `Storefront Offers`, `Storefront Reviews`, `Product Stock History`) to pair a clean visual preview with 1 value sentence and 1 clear CTA.
3. **Progressive Disclosure ("Merchant First, Engineer 1 Click Deeper"):**
   - **Customer Detail (`src/components/customers/customer-risk-card.tsx`):** Show **one clean authoritative Risk verdict** upfront (0–100 score + recommended action); tuck the secondary 0–10 signals breakdown + scale note inside a clean collapsible disclosure (`تفاصيل إشارات العميل`).
   - **AI Agents (`src/components/ai/ai-workspace-shell.tsx`):** Keep chat + quick merchant jobs prominent; keep provider diagnostics and approval/evidence history cleanly in the slide-over sheet unless an active approval is pending.
   - **Extraction Analytics (`src/components/analytics/extraction-analytics.tsx`):** Lead with a crisp merchant summary card (*"Auto-extraction success rate & estimated time saved"*), placing the technical `Gemini` / `Regex` / `ms` latency breakdown inside an expandable *"تفاصيل الأداء الفني"* disclosure.

---

## Mandatory Verification Gate on Every Wave 2 PR (Zero CI Round-Trips)

Run locally **before pushing** every single slice:
1. `bun run typecheck` (0 errors)
2. `bun run lint` (0 errors)
3. `bun run sf-audit` (passes cleanly)
4. Sandboxed `bunx vitest run` (using `bun run test:sandbox -- <tmp>` + `SF_TEST_ROOT`, `SF_DATA_DIR`, `DATABASE_URL`) covering:
   - All modified modules + new regression tests for the slice
   - `src/lib/i18n/__tests__/arabic-copy-constitution.test.ts`
   - `src/components/theme/__tests__/contrast-contract.test.ts`
   - `src/app/__tests__/surface-layering-contract.test.ts`
   - `src/components/settings/__tests__/settings-workspace-contract.test.ts`
   - `src/components/brand/__tests__/brand-assets-contract.test.ts`
5. `bun run sf-phase5-experience` (or verify `scripts/verify-phase5-experience.ts` invariants on touched files, especially `data-table.tsx` & `entity-context.tsx`).
6. Playwright visual/RTL spot-check on every touched route in **Arabic RTL (Dark & Light)** and **English LTR (Light)** confirming zero `pageerror`, zero horizontal overflow, and crisp visual hierarchy.
