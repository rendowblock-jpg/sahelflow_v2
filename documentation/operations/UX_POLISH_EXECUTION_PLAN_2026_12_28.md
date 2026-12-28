# SahelFlow — Visual, UX Craft & Arabic Polish Execution Plan (Cloud Agent Blueprint)

**Target Baseline:** `main` @ `0a692d0a2` (`1.0.0-internal.63`)  
**Audit Authority:** `documentation/operations/VISUAL_UX_ARABIC_AUDIT_2026_12_28.md` (83 Windows WebView2 screenshots + 3,495-key i18n audit)  
**Delivery Strategy:** Execute in **6 small, self-contained PR slices** merged sequentially into `main` so every PR stays clean, keeps `installed-msi` / Playwright RTL / a11y / Vitest / `sf-audit` green, and avoids merge conflicts.

---

## Non-Negotiable Design & Copy Constitution (Apply to Every Slice)

1. **Canonical Algerian Commercial Arabic Vocabulary (Zero Drift):**
   - Orders: **`طلب` / `الطلبات`** (retire `طلبية` / `طلبيات` across UI chrome).
   - Customers: **`العميل` / `العملاء`** (retire `الزبون` / `الزبائن` across UI chrome).
   - COD: **`الدفع عند الاستلام`** (never raw `COD` in Arabic headings/sidebar; use `تسوية التحصيل` or `تسوية الدفع عند الاستلام`).
   - Shipping label: **`بوليصة الشحن`** (retire `بون التوصيل`, `وصل التسليم`, raw `طباعة A6`).
   - Returns: **`المرتجعات`** (zero `الروتور` or `(Relance)` in Arabic UI).
   - Delivery modes: **`التوصيل للمنزل`** and **`التوصيل للمكتب`** (zero `ادوميسيل` / `ستوب ديسك` in UI chrome).
   - Table actions header: **`إجراءات`** everywhere.
   - Brand name: **`SahelFlow`** everywhere (never `ساهل فلو`).
   - Currency icons: **Never use `$` (`DollarSign`)** for Algerian Dinar (`دج`) — use `Banknote`, `Wallet`, or `Coins`.
2. **Zero Engineering Jargon in Merchant UI:**
   - Never expose `regex`, `Phase 3` (`المرحلة الثالثة`), `git pull`, `crontab`, `x-cron-secret`, `x-request-id`, `rate_limited`, `Webhook`, `fail-open` (`فشل مفتوح`), `sibling pages` (`الصفحات الشقيقة`), `المتغير` (for storefront product variant), or raw workspace/device IDs (`...aaaaaaaaaaa`) in merchant-facing surfaces.
3. **Strict RTL Bidi & Directional Discipline:**
   - Wrap signed currency amounts (`-143 000 دج`), percentages (`-100,0%`, `25–35%`), phone numbers (`+213...`), SKUs (`BEAU-002`), and ROAS multipliers (`16.32×`) in `<bdi dir="ltr">` (via a shared `BdiValue` primitive).
   - Back arrows point **RIGHT (`→`)** in RTL; forward/continue arrows point **LEFT (`←`)** in RTL. Never hardcode `→` in Arabic prose.
   - Technical API-key/URL inputs (`gsk_...`, `shpat_...`) carry explicit `dir="ltr"`.
4. **No Fake Controls & No Broken Assets:**
   - Every toggle label must honestly match what it executes.
   - Every SVG in `public/integrations/` must have a single clean `<svg viewBox width height>` root with no `<style>` tags.
5. **Strict Parity & Zero Test Weakening:**
   - Maintain 100% key parity across `src/lib/i18n/locales/ar.json`, `src/lib/i18n/locales/fr.json`, and `src/lib/i18n/locales/en.json`.
   - Update text assertions in existing render tests only when copy intentionally changed — never delete or weaken security/a11y/contrast/RTL assertions.

---

## Phased PR Execution Roadmap (6 Surgical Slices)

### Slice 1 — Shared Primitives, Broken Logos, Contrast & RTL Bidi Foundation (`PR 1`)
**Closes:** `UX-P0-01`, `UX-P0-02` (primitive), `UX-P0-03` (global RTL arrow utility), `UX-P0-09`, `UX-P1-02`
- **Brand SVGs (`public/integrations/youcan.svg`, `public/integrations/meta.svg`, `src/components/brand/brand-icons.tsx`):**
  - Clean single-root `<svg viewBox width="48" height="48">` for `youcan.svg` and `meta.svg`; verify all other `public/integrations/` SVGs have explicit `width`/`height`; give `BrandLogo` `<img>` `size-full object-contain`.
