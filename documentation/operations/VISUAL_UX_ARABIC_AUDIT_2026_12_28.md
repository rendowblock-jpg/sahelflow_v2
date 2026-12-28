# SahelFlow — Pixel-by-Pixel Visual, UX Craft & Arabic Copy Audit (`1.0.0-internal.63`)

**Audit Date:** 2026-12-28  
**Audited Build:** `main` @ `0a692d0a2` (`1.0.0-internal.63` / MSI `1.0.0.63`)  
**Methodology:**
1. Launched an isolated `Internal.63` sandbox seeded with Algerian COD data (`scripts/seed-rich.ts`) — zero live user data touched.
2. Captured **83 Microsoft Edge Chromium (Windows WebView2 engine) screenshots** across every Desktop route, all 15 Settings tabs, modals, bulk bars, sub-tabs, Store Studio (Light & Dark), Command Palette, and Public Storefront (Desktop `1440x900` + Mobile `390x844`) in **Arabic RTL (Dark & Light)** and **English LTR (Light)**.
3. Visually inspected screenshots pixel-by-pixel alongside a programmatic scan of all **3,495 keys** in `src/lib/i18n/locales/ar.json`, `src/lib/i18n/locales/fr.json`, and `src/lib/i18n/locales/en.json`.

---

## Executive Diagnosis

Structurally, SahelFlow `Internal.63` is strong, and **English LTR Light mode** already reads cohesively. The perceived roughness across corners comes from **five systemic root causes** visible in the rendered pixels:

1. **Terminology Schizophrenia in Arabic (`src/lib/i18n/locales/ar.json`):** The exact same seller concepts switch words mid-screen — `الطلبيات` (92x) vs `الطلبات` (219x); `الزبائن` (47x) vs `العملاء` (95x); shipping labels called `بون التوصيل`, `وصل التسليم`, and `طباعة A6`; COD called `الدفع عند الاستلام`, `الدفع عند التوصيل`, and raw `COD`; returns called `المرتجعات` and French-phonetic `الروتور`.
2. **Literal Machine-Translation & Developer Jargon Leaks (81+ keys):** Internal milestones and engineering jargon surface straight in merchant UI: `"للسلامة في المرحلة الثالثة"`, `"عمليات الـ Webhook الفاشلة"`, `"وضع regex فقط"`, `"فشل مفتوح"` (fail-open), `"الصفحات الشقيقة"` (sibling pages), `"على المحك"` (at stake), `"المتغير"` (product variant), `"التحديثات عبر git pull"`, raw `crontab` / `x-cron-secret`, raw workspace/device IDs (`...aaaaaaaaaaa`), and broken Darija `"العنوان بالزاف"`.
3. **Broken RTL Geometry, Bidi Numbers & Directional Arrows:** Minus signs render between numbers and `دج` (`143 000- دج`, `100,0%-`); sparkline date ranges read backwards (`29 ديسمبر → 22 ديسمبر`); Risk pill arrows point backwards (`→`); percentage range reverses (`35–25%`); Product Detail metadata garbles (`رمز المنتج: 28 · Beauté · BEAU-002 ديسمبر 2026`); Command Palette order rows shove `ORD-0001` to the far left; Store Studio back arrows point left; Groq placeholder reverses to `..._gsk`.
4. **Visible Broken / Leftover / Misleading UI Elements:**
   - **Blank solid white squares** where YouCan and Meta Pixel logos should render (`public/integrations/youcan.svg` nested SVG, `public/integrations/meta.svg` missing `width`/`height`).
   - **Three no-op green toggles** in Risk Control (`src/components/risk/risk-control-panel.tsx`) whose copy literally repeats three times that they do not execute the action named in their title.
   - **Conflicting dual risk scores** on Customer Detail (`0 مخاطرة منخفضة` green header badge vs `43/100 متوسط — اتصل قبل الشحن` amber bar directly underneath).
   - **Settings modal sidebar clipping** its 15th item (`التصدير وإعادة التعيين` / `Export & reset`) flush against the bottom modal border, plus duplicate card headings and stale descriptions.
   - **Low-contrast disabled primary buttons** in Dark Mode (dark text on muted dark emerald).
