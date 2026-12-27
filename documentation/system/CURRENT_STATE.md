# SahelFlow — Current State

> **Status:** Authoritative current snapshot (recreated 2026-12-27): what has shipped, what the Founder has installed and observed, what is deliberately not claimed, and what remains open before public launch.
> **Not here:** live open pull requests, live `main` tip, or mutable CI run lists. Those are read from GitHub (`../../AGENTS.md`, "Live facts are read, not remembered").

This document distinguishes protected source, automated CI evidence, signed publication, Founder-installed judgment, live-provider certification, customer-online readiness, Beta, and Stable. A lower evidence level never claims a higher one. Published is not installed.

## 1. Release channels & current shipped frontier

- **Windows Desktop (`internal` channel):** Signed Windows builds are published on the `internal` channel under the FD-066 / FD-088 customer-online licensing authority (`sahelflow.com`, trial hosts `license.sahelflow.com` and `activate.sahelflow.com`, offline-signed permanent licenses). The current published desktop frontier is **Internal.62** (`1.0.0-internal.62` / MSI `1.0.0.62`, published 2026-12-27, signed run `52039783209`, assets: `latest.json`, `SahelFlow-Setup.exe`, MSI, `.sig`).
- **Native Android Companion (`mobile/`):** Standalone native Android APK (`SahelFlow Mobile v1.0.0`, tag `sahelflow-mobile-v1.0.0`, published 2026-12-27, run `52048694576`, assets: `SahelFlow-Mobile-v1.0.0.apk`, `.sha256`, `latest-android.json`). Built in an isolated Expo SDK 53 / React Native pipeline (`.github/workflows/mobile-ci.yml`, `.github/workflows/mobile-release.yml`) completely separated from desktop workflows (FD-094).
- **Channel status:** Neither Desktop nor Mobile is Beta or Stable yet. SahelFlow is not yet a commercially certified Stable release.
- **Long-running issues:** `#164` (Phase 0–9 execution epic), `#230` (Algerian-network installed trial), `#306` (real-phone WhatsApp installed/provider certification; logout is the LAST row), `#316` and `#317` (notification and WhatsApp parity; source complete, installed and real-phone evidence still owed). `#221` and `#226` are closed (their budgets remain regression criteria).

## 2. Major capabilities shipped in the Internal.53–62 + Mobile v1.0.0 cycle

All items below are merged into protected `main`, passed full required CI gates, and published in signed internal releases (full per-release breakdown is in `../../CHANGELOG.md`):

- **Desktop Foundations & Market Breaker (Internal.53–55, FD-089):** Fixed HiDPI startup/splash sizing on Windows, owner license activation/transfer UX, automatic privacy-safe error telemetry, installer size reduction (~95 MB), security hardening, smart Algerian order import, net-profit clarity, keyboard-first Confirmation Queue, and a 4-wave AAA UI/UX overhaul.
- **Atmospheric Themes, Windows Tray & UX Polish (Internal.56–57, FD-090):** Replaced flat themes with atmospheric multi-layer Light & Dark modes and **7 color themes** (`Sahel`, `Atlas`, `Oasis`, `Dune`, `Sky`, `Ruby`, `Slate`); promoted KPI StatCards to top of Dashboard and unified Orders StatCards; removed the Normal/Compressed table density toggle in favor of auto-optimized tables; updated the built-in yearly Algerian e-commerce demo dataset; added **Windows close-to-system-tray residency** (`src-tauri/src/tray.rs`) and **native Windows desktop push notifications**; fixed AI Agent tone (understands Algerian Darija, responds in professional Arabic) and live provider/model badge; fixed notification deletion persistence; restructured sidebar (scrollable nav groups, Collapse button in top-left logo header, Settings pinned to bottom); fixed dynamic top-bar seller profile badge; bounded Settings → Security sessions list.
- **2026 Algerian Market Dominance Engine (Internal.60, FD-091):**
  - **Couriers & Logistics:** Yalidine/Guepex/Yalitec/Easy&Speed presets with live `/centers/` Stop-Desk sync, 32 EcoTrack/NOEST presets, 69-wilaya ZR Express v2 (`01`–`69` administrative reform fallback), Smart Carrier Comparator (`src/lib/integrations/delivery/comparator.ts`), and 100×150mm A6 Code128B batch bordereaux PDF printing (`src/lib/delivery/batch-a6-labels.ts`).
  - **Dual-Mode WhatsApp:** Official Meta WhatsApp Cloud API BYOK (`src/lib/whatsapp/cloud-api-client.ts`) alongside Baileys personal WhatsApp with Anti-Ban Guard (`src/lib/whatsapp/anti-ban-cadence.ts`) — eliminating the Registre de Commerce blocker for solo sellers/developers.
  - **AI, Attribution & Anti-Return:** Darija Vocal-to-Order AI + Groq Vision fallback; Meta, TikTok v1.3, and Snapchat v3 server-side CAPI (`src/lib/marketing/ad-capi.ts`); True CPDO & Net Profit After Ad Spend / ROAS (`src/lib/accounting/ad-roas.ts`); SahelShield zero-PII refuser network + Return-Killer playbooks.