- **Disabled Primary Button Contrast (`src/components/ui/button.tsx`):**
  - Fix Dark-Mode disabled primary emerald button contrast (`>= 3:1` legibility in Light & Dark).
- **Shared LTR-Isolated Bidi Primitive (create `BdiValue` under `src/components/ui/`):**
  - Reusable `<bdi dir="ltr">` wrapper for signed amounts, percentages, ranges, phones, SKUs, and ROAS multipliers.
- **Global `.icon-rtl-flip` Verification (`src/app/arabic-system.css`, `src/app/globals.css`):**
  - Verify directional arrows never double-flip and back arrows point right in RTL.
- **Currency Icon Hygiene:** Replace `DollarSign` (`$`) on Algerian Dinar surfaces (`src/components/layout/sidebar.tsx`, `src/app/(dashboard)/products/page.tsx`, `src/components/accounting/accounting-view.tsx`, `src/components/accounting/cod-reconciliation-view.tsx`) with `Banknote` / `Wallet`.
- **Tests:** Add unit/render coverage for SVG brand asset dimensions, `BdiValue` LTR isolation, and Dark-Mode disabled button contrast (`src/components/theme/__tests__/contrast-contract.test.ts`).

---

### Slice 2 — Full Arabic Commercial Copy & Terminology Overhaul (`PR 2`)
**Closes:** `UX-P0-10` (copy), `UX-P0-11` (copy), `UX-P0-12` (copy), `UX-P1` Glossary Constitution
- **Sweep `src/lib/i18n/locales/ar.json` (and align stale strings in `src/lib/i18n/locales/fr.json` and `src/lib/i18n/locales/en.json`):**
  - Unify `طلبية`/`طلبيات` -> `طلب`/`الطلبات` and `الزبون`/`الزبائن` -> `العميل`/`العملاء`.
  - Unify shipping labels to `بوليصة الشحن`; replace `الروتور` -> `المرتجعات`; replace `(Relance)` -> `إعادة المتابعة`; replace `الدفع عند التوصيل` & sidebar `تسوية COD` -> `الدفع عند الاستلام` / `تسوية التحصيل`.
  - Rewrite all 30+ robotic/jargon/stale Arabic keys listed in `VISUAL_UX_ARABIC_AUDIT_2026_12_28.md` (including `auth.unlock`, `auth.securityBadge`, `returns.status.requested`, `inbox.*`, `automations.*`, `orders.*`, `storefronts.*`, `agents.*`, `aiKey.*`, `confirmationFlow.*`, `settings.*`, `reports.*`, `updater.webMode`, `deliveries.errors.stopDeskNotBookable`).
  - Fix reversed `35–25%` -> `25–35%` (isolated) and replace hardcoded `→` inside Arabic Risk copy with `←`.
- **Tests:** Add a regression guard test over `src/lib/i18n/locales/ar.json` asserting 100% key parity with `en.json`/`fr.json` and forbidding regressions (`git pull`, `المرحلة الثالثة`, `فشل مفتوح`, `الصفحات الشقيقة`, `الروتور`, `بالزاف`, `المتغير` in storefront keys).

---

### Slice 3 — Shell, Dashboard, Orders, Deliveries, Returns, Products & Customers Polish (`PR 3`)
**Closes:** `UX-P0-02` (screens), `UX-P0-03` (Command Palette), `UX-P0-05`, `UX-P0-14`, `UX-P1-01`, `UX-P1-02`, `UX-P1-03`, `UX-P1-09`, `UX-P1-10`, `UX-P2-01`, `UX-P2-02`, `UX-P2-03`, `UX-P2-07`, `UX-P2-10`, `UX-P2-12`
- **Shell & Command Palette (`src/components/layout/sidebar.tsx`, `src/components/command-palette.tsx`):**
  - Boost sidebar group chevron contrast in Dark Mode; fix RTL order row alignment (`ORD-xxxx`) in Command Palette.
- **Dashboard (`src/components/dashboard/dashboard-view.tsx`, `src/components/dashboard/attention-center.tsx`):**
  - Wrap Profit Clarity signed amounts and `-100,0%` delta in `BdiValue`; fix RTL sparkline chronological date labels (`22 ديسمبر ← 29 ديسمبر`); format `أكثر من 24 ساعة: 8` cleanly and soften the crimson progress bar.