5. **Cross-Page Component & Action Inconsistency:** Every entity table uses a different actions column header (`إجراء` / `الإجراء` / `إجراءات`) and row-action style; sibling Storefront tabs put primary CTAs in opposite places; floating orphaned `↖` arrows sit inside Analytics KPI cards; `$` (`DollarSign`) icons appear on Algerian Dinar (`دج`) surfaces.

---

## Severity Matrix Summary

| Severity | Count | Scope |
|---|---|---|
| **UX-P0 (Broken / Misleading / High-Impact Visuals & Copy)** | **14** | Blank white logos, misleading Risk toggles, garbled RTL numbers/arrows/SKUs, `/storefronts/new` client `SyntaxError`, clipped Settings sidebar & Studio step, dev jargon (`git pull`, `Phase 3`, `crontab`, `regex`, raw IDs) |
| **UX-P1 (Systemic Arabic Copy Overhaul & Cross-App Consistency)** | **19** | Canonical Arabic glossary unification (`الطلبات` / `العملاء` / `بوليصة الشحن` / `المرتجعات`), 80+ Arabic copy rewrites, unified Table/Header/Action/Badge/CTA patterns, Dark-mode disabled button contrast, Public Storefront buyer copy |
| **UX-P2 (Craft Polish, Micro-Layouts & Empty States)** | **12** | Imports dropzone polish, Return Detail missing status actions, Storefronts card micro-preview polish, Notifications CTA alignment, Create Order modal scroll cue, Analytics chart label overlap, Delivery carrier card spacing |

---

## Part A — UX-P0 Findings

### UX-P0-01 · Blank Solid White Squares for YouCan & Meta Logos
- **Observed on:** Settings -> Commerce Channels (`src/components/settings/commerce-integrations-panel.tsx`) and Meta Pixel (`src/components/settings/meta-pixel-panel.tsx`).
- **Root cause:**
  - `public/integrations/meta.svg` has `viewBox="0 0 24 24"` with no `width` or `height` attributes; inside `src/components/brand/brand-icons.tsx`, `<img>` renders at `0x0` inside the white tile.
  - `public/integrations/youcan.svg` wraps a nested `<svg>` + `<style>` tag without an outer `viewBox`, collapsing to blank white in Chromium `<img>`.
- **Fix:** Normalize every SVG in `public/integrations/` to clean single-root `<svg viewBox="..." width="48" height="48">` with zero `<style>` tags, and ensure `BrandLogo` sets explicit `size-full object-contain` on the `<img>`.

### UX-P0-02 · RTL Negative Numbers, Percentages, Ranges & Metadata Garbling
- **Observed on:**
  - Dashboard Profit Clarity (`src/components/dashboard/dashboard-view.tsx`): `-143 000 دج` renders as `143 000- دج`; `-12 000 دج` as `12 000- دج`; `-130 200 دج` as `130 200- دج`; `-100,0%` as `100,0%-`.
  - Dashboard Sparklines (`src/components/dashboard/dashboard-view.tsx`): `29 ديسمبر → 22 ديسمبر` reads backwards in RTL.
  - Confirmation Queue subtitle (`src/lib/i18n/locales/ar.json`): `35–25%` reverses `25–35%`.
  - Product Detail header (`src/components/products/product-detail-header.tsx`): `رمز المنتج: 28 · Beauté · BEAU-002 ديسمبر 2026` scrambles SKU, category, and date.
  - Accounting ROAS (`src/components/accounting/cod-roas-card.tsx`): `×16.32` places multiplier inconsistently.
  - Login support phone (`src/app/login/page.tsx`): `+213 791 99 91 57` loses LTR isolation.
  - Settings -> AI Groq input (`src/components/settings/ai-key-panel.tsx`) & Delivery carrier search (`src/components/settings/delivery-credentials-panel.tsx`): placeholders render as `..._gsk` and `...ex, NOEST, DHD) ابحث`.