- **Zero-Friction Algerian Seller OS (Internal.61, FD-092):** Decluttered Settings with searchable 36+ courier picker + collapsed Advanced disclosures, 2-mode WhatsApp panel, plain-language Ad Tracking & SahelShield, in-flow Smart Shipment Box, 1-click Batch A6 Print, Inbox Darija Vocal-to-Order action, Confirmation Queue Return-Killer Relance strip, Accounting True CPDO/ROAS card, 1-click Risk Engine protection presets, 1-click Automations COD playbooks, 3-step Store Studio launch strip, and WCAG dark-mode contrast fixes.
- **Six Couture Storefront Styles & Full-Canvas Store Studio (Internal.58–59, Internal.62, FD-093):** Exact-parity Cloudflare Edge Worker preview inside isolated Studio `<iframe>` (`POST /api/storefront/preview`) with 60fps `sf-studio:live-patch` over `postMessage`, smart-docked full-canvas Inspector (`2xl` permanent dock, floating drawer on `< 1536px`), and **6 agency-grade Couture styles** (`Noir`, `Bloom`, `Lumen`, `Atelier`, `Pulse`, `Souk`) rebuilt under strict edge size budgets (`shop.css` < 10 KB gzip, `shop.js` < 9.1 KB gzip) with live Chromium visual verification before merge.
- **Standalone Native Android Companion (`SahelFlow Mobile v1.0.0`, FD-094):** Native Android APK (`mobile/`) replacing the legacy `control-plane/pwa/` UI concept, shipping Interactive Demo Mode, hardware-backed `@noble/curves` Ed25519/X25519/AES-256-GCM E2EE + Android Keystore + Biometrics, local SQLite mirror, native camera QR Pairing & Return Barcode Scanner, and the **Autonomous PC-Off Revenue Engine** (direct storefront pull, direct Algerian courier dispatch + idempotent `command.deliveries.record_direct` reconciliation, A6 PDF bordereau, direct Meta Cloud API / `wa.me`, and Darija AI).

## 3. Founder-installed record

Only the Founder can report installed observations. Nothing in an FRC ledger converts until an installed observation explicitly names the rows.

- **Early baseline:** Internal.24 accepted for retained visual gate (`#221`, 2026-08-25). Subsequent in-place installs recorded through Internal.51 (2026-11-05).
- **2026-12-23 to 2026-12-27 Founder review cycle:**
  - Owner license activation resolved and verified on the Founder's Windows PC (startup sizing fixed).
  - **Internal.56** installed and inspected across multiple pages; Founder provided targeted screenshots and directives covering PIN lock/map animation, top-bar profile badge, waiting-list table layout, retiring Normal/Compressed table toggles, Inbox scroll/composer/delete affordance, AI Agent Arabic tone & live provider badge, notification delete persistence, sidebar layout, Sky/Ruby/Slate themes, Windows tray residency + native push, and Store Studio quality (driving Internal.57–59).
  - **Internal.58 / Internal.59** installed and inspected in Store Studio; Founder reviewed the 5→6 curated style set, provided a niche luxury reference benchmark, and flagged Orders StatCards consistency + top-bar owner name binding (resolved in Internal.59 and Internal.62).
  - **Internal.60** installed and reviewed for Algerian seller usability; Founder directed the Zero-Friction Seller OS decluttering pass (shipped in Internal.61) and final couture rebuild of the 6 storefront styles + full-canvas Studio (shipped in Internal.62).
  - **Internal.62** and **SahelFlow Mobile v1.0.0** are published on GitHub Releases (2026-12-27); formal Founder installed-campaign sign-off and FRC row conversion on them are still pending.

