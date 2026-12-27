# SahelFlow

SahelFlow is a **Windows-first, local-first operations system for Algerian cash-on-delivery (COD) sellers**, paired with a **Cloudflare-hosted multi-tenant storefront platform** and a **standalone native Android companion app (`SahelFlow Mobile`)**.

One protected authority model covers orders, confirmation queues, customers, risk scoring, products, Algerian courier dispatch and returns, COD settlement and ROAS accounting, dual-mode WhatsApp inbox, Darija AI order extraction, automations, analytics, multi-shop, hosted storefronts, licensing, and encrypted backup/recovery. The Windows desktop app is the canonical authority for orders, stock, and money; Cloudflare Workers carry licensing, encrypted backup/relay, and hosted storefronts; `SahelFlow Mobile` provides native phone operations with an Autonomous PC-Off Revenue Engine so sellers never lose orders or shipments when their laptop is off.

## Status

Pre-release. Signed Windows builds are published on the internal channel and standalone Android APK builds are published under `sahelflow-mobile-v*` tags; neither is Beta or Stable yet. For the current builds, read [GitHub Releases](https://github.com/rendowblock-jpg/sahelflow_v2/releases) and `sahelflow.version.json`; this file does not repeat version numbers. What has and has not been proven on an installed build, and what is deliberately not claimed, is in [`documentation/system/CURRENT_STATE.md`](documentation/system/CURRENT_STATE.md).

## Core capabilities (current source)

- **Windows Desktop Operations OS:** Atmospheric multi-theme UI (Light/Dark + 7 color themes: Sahel, Atlas, Oasis, Dune, Sky, Ruby, Slate), KPI-first Dashboard, keyboard-driven Confirmation Queue, unified Orders/Deliveries/Returns workspaces, Windows close-to-system-tray residency (`src-tauri/src/tray.rs`), native desktop push notifications, and Zero-Friction Seller OS progressive disclosure.
- **Hosted Storefronts & Full-Canvas Store Studio:** Exact-parity Cloudflare Edge Worker preview inside Store Studio with 60fps live token patching and **6 flagship Couture styles** (`Noir`, `Bloom`, `Lumen`, `Atelier`, `Pulse`, `Souk`), quantity offer ladders, fake-order honeypot/timing gates, 69-wilaya Algerian checkout, and Meta/TikTok/Snapchat ad tracking.
- **2026 Algerian COD & Logistics Stack:** 36+ courier presets (`Yalidine`, `Guepex`, `Yalitec`, `Easy&Speed` with live Stop-Desk sync, 32 `EcoTrack`/`NOEST` carriers, 69-wilaya `ZR Express`), Smart Carrier Comparator, 100×150mm A6 Code128B batch bordereaux PDF printing, Dual-Mode WhatsApp (official Meta Cloud API BYOK + Baileys with Anti-Ban Guard), Darija Vocal-to-Order AI (Gemini + Groq Vision, professional Arabic responses), True CPDO & Net Profit After Ad Spend (ROAS), and SahelShield zero-PII refuser network.
- **Standalone Native Android Companion (`mobile/`):** React Native + Expo SDK 53 native APK with hardware-backed `@noble/curves` Ed25519/X25519/AES-256-GCM E2EE, Biometrics, local SQLite mirror, native camera QR Pairing & Return Barcode Scanner, and Autonomous PC-Off Revenue Engine (direct storefront order pull, direct courier dispatch with idempotent desktop reconciliation, A6 PDF bordereau generation, direct Meta Cloud API / `wa.me` handoff, and Darija AI).

## Repository map

| Path | What it holds |
|---|---|
| `src/` | Next.js desktop operations app: routes, API handlers, UI system, domain logic |
| `src-tauri/` | Rust desktop shell, native bridge, system tray, installer, and signed updater |
| `sidecars/` | Isolated WhatsApp and MCP sidecars |
| `control-plane/` | Cloudflare Workers: licensing, backup, connected relay, hosted storefront |
| `mobile/` | Standalone native Android APK companion (Expo SDK 53 / React Native, isolated CI/release) |
| `prisma/` | Per-shop SQLite database schema and migrations |
| `marketing/` | Public marketing and download site |
| `e2e/`, `tests/` | Browser and integration tests; unit tests sit beside their source |
| `scripts/` | Build, verification, documentation audit, and release tooling |
| `documentation/` | Product, architecture, interface, workflow, security, and decision records |

## Build and check

Desktop uses Bun 1.3.14 (see `packageManager` in `package.json`).

```bash
bun install --frozen-lockfile
bun run typecheck                 # tsc --noEmit
bun run lint
bun run test                      # vitest; export the three variables printed by test:sandbox first
bun run test:sandbox -- <dir>     # prints SF_TEST_ROOT, SF_DATA_DIR and DATABASE_URL for a disposable sandbox
bun run sf-audit                  # documentation authority gate and release frontier
```

Mobile companion (`mobile/`) is completely isolated from desktop tooling and CI:

```bash
cd mobile
npm ci --legacy-peer-deps
npm run typecheck
npm test
```

Rust, MSI, installed-Windows, and signed Android APK builds run in GitHub Actions (`.github/workflows/`). Changes reach `main` through pull requests whose required gates pass on their exact head.

## Documentation

Start at [`AGENTS.md`](AGENTS.md) for operating rules, then [`documentation/README.md`](documentation/README.md) for the complete documentation map. Per-release history is in [`CHANGELOG.md`](CHANGELOG.md).