- **Fix:** Introduce a shared LTR-isolated `<BdiValue>` primitive for signed amounts, percentages, ranges, phones, SKUs, and multipliers; add explicit `dir="ltr"` to technical API-key inputs and fix RTL chronological ordering on sparkline labels.

### UX-P0-03 · Broken RTL Directional Arrows & Alignment Bugs
- **Observed on:**
  - Risk Overview pills (`src/components/risk/risk-seller-sections.tsx`, `src/lib/i18n/locales/ar.json`): hardcoded `→` points right (backwards in RTL) inside Arabic factor pills.
  - Store Studio top bar (`src/components/storefront/studio/studio-top-bar.tsx`) & New Storefront wizard (`src/components/storefront/studio/storefront-studio-bootstrap.tsx`): back arrow points left (`←`), matching the forward continue button (`متابعة ←`).
  - Inbox Thread Header (`src/components/inbox/inbox-thread-header.tsx`): dropdown chevron `⌄` floats outside the `• مفتوح` status pill border in both Light and Dark RTL.
  - Command Palette (`src/components/command-palette.tsx`): order search rows (`ORD-0001`) leave a wide empty gap between `#` on the right and `ORD-0001` pushed to the far left next to `طلب`.
  - Automations card (`src/components/automations/automation-card.tsx`): wrapping flow chips onto 2 lines leaves a dangling arrow `←` at the end of line 1.
- **Fix:** Audit `.icon-rtl-flip` (`src/app/arabic-system.css`, `src/app/globals.css`) so back arrows point right (`→`) in RTL and forward arrows point left (`←`); replace hardcoded `→` in Arabic copy with `←`; fix flex containers in Inbox thread header, Command Palette, and Automation Card.

### UX-P0-04 · Three Misleading "Auto-Action" Toggles in Risk Control
- **Observed on:** Risk -> Control (`src/components/risk/risk-control-panel.tsx`).
- **Defect:** Three switches (`تأكيد تلقائي للطلبات منخفضة المخاطر`, `وضع الطلبات الحرجة في الانتظار`, `تمييز تلقائي لعملاء القائمة السوداء`) all repeat the identical disclaimer (`risk.control.recommendationOnlyNote`): *"حاليًا هذا الخيار يكتب توصية على الطلب فقط. لا يؤكّد أي طلب ولا يضعه في الانتظار ولا يمنعه من تلقاء نفسه."*
- **Fix:** Honestly reframe the section as **التوصيات والتنبيهات التلقائية** (Auto-Recommendations) with one concise intro banner and accurate toggle labels (`اقتراح التأكيد السريع للطلبات الآمنة`, `تنبيه قبل الشحن للطلبات الحرجة`, `تحذير فوري لعملاء القائمة السوداء`), removing the triple-repeated disclaimer.

### UX-P0-05 · Conflicting Dual Risk Scores on Customer Detail
- **Observed on:** `/customers/[id]` (`src/components/customers/customer-detail-header.tsx`, `src/components/customers/customer-risk-card.tsx`).
- **Defect:** Header shows green `⚠ مخاطرة منخفضة · 0`, while the Risk card right below shows amber `محرك مخاطر الطلبيات: 43 / 100 • متوسط — اتصل قبل الشحن` beside green `درجة إشارات العميل: 0 / 10 • مخاطرة منخفضة` with an apologetic footnote explaining the contradiction.
- **Fix:** Present one authoritative primary customer risk verdict (0–100 Risk Engine score + recommended action) and demote raw signal count to secondary breakdown factors so header and card never contradict each other.

### UX-P0-06 · Settings Modal Sidebar Clips Bottom Item
- **Observed on:** `/settings` in Arabic RTL and English LTR, Light & Dark (`src/components/settings/settings-modal.tsx`, `src/components/settings/settings-workspace.tsx`, `src/app/experience-system.css`).
- **Defect:** The 15th nav item (`التصدير وإعادة التعيين` / `Export & reset`) sits flush against / clipped by the bottom edge of the modal with zero bottom scroll padding.
- **Fix:** Add clean bottom padding (`pb-6`) to the Settings sidebar scroll container and verify smooth vertical scrolling across `768px`–`900px` heights.