## 4. First Revenue Certification (FD-045)

The commercial goal is fast, honest first revenue without lowering correctness, privacy, provider, or launch evidence. The exact order and gates are in `ROADMAP.md`.

| Package | Proven so far and what is owed |
|---|---|
| FRC-1 WhatsApp installed/provider proof (`#306`) | Dual-mode WhatsApp (Meta Cloud API BYOK + Baileys Anti-Ban Guard) and durable inbox are source-complete and published; Internal.27 proved real `numeric@lid` reply and exact-once inbound. Owed: full installed campaign on current build, logout last. |
| FRC-2 AI, tools & order extraction | Gemini + Groq Vision + Darija Vocal-to-Order AI and review-first extraction are source-complete. Owed: live-key, installed-observation, and T470 floor-device execution rows. |
| FRC-3 Required capability & journey assurance | Finite ledger in `../operations/FRC3_REQUIRED_CAPABILITY_JOURNEY_LEDGER.md`. Rows convert only on installed observation in order A, D, C, B. |
| FRC-4 commerce live certification | Adapters for Shopify, WooCommerce, and YouCan are built; live certification awaits official dev/sandbox stores and webhook replay proof. |
| FRC-5 courier live certification | 36+ Algerian courier presets, 69-wilaya ZR Express, Smart Comparator, and A6 Code128B printing are built; live per-action certification awaits real/sandbox provider credentials. |
| FRC-6 first paid assisted deployment | Customer-online licensing is authorized under FD-066 (`sahelflow.com`). Paid assisted deployment requires FRC-1–5 scope closure and `#230` (or explicit Founder offline exception). |

## 5. Current non-claims

- Real-phone WhatsApp and live courier/commerce provider certification are not established by source code, mocks, or CI tests alone.
- Complete FRC-2 AI/Voice extraction and FRC-3 installed journey matrices are not yet executed on an installed Internal.62 build.
- `#316` and `#317` are source-complete but unproven on an installed build with a real phone.
- Algerian-network trial readiness (`#230`) is not closed.
- Beta and Stable are not established.
- **Mobile ↔ Desktop live relay pairing:** `SahelFlow Mobile v1.0.0` APK is published and runs Interactive Demo Mode plus the Autonomous PC-Off engine, while `PHONE_PAIRING_AVAILABLE` and `PHONE_ALERTS_AVAILABLE` remain `false` on desktop until `control-plane/connected` D1 migrations (`0002`–`0005`), desktop QR pairing UI, and expanded E2EE sync handlers (`command.deliveries.record_direct`) are activated. Legacy `control-plane/pwa/` remains in the repository for test continuity and is not deployed (`app.sahelflow.com` is not live).
- **Hosted Storefront production infrastructure:** Production `control-plane/storefront` D1 migrations (`0005`–`0008`, incl. `0007_storefront_media.sql`), Cloudflare Workers Paid upgrade (FD-075), and R2 media bucket provisioning (FD-076) remain separate deployment steps before live ad traffic.

## 6. Open decisions and pre-launch items

- **Live PC ↔ Mobile Pairing Activation:** Apply `control-plane/connected` D1 migrations (`0002`–`0005`), flip `PHONE_PAIRING_AVAILABLE`, ship desktop QR pairing modal + `command.deliveries.record_direct` reconciliation handler, and provision permanent Android signing keystore secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) in GitHub Actions so updates verify against one permanent release certificate.
- **Hosted Storefront Production Go-Live:** Upgrade storefront Worker to Cloudflare Workers Paid (FD-075), apply D1 migrations (`0005`–`0008`, incl. `0007_storefront_media.sql`), and bind R2 media bucket for SahelFlow-hosted product photography (FD-076).
- **F-1:** Whether `POST /api/extraction` should require `requireLicense()` (unchanged pending explicit Founder decision).
- **Release mechanics:** Creating the draft release before the signed build to remove the ~14-minute `main`-movement window (`../operations/WORKFLOW.md`, section 11).
- **Blocked WhatsApp sidecar rows:** `INB-13`, `INB-14`, `INB-19`, and `INB-32` (reactions, delete-for-everyone, avatars, typing/presence) remain blocked pending capability probe and contract revision.