- **Orders & Create Order Modal (`src/components/orders/orders-status-tabs-list.tsx`, `src/components/orders/orders-filter-bar.tsx`, `src/components/orders/orders-columns.tsx`, `src/components/orders/order-form-dialog.tsx`, `src/components/orders/orders-bulk-ui.tsx`):**
  - Reconcile filter tab counts (`مسودة` / `مرفوض` represented accurately); group `المخاطر` button cleanly into toolbar; add scrollable body + bottom scroll fade + Radix `<Select>` to `order-form-dialog.tsx`; fix `ابحث عن بلديتك` -> `ابحث عن بلدية العميل`.
- **Deliveries & Delivery Detail (`src/components/deliveries/deliveries-data-table.tsx`, `src/components/deliveries/delivery-row-actions.tsx`, `src/app/(dashboard)/deliveries/[id]/page.tsx`):**
  - Reconcile status filter counts; clarify `طباعة 25 بوليصة A6` and group `تصدير` with toolbar buttons; unify row actions (primary action + `⋮` overflow); use canonical amber badge for `قيد الانتظار` on Delivery Detail.
- **Returns & Return Detail (`src/components/returns/returns-data-table.tsx`, `src/app/(dashboard)/returns/[id]/page.tsx`):**
  - Replace bare `عرض` text with standard table action button; add Approve / Complete / Reject actions on Return Detail and compact the `السبب` card.
- **Products & Product Detail (`src/components/products/products-data-table.tsx`, `src/components/products/product-detail-header.tsx`):**
  - Add Category & Stock-status filters alongside search bar; replace `↘` on Low Stock KPI with alert icon; isolate SKU + date metadata in `product-detail-header.tsx` with `BdiValue`.
- **Customers & Customer Detail (`src/components/customers/customer-detail-header.tsx`, `src/components/customers/customer-risk-card.tsx`):**
  - Unify conflicting dual Risk display into one clear authoritative verdict + breakdown factors; deduplicate `Skikda · سكيكدة`.
- **Notifications & Imports (`src/app/(dashboard)/notifications/page.tsx`, `src/app/(dashboard)/imports/page.tsx`):**
  - Align `تعليم الكل كمقروء` above the notifications list column; polish Imports dropzone + add CSV template downloads.

---

### Slice 4 — Inbox, AI Agents, Risk Engine, Automations, Accounting & Analytics Polish (`PR 4`)
**Closes:** `UX-P0-03` (Inbox/Automations/Risk), `UX-P0-04`, `UX-P0-11` (Agents), `UX-P0-13`, `UX-P1-07`, `UX-P1-08`, `UX-P1-11`, `UX-P2-06`, `UX-P2-11`
- **Inbox (`src/components/inbox/inbox-thread-header.tsx`, `src/components/inbox/inbox-v3-thread.tsx`):**
  - Fix `• مفتوح ⌄` chevron alignment inside status pill in RTL; replace dashed border on disabled composer textarea with subtle solid border.
- **AI Agents (`src/components/ai/ai-workspace-shell.tsx`):**
  - Update setup banner to cover Groq (free), ChatGPT, and Gemini; include ChatGPT in the Approvals/Provider sheet; tighten vertical spacing so prompt cards fit cleanly above the fold at `1440x900`.
- **Risk Engine (`src/components/risk/risk-control-panel.tsx`, `src/components/risk/risk-seller-sections.tsx`):**
  - Reframe the 3 recommendation-only toggles honestly as Auto-Recommendations/Alerts with one concise intro banner (removing triple copy-pasted disclaimer); fix `1 منتهية` -> `1 طلب مكتمل`; clarify blacklist override indicator alongside low numeric score.
- **Automations (`src/components/automations/automation-card.tsx`, `src/components/automations/automation-builder.tsx`):**
  - Prevent dangling arrow wraps on multi-line flow chips.
- **Analytics & Extraction Analytics (`src/components/analytics/analytics-view.tsx`, `src/components/analytics/kpi-drill-down-link.tsx`, `src/components/analytics/extraction-analytics.tsx`):**
  - Remove orphaned floating `↖` arrows from KPI card headers; fix ECharts `0 دج` / `متوسط القيمة` label overlap; widen `/analytics/extraction` breadcrumb; localize `regex` / `gemini` / `none` / `ms` cells.
- **Accounting (`src/components/accounting/cod-roas-card.tsx`, `src/components/accounting/accounting-view.tsx`):**
  - Wrap `16.32×` ROAS in `BdiValue`; add concise tooltip reconciling Net Profit vs Post-Ad Net Profit.

---