### UX-P0-07 · Store Studio Quick Launch Strip Truncates `المنتجات` to `المنتج...`
- **Observed on:** `/storefronts/[id]/studio` (`src/components/storefront/studio/storefront-studio.tsx`).
- **Defect:** In the 260px sidebar, the 3-step launch strip (`إطلاق سريع لمتجرك (3 خطوات)`) clips the middle pill mid-word (`✓ المنتج...`).
- **Fix:** Tighten pill padding/typography or lay out as a clean compact 3-item strip with zero mid-word ellipsis truncation in AR/FR/EN.

### UX-P0-08 · Client-Side `SyntaxError: Unexpected token '^'` on `/storefronts/new`
- **Observed on:** Playwright `pageerror` capture during `/storefronts/new` load (`src/app/(dashboard)/storefronts/new/page.tsx`).
- **Fix:** Trace and eliminate the uncaught client-side `SyntaxError` and add a regression check verifying zero `pageerror` events on `/storefronts/new`.

### UX-P0-09 · Severe Dark-Mode Low Contrast on Disabled Primary Buttons
- **Observed on:** Profile (`حفظ التغييرات`), Phone Reputation (`+ إضافة`), Settings AI (`اختبار وحفظ`), Automations Builder (`إنشاء الأتمتة`), Store Studio (`نشر`).
- **Defect:** Disabled primary emerald buttons render dark charcoal text on muted dark green (`src/components/ui/button.tsx`), failing comfortable legibility in Dark Mode.
- **Fix:** Standardize disabled primary button tokens in `src/components/ui/button.tsx` for >= 3:1 contrast in both Light and Dark themes.

### UX-P0-10 · Internal Engineering Jargon & Dead Dev Instructions in Merchant UI
- **Observed across screenshots & `src/lib/i18n/locales/ar.json`:**
  1. `agents.autoSendDisabledDesc`: `"للسلامة في المرحلة الثالثة..."` (internal milestone leak).
  2. `reports.cronHelp` / `src/components/settings/daily-report-panel.tsx`: exposes raw `crontab`, `POST /api/reports/daily`, and `x-cron-secret: $CRON_SECRET`.
  3. `updater.webMode`: `"وضع الويب — التحديثات عبر git pull"`.
  4. `src/components/settings/security-authority-panel.tsx`: exposes raw `ID: ...aaaaaaaaaaa`, `ID: ...d71da20bbb3f`, and `إصدار سياسة الصلاحيات: 1`.
  5. `src/components/analytics/extraction-analytics.tsx`: displays raw `regex`, `gemini`, `none`, `ms`, and `(تقدير من النموذج نفسه)` in table cells.
  6. `aiKey.*`: repeatedly references `"وضع regex فقط"` and `"المستخرِج العادي (regex)"`.
  7. `agents.deadLetters`: `"عمليات الـ Webhook الفاشلة"`.
  8. `automations.editor.destructiveWarning`: exposes literal `'rate_limited'`.
  9. `error.invalidRequestId`: exposes HTTP header `x-request-id`.
  10. `src/components/settings/demo-data-panel.tsx`: `"القصة الرئيسية والسياق السنوي"`.
  11. `src/components/settings/danger-zone-panel.tsx`: legalistic RBAC dump under `تصدير الطلبات`.
  12. `src/components/settings/shops-panel.tsx`: renders raw string `"store"` next to `Ma Boutique` instead of a `<Store />` icon.

### UX-P0-11 · Stale / Contradictory Copy Left Behind After `Internal.62`
- **Observed on:**
  1. AI Agents Home (`src/components/ai/ai-workspace-shell.tsx`): still hardcodes `"اربط Gemini لبدء العمل مع الوكيل"` despite Groq (free) + ChatGPT + Gemini support.
  2. Agents Approvals Sheet: lists only `Gemini` and `Groq`, omitting `ChatGPT`.
  3. Settings -> AI header subtitle (`src/components/settings/settings-pages.tsx`): still says `"مفتاح Gemini والموافقة على الخصوصية..."` right above the Groq-first card.
  4. Settings -> Channels subtitle: still says `"تُدار مفاتيح التوصيل والذكاء الاصطناعي في أقسامها أدناه"` (leftover from old single-page Settings).
  5. Settings -> `Meta Pixel` tab title (`src/components/settings/settings-pages.tsx`, `src/components/settings/ad-capi-and-shield-panels.tsx`): named raw English `Meta Pixel` even though it houses Meta CAPI + TikTok Ads + Snapchat Ads.
  6. `settings.integrationsNote`: still claims Meta API/OAuth is planned for a future release.
  7. `deliveries.errors.stopDeskNotBookable`: claims Stop-Desk orders cannot be booked by SahelFlow — align copy with actual carrier center-booking behavior.

### UX-P0-12 · Buyer-Facing Public Storefront Arabic Copy & Raw `<select>`
- **Observed on:** `/storefront/[slug]` Desktop & Mobile (`src/components/storefront/storefront-product-grid.tsx`, `src/components/storefront/storefront-language-switcher.tsx`, `src/components/storefront/storefront-parts.tsx`, `control-plane/storefront/web/`).
- **Defects:**
  1. Variant label reads **`المتغير`** ("The Mathematical Variable") instead of **`الخيار`**.
  2. Trust strip reads **`دعم البائع`** instead of **`خدمة الزبائن`**.
  3. Mobile language pill reads **`عربية`** (missing `ال`), inconsistent with Studio's `AR`.
  4. Footer repeats `SahelFlow · SahelFlow Demo Store` directly above `مدعوم من SahelFlow`.
  5. Unstyled native `<select>` defaults to `—`, leaving `+ أضف إلى السلة` disabled in low-contrast pale blue until interacted with.

### UX-P0-13 · Analytics KPI Cards Show Orphaned Floating `↖` Arrows
- **Observed on:** `/analytics` (`src/components/analytics/analytics-view.tsx`, `src/components/analytics/kpi-drill-down-link.tsx`).
- **Defect:** Stray `↖` arrows float disconnected inside every KPI card header.
- **Fix:** Remove floating arrows from static headers or move drill-down affordances to clean hover-labeled footer links.

### UX-P0-14 · Create Order Modal Clips Bottom Fields Without Scroll Cue
- **Observed on:** `/orders` -> `+ طلبية جديدة` (`src/components/orders/order-form-dialog.tsx`).
- **Defects:** `الهاتف` and `تكلفة التوصيل (دج)` are visually cut off right above the sticky footer; label reads `ابحث عن بلديتك` (seller's commune instead of customer's); uses 2 unstyled native `<select>` controls.

---

## Part B — UX-P1 Findings (Arabic Terminology Constitution & Cross-Screen Consistency)

### 1. Canonical Algerian Commercial Arabic Glossary (Enforce Across All 3,495 Keys)