### Slice 5 — All 15 Settings Tabs Polish & Cleanup (`PR 5`)
**Closes:** `UX-P0-06`, `UX-P0-10` (Security/Daily Reports/Shops/Demo/Export), `UX-P0-11` (Settings), `UX-P1-04`, `UX-P1-06`, `UX-P2-08`, `UX-P2-09`
- **Settings Modal Shell (`src/components/settings/settings-modal.tsx`, `src/components/settings/settings-workspace.tsx`, `src/app/experience-system.css`):**
  - Add bottom padding (`pb-6`) to sidebar nav so the 15th item never clips.
- **Remove Duplicate Card Headings** across `shops-panel.tsx`, `phone-reputation-panel.tsx`, `security-authority-panel.tsx`, `commerce-integrations-panel.tsx`, and `backup-restore-panel.tsx`.
- **Security (`src/components/settings/security-authority-panel.tsx`):**
  - Move raw workspace/device IDs (`...aaaaaaaaaaa`) and policy version behind an optional support disclosure so merchants see clean session & PIN controls.
- **Shops (`src/components/settings/shops-panel.tsx`):**
  - Render `<Store />` icon for `"store"` instead of literal text.
- **Daily Reports (`src/components/settings/daily-report-panel.tsx`):**
  - Remove raw `crontab` / `x-cron-secret` developer `<details>` block from merchant desktop UI; align 24h time control and phone format hint.
- **Delivery (`src/components/settings/delivery-credentials-panel.tsx`):**
  - Fix truncated RTL carrier search placeholder and tighten horizontal carrier row layout.
- **AI (`src/components/settings/ai-key-panel.tsx`):**
  - Set `dir="ltr"` on API key inputs (`gsk_...`, `AIza...`) so placeholders never reverse.
- **Demo Data (`src/components/settings/demo-data-panel.tsx`):**
  - Remove stranded floating database icon row.

---

### Slice 6 — Storefronts, Store Studio & Buyer-Facing Public Storefront Polish (`PR 6`)
**Closes:** `UX-P0-03` (Studio back arrow), `UX-P0-07`, `UX-P0-08`, `UX-P0-12`, `UX-P1-05`, `UX-P2-04`, `UX-P2-05`
- **Fix `/storefronts/new` uncaught `SyntaxError: Unexpected token '^'`** (`src/app/(dashboard)/storefronts/new/page.tsx` + `src/components/storefront/studio/storefront-studio-bootstrap.tsx`), unify preview URL (`shop.sahelflow.com/<slug>`), and normalize price formatting (`6 500 دج`).
- **Store Studio (`src/components/storefront/studio/storefront-studio.tsx`, `src/components/storefront/studio/studio-top-bar.tsx`):**
  - Fix 3-step launch strip truncation (`المنتج...`), RTL back arrow direction, single-row selected section action bar, and localized `SEO` rail label.
- **Storefronts Management (`src/components/storefront/storefront-landing-pages-manager.tsx`, `src/components/storefront/storefront-offers-manager.tsx`, `src/components/storefront/storefront-card.tsx`, `src/components/storefront/storefront-mini-preview.tsx`):**
  - Align CTA placement across sibling tabs and stop `• منشور` badge overlap on preview cards.
- **Public Storefront (`src/components/storefront/storefront-product-grid.tsx`, `src/components/storefront/storefront-language-switcher.tsx`, `src/components/storefront/storefront-parts.tsx`, `control-plane/storefront/web/`):**
  - Replace `المتغير` -> `الخيار`, `دعم البائع` -> `خدمة الزبائن`, mobile `عربية` -> `AR`/`العربية` consistently, deduplicate footer `SahelFlow` repetition, and polish variant selection UX (avoid low-contrast disabled CTA on `—`).
  - If `control-plane/storefront/web/` changes, rebuild static assets via `bun scripts/storefront-public-build.ts` and keep edge gzip budgets green.

---

## Mandatory Local Gates Before Pushing Every Slice PR

1. `bun run typecheck` (0 errors)
2. `bun run lint` (0 errors)
3. `bun run sf-audit` (passes cleanly)
4. Sandboxed `bunx vitest run` on all touched domains + i18n parity + contrast/surface-layering/RTL contracts (`bun run test:sandbox -- <tmp>` + `SF_TEST_ROOT`, `SF_DATA_DIR`, `DATABASE_URL`).
5. Visual/Playwright verification on affected routes confirming zero console/page errors, zero horizontal overflow, zero clipped labels, and clean Light + Dark Arabic RTL rendering.