| Concept | Inconsistent Variants Found | **Canonical Arabic Term** |
|---|---|---|
| Order / Orders | `طلبية` (92x) vs `طلب` (219x) | **`طلب` / `الطلبات`** |
| Customer / Customers | `الزبون` (47x) vs `العميل` (95x) | **`العميل` / `العملاء`** |
| COD | `الدفع عند الاستلام`, `الدفع عند التوصيل`, raw `COD` | **`الدفع عند الاستلام`** (`تسوية التحصيل` in sidebar) |
| Shipping Label / Bordereau | `بون التوصيل`, `وصل التسليم`, `طباعة A6` | **`بوليصة الشحن`** (`بوليصة الشحن (A6)`) |
| Return / Returns | `المرتجعات`, `الروتور` | **`المرتجعات`** (zero `الروتور` / `(Relance)`) |
| Delivery Modes | `ستوب ديسك`, `ادوميسيل`, `Stop desk` | **`التوصيل للمنزل`** / **`التوصيل للمكتب`** |
| Return Status: Requested | `مطلوب` | **`طلب جديد`** (or `قيد المراجعة`) |
| Inbox Filter: Mine | `لي` | **`محادثاتي`** |
| Inbox Footer: Loaded | `المحمّل: 10` | **`10 محادثات`** |
| Automations Tab: Mine | `أتمتتي` | **`قواعدي`** |
| Risk Control Tab | `تحكم` | **`إعدادات الحماية`** |
| Settings Group: Connections | `الاتصالات` | **`الربط والتكاملات`** |
| Settings Tab: Ad Tracking | `Meta Pixel` | **`البكسل والتتبع الإعلاني`** |
| Storefront Variant | `المتغير` | **`الخيار`** |
| Storefront Sibling Pages | `الصفحات الشقيقة` | **`صفحات بديلة للمقارنة`** |
| Abandoned Carts | `0 دج على المحك` | **`0 دج في سلال متروكة`** |
| Fail-Open | `(فشل مفتوح)` | **`(لا يعطّل الطلبات عند توقف الخدمة)`** |
| Order Stepper: Packed | `مجهّزة` (feminine) | **`مجهّز`** (consistent masculine with `طلب`) |
| Order CTA: Mark Pending | `وضع علامة قيد الانتظار` | **`نقل إلى قيد الانتظار`** |
| Orders Risk Column | `الدرجة` | **`المخاطرة`** |
| Save Configuration | `حفظ التكوين` | **`حفظ الإعدادات`** |
| Login Submit Button | `فتح` | **`تسجيل الدخول`** |
| Currency Icon | `$` (`DollarSign`) on `دج` surfaces | `Banknote` / `Wallet` / `Coins` |
| Brand Name | `ساهل فلو` vs `SahelFlow` | **`SahelFlow`** everywhere |
| Confirmation Flow Darija | `"العنوان بالزاف"`, `"ادوميسيل ولا ستوب ديسك؟"`, `"انولي"` | Crisp commercial Arabic |
| Table Actions Header | `إجراء` / `الإجراء` / `إجراءات` | **`إجراءات`** everywhere |

### 2. Cross-Screen Consistency Defects (UX-P1)
- **UX-P1-01 · Table Action Columns Unification:** Standardize `src/components/orders/orders-columns.tsx`, `src/components/orders/confirmation-queue-table.tsx`, `src/components/deliveries/delivery-row-actions.tsx`, `src/components/returns/returns-data-table.tsx`, `src/components/products/product-row-actions.tsx`, and `src/components/customers/customers-data-table.tsx` to one header (`إجراءات`), uniform button geometry (`size-8`), and clean primary + overflow menu pattern (no bare `عرض` text link in Returns or ragged 2-vs-4 icons in Deliveries).
- **UX-P1-02 · Status Badge Color Authority:** Delivery Detail (`src/app/(dashboard)/deliveries/[id]/page.tsx`) shows `قيد الانتظار` in green while `src/components/deliveries/delivery-status-badge.tsx` uses amber. Enforce one canonical semantic badge map.
- **UX-P1-03 · Orders & Deliveries Filter Pill Completeness:** Orders (`src/components/orders/orders-status-tabs-list.tsx`) shows `الكل 55` while sub-pills sum to `49` (missing `مسودة` & `مرفوض`); Deliveries (`src/components/deliveries/deliveries-data-table.tsx`) shows `الكل 40` while sub-pills sum to `31`. Reconcile counts cleanly.
- **UX-P1-04 · Duplicate Headings in Settings Tabs:** Remove redundant inner card headers duplicating the modal header across `shops-panel.tsx`, `phone-reputation-panel.tsx`, `security-authority-panel.tsx`, `commerce-integrations-panel.tsx`, and `backup-restore-panel.tsx`.
- **UX-P1-05 · Storefronts Sub-Tab CTA Placement:** Standardize primary CTA placement at top-left across `src/components/storefront/storefront-landing-pages-manager.tsx` and `src/components/storefront/storefront-offers-manager.tsx`.
- **UX-P1-06 · Daily Reports 24h Time & Phone Hint:** Fix `(صيغة 24 ساعة)` vs `09:00 AM` and local vs international phone format hint in `src/components/settings/daily-report-panel.tsx`.
- **UX-P1-07 · Breadcrumb Premature Truncation:** Widen breadcrumb max-width on `/analytics/extraction` (`src/components/analytics/extraction-analytics.tsx`).
- **UX-P1-08 · Accounting Net Profit vs Post-Ad Profit Clarity:** Add a concise formula tooltip reconciling `صافي الربح` vs `الربح الصافي بعد الإعلانات` in `src/components/accounting/cod-roas-card.tsx`.
- **UX-P1-09 · Customer Detail Duplicate Wilaya:** Deduplicate `Skikda · سكيكدة` in `src/components/customers/customer-detail-header.tsx`.
- **UX-P1-10 · Deliveries Batch Print & Export Toolbar:** Clarify `طباعة (25) A6` -> `طباعة 25 بوليصة A6` and group `تصدير` cleanly with toolbar actions.
- **UX-P1-11 · Agents Welcome Screen Viewport Fit:** Tighten vertical spacing in `src/components/ai/ai-workspace-shell.tsx` so prompt cards fit cleanly above the fold at `1440x900`, and replace stiff translated prompt subtitles.

---

## Part C — UX-P2 Findings (Craft Polish & Finishing Touches)

- **UX-P2-01 · Return Detail Missing Actions:** Add Approve / Complete / Reject actions on `src/app/(dashboard)/returns/[id]/page.tsx` and compact the oversized `السبب` card.
- **UX-P2-02 · Imports Dropzone Polish:** Elevate `src/app/(dashboard)/imports/page.tsx` dropzone styling, rename `تحليل` -> `معاينة الملف`, unify `الطلبات` wording, and add CSV template download links.
- **UX-P2-03 · Notifications CTA Alignment:** Align `تعليم الكل كمقروء` directly above the notifications feed column on `src/app/(dashboard)/notifications/page.tsx`.
- **UX-P2-04 · Storefront Card Micro-Preview:** Prevent the `• منشور` pill from overlapping the preview header in `src/components/storefront/storefront-card.tsx` and `src/components/storefront/storefront-mini-preview.tsx`.
- **UX-P2-05 · Store Studio Action Row & URL Consistency:** Put selected section actions on one compact aligned row in `src/components/storefront/studio/storefront-studio.tsx`, localize `SEO` rail label, and use `shop.sahelflow.com/<slug>` consistently.
- **UX-P2-06 · Analytics Chart Floating Labels:** Fix `0 دج` and `متوسط القيمة` ECharts label overlap in `src/components/analytics/analytics-view.tsx`; normalize `7 أيام | 30 يومًا | 90 يومًا`.
- **UX-P2-07 · Products Search Toolbar & Low Stock Card:** Add Category & Stock-status filters in `src/components/products/products-data-table.tsx` and replace `↘ يحتاج إعادة تخزين` with a clean warning icon.
- **UX-P2-08 · Settings Delivery Carrier Cards:** Tighten horizontal layout in `src/components/settings/delivery-credentials-panel.tsx` and fix truncated RTL carrier search placeholder.
- **UX-P2-09 · Settings Demo Data Icon Row:** Remove the stranded floating database icon row in `src/components/settings/demo-data-panel.tsx`.
- **UX-P2-10 · Dashboard Urgent Confirmation Strip:** Format `• أكثر من 24 ساعة: 8` cleanly and soften the 100%-width solid red bar in `src/components/dashboard/attention-center.tsx`.
- **UX-P2-11 · Inbox Disabled Composer:** Replace dashed border on disabled textarea with clean subtle solid border in `src/components/inbox/inbox-v3-thread.tsx`.
- **UX-P2-12 · Sidebar Section Chevrons:** Boost dark-mode legibility of collapsible group chevrons in `src/components/layout/sidebar.tsx`.
