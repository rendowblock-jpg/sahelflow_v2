# SahelFlow — Ultimate Audit Remediation Plan (All 75 P0–P3 Findings)

> **Plan Date:** 2026-12-27 | **Baseline:** `main` @ `a9d2d47f` (Desktop `1.0.0-internal.62`, Mobile `v1.0.0`)
> **Source Audit:** [`PRINCIPAL_AUDIT_2026_12_27.md`](PRINCIPAL_AUDIT_2026_12_27.md)
> **Scope:** Closes **100% of audited findings — 12 P0, 27 P1, 22 P2, 14 P3** — structured into **7 dependency-ordered PR Packages (`A`–`G`) + Release & Production Cutover (`H`)**, strictly respecting [`AGENTS.md`](../../AGENTS.md), [`WORKFLOW.md`](WORKFLOW.md) (`FD-029` single active implementation branch, batched root-cause PRs, risk-selected CI), and desktop/mobile CI isolation (`FD-094`).

---

## 1. Execution Dependency Graph & Delivery Sequence

```text
Package A (Wave 0 Live Hotfix + Mobile Release Supply Chain) [Fast CI]
  └─> Package B (Tauri Shell, Licensing, Backup & Sidecars) [Native + Windows MSI CI]
        └─> Package C (Desktop Backend, Crypto, Storage & Core Domain) [Quality + Survivability CI]
              ├─> Package D (2026 Algerian COD Integrations, WhatsApp, SahelShield & AI) [Quality CI]
              │     └─> Package E (Desktop Frontend, Store Studio, Perf & WCAG/RTL) [Quality + Browser CI]
              │           └─> Milestone 1: Cut Signed Desktop Internal.63 (Separate Release-Authority PR)
              └─> Package F (Cloudflare Control Plane & Marketing Hardening) [Quality CI + Workers Deploy]
                    └─> Package G1 (Cross-Plane Protocol v2 + Desktop record_direct) [Quality CI]
                          └─> Package G2 (Mobile v1.1 Production Rewrite) [Isolated Mobile CI]
                                └─> Package H (Workers Paid/R2 Go-Live, Mobile v1.1.0, Pairing Flip, Internal.64, FRC)
```

### Why This Exact PR Grouping?
- **Minimizes expensive Windows/MSI CI runs:** All Rust/Tauri/sidecar edits live in **Package B** so `windows-rust-release-parity` + `windows-installed-e2e` run once instead of five times.
- **Protects `FD-029` and zero merge conflicts:** One sequential branch at a time off protected `main` (`A -> B -> C -> D -> E -> [Internal.63] -> F -> G1 -> G2 -> H`).
- **Keeps Release Authority pure (`WORKFLOW.md` section 11):** Zero code PRs touch `sahelflow.version.json` or `.github/release-requests/*`.

---

## 2. Three Founder Decisions to Confirm Before Implementation

1. **WhatsApp Cloud API / Anti-Ban (`P0-11`) & SahelShield (`P0-12`) Scope in Package D:**
   - **(Recommended) Option 1A — Wire & Fix Fully:** Wire `cloud_api` + atomic Baileys anti-ban cadence into `durable-send.ts`, fix SahelShield local encrypted-DB query + wire into `risk-engine/service.ts`, and replace public-pepper remote lookup with authenticated POST / local-first default until OPRF server endpoint is deployed.
   - **Option 1B — Gate Behind "Coming Soon":** Hide/disable uncertified toggles for `Internal.63` and ship wiring in a later PR.
2. **Cross-Plane E2EE Protocol for Desktop / Connected / Mobile (`P0-7` in Package G):**
   - **(Recommended) Option 2A — Extend Canonical `ConnectedEnvelope` with `x25519+aes-256-gcm-v2`:** Keep the exact 23-field `ConnectedEnvelope`, 21-field `aadDigest`, Ed25519 signatures, `desktopKeyProof`, dual-key `pairingCode`, and token rotation across all 3 planes, while letting Hermes/React Native use audited `@noble/curves` X25519 + `@noble/ciphers` AES-256-GCM natively without fragile JS RSA-OAEP polyfills.
   - **Option 2B — Keep `rsa-oaep-256+aes-256-gcm-v1` Only:** Add native RSA-OAEP-256 crypto module to `mobile/` so `control-plane/connected` envelope crypto stays unchanged.
3. **Permanent Android Signing Keystore (`P0-10` in Package H):**
   - Generate one permanent offline-backed PKCS12 Android release keystore and store `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` in GitHub Actions secrets before cutting `SahelFlow Mobile v1.1.0`.

---

## 3. Detailed PR Package Blueprints (`A` through `H`)

### Package A — Wave 0 Emergency Hotfix & Mobile Release Supply Chain
- **Branch:** `fix/audit-wave0-mobile-release-supply-chain`
- **Closes:** `P0-1` (ACTIVE LIVE INCIDENT), `P0-10`, `P3-CI` (Actions SHA pinning)
- **CI Lane:** Fast Authority + Mobile CI (~2 min total)

#### Immediate Live Recovery (Founder Approval Required — GitHub Release Metadata Only)
Restore `Internal.62` as `/releases/latest` immediately so Windows Desktop updaters and `https://sahelflow.com/get/windows` stop returning 404 / redirecting to Android APK:
```bash
gh release edit sahelflow-v1.0.0-internal.62-f7583dc39436a1632ce5321747595a1ada21ce1a --latest
```
Verify live: `latest.json` under `releases/latest/download/` returns `HTTP 200`.

#### Code Changes
1. [`.github/workflows/mobile-release.yml`](../../.github/workflows/mobile-release.yml):
   - Add `--latest=false` to `gh release create` so Android releases never hijack desktop `/releases/latest`.
   - **Fail closed** if `ANDROID_KEYSTORE_BASE64` / passwords / alias are unset (delete ephemeral `keytool -genkeypair` fallback and `sahelflow2026` password).
   - Write Gradle signing properties to a `chmod 600` temp file and shred after build instead of CLI args / `GITHUB_ENV`.
   - Accept and validate monotonic `version` (`^[0-9]+\.[0-9]+\.[0-9]+$`) and `version_code` (`^[1-9][0-9]*$`) via `env:` (zero raw `${{ inputs.* }}` interpolation in shell scripts); pass into `expo prebuild` so [`mobile/app.config.ts`](../../mobile/app.config.ts) injects the real version & `versionCode`.
   - Generate `latest-android.json` via `node` `JSON.stringify` (eliminating JSON/shell injection in `release_notes`).
   - Align trigger tag pattern to `sahelflow-mobile-v*` and refuse to overwrite an existing tag (remove `gh release delete "${TAG}" --yes`).
   - Pin third-party GitHub Actions to commit SHAs in both `mobile-release.yml` and `mobile-ci.yml`.
2. [`mobile/app.config.ts`](../../mobile/app.config.ts): Read `SF_MOBILE_VERSION` and `SF_MOBILE_VERSION_CODE` from env.

#### Verification
- `bun run sf-version` + `bun run sf-audit` + `mobile-ci.yml` green + live `latest.json` returns `HTTP 200`.

---

### Package B — Tauri Rust Native Shell, Licensing, Zero-Knowledge Backup & Sidecars
- **Branch:** `fix/audit-wave1-native-shell-backup-sidecars`
- **Closes:** `P0-2`, `P1-5`, `P1-6`, `P1-7`, `P1-8`, `P2-Tauri` (all 5), `P3-Tauri` (all 5)
- **CI Lanes:** `Quality` + `Tauri Rust smoke` + `Windows standalone` + `Windows Rust parity` + `Installed MSI` (run once for all native fixes)

#### Code Changes
1. **`P0-2` Updater Signature-Bypass / Admin LPE** ([`src-tauri/src/lib.rs`](../../src-tauri/src/lib.rs#L865-L963)):
   - Store `expected_sha256: [u8; 32]` in `DownloadedUpdate` immediately after `update.download(...)` verifies minisign.
   - Relocate staged installer from `%TEMP%` to private `%LOCALAPPDATA%\com.sahelflow.desktop\updates\` using `OpenOptions::new().create_new(true).write(true)` + Windows reparse-point check; sweep stale `.bin` on startup.
   - Verify constant-time SHA-256 match in `install_downloaded_update`, unlink staged file *before* `update.install(&bytes)`, and call `app.cleanup_before_exit()` in `prepare_for_update_install` (fixing `P3` ghost tray icon).
2. **`P1-5` Backup Staging Out of `Downloads`** ([`018.rs`](../../src-tauri/src/backup_recovery/018.rs#L488-L593), [`007.rs`](../../src-tauri/src/backup_recovery/007.rs), [`survivability_controller.rs`](../../src-tauri/src/survivability_controller.rs)):
   - Move plaintext SQLite `.db` snapshots and `whatsapp-media.pack` staging strictly under `%APPDATA%\com.sahelflow.desktop\system\backup-staging\`, with startup cleanup so zero plaintext DB files enter `%USERPROFILE%\Downloads`.
3. **`P1-6` Tauri Capability & WebView2 Hardening** ([`default.json`](../../src-tauri/capabilities/default.json), [`tauri.conf.json`](../../src-tauri/tauri.conf.json#L26), [`lib.rs`](../../src-tauri/src/lib.rs)):
   - Remove `"updater:default"` from `capabilities/default.json`.
   - Enforce `on_navigation` in `create_workspace_window` allowing only the allocated `http://127.0.0.1:<app_port>/*` origin and bounded `data:` recovery pages.
   - Remove `--use-fake-ui-for-media-stream` and `msSmartScreenProtection` disablement; handle WebView2 microphone `PermissionRequested` natively in Rust for the exact authenticated loopback origin.
4. **`P1-7` Device Binding Reliability & Collision Defense** ([`device_binding.rs`](../../src-tauri/src/device_binding.rs)):
   - Fall back to `machine_guid_binding()` on *any* error from `raw_smbios()` or `binding_from_raw_smbios()`.
   - Expand `extract_system_uuid` denylist to reject known AMI/ASUS/Gigabyte placeholder UUIDs (`03000200-0400-0500-0006-000700080009`, `00020003-0004-0005-0006-000700080009`, single-byte repeating patterns) and record binding provenance.
5. **`P1-8` MCP Sidecar Trust & Launcher Hardening** ([`sidecars/mcp/index.ts`](../../sidecars/mcp/index.ts), [`sidecars/mcp/launcher.rs`](../../sidecars/mcp/launcher.rs)):
   - Require `descriptor.url` to be strict loopback `http://127.0.0.1:<port>` or `http://localhost:<port>`; require `descriptor.tokenFile` inside `join(appDataDirectory(), "mcp")` + `lstatSync` regular non-symlink check; cap stdin `buffer` at 512 KB; add `.catch()` recovery on `queue`.
   - Make `launcher.rs` fail closed if bundled `runtime/node.exe` is missing (delete PATH fallback).
6. **`P2` & `P3` Native/Sidecar Hardening:**
   - **WhatsApp Sidecar** ([`whatsapp.ts`](../../sidecars/whatsapp/whatsapp.ts), [`send-receipts.ts`](../../sidecars/whatsapp/send-receipts.ts), [`durable-dispatch.ts`](../../sidecars/whatsapp/durable-dispatch.ts), [`auth-tokens.ts`](../../sidecars/whatsapp/auth-tokens.ts), [`protected-storage-key.ts`](../../sidecars/whatsapp/protected-storage-key.ts), [`index.ts`](../../sidecars/whatsapp/index.ts)): global `unhandledRejection`/`uncaughtException` handlers + `saveCreds` catch/retry; bounded 2,000-entry LRU replacing `makeInMemoryStore`; halt reconnect on `440`/`403`/`411` + exponential jitter backoff; random `wx` temp + `fsyncSync` in `send-receipts.ts` and `durable-dispatch.ts`; single-use WS grant nonces + `wsClients` cap (16) + `O_EXCL` dev token + loopback-only prod `HOST`; deliver WhatsApp storage sub-key from Rust via one-shot binary stdin frame replacing synchronous `powershell.exe` DPAPI subprocess.
   - **`SurvivabilityBridge`** ([`survivability_bridge.rs`](../../src-tauri/src/survivability_bridge.rs)): 5s request-frame timeout separate from operation execution + cancellable shutdown + Windows `FILE_ATTRIBUTE_REPARSE_POINT` check in `reject_link`.
   - **Runtime Integrity** ([`packaged_runtime.rs`](../../src-tauri/src/packaged_runtime.rs), [`build-frontend.ts`](../../src-tauri/build-frontend.ts)): verify SHA-256 digests of the 4 critical runtime files (`node.exe`, Prisma query engine DLL, `server.js`, master-key rotation bundle) at launch.
   - **`P3` Polish:** `atomic_replace_file` + reparse checks in [`license_clock.rs`](../../src-tauri/src/license_clock.rs) and [`proven.rs`](../../src-tauri/src/startup_recovery/proven.rs); `Zeroizing<String>` in [`protected_key_transport.rs`](../../src-tauri/src/protected_key_transport.rs); drop `SpawnedChildren` mutex before `flush_compile_cache()` in [`shop_lifecycle_host.rs`](../../src-tauri/src/startup_recovery/shop_lifecycle_host.rs); add offline storage warning + JSON ledger export in [`tools/license-desk/desk-ui.ts`](../../tools/license-desk/desk-ui.ts).

#### Verification
- `cargo fmt --check`, `cargo clippy`, `cargo test --locked` with new unit tests for every P0/P1/P2 fix; full `Required PR gate` including `windows-rust-release-parity` and `installed-msi`.

---

### Package C — Desktop Backend Security, Crypto, Storage & Core Domain
- **Branch:** `fix/audit-wave1-backend-crypto-storage`
- **Closes:** `P0-3`, `P0-4`, `P1-1`, `P1-2`, `P1-3`, `P1-4`, `P2-Backend` (all 4), `P3-Backend` (all 4)
- **CI Lanes:** `Quality` + `Windows standalone` + `Installed MSI`

#### Code Changes
1. **`P0-3` Guard `SF_TEST_ROOT` Out of Production** ([`protected-key-authority.ts`](../../src/lib/crypto/protected-key-authority.ts#L109-L119)): Restrict `SF_TEST_ROOT` branch strictly to non-production, non-packaged runs (`NODE_ENV !== "production"`, `SF_INSTALLATION_ROOT_SOURCE !== "native-stdin-v1"`, no 32-hex `SF_RUNTIME_INSTANCE_ID`).
2. **`P0-4` Fix `protected-pii.ts` Cache Poisoning** ([`protected-pii.ts`](../../src/lib/crypto/protected-pii.ts#L264-L293)): Never memoize `null` in `existingBlindAuthority`; promote on `blindKeyForWrite()`; clear all 4 cached promises in `.catch()`. Add regression test creating 2 orders for the same phone on a brand-new shop in one process.
3. **`P1-1` Move `POST /api/upload` to `dataRoot()`** ([`src/app/api/upload/route.ts`](../../src/app/api/upload/route.ts#L194-L210)): Store uploads under `dataRoot()` per active shop, serve via a dedicated shop-scoped asset route with `X-Content-Type-Options: nosniff`, and include in shop backups.
4. **`P1-2` Harden `POST /api/ai/extract-voice`** ([`src/app/api/ai/extract-voice/route.ts`](../../src/app/api/ai/extract-voice/route.ts#L28-L98)): Add `checkRateLimit("extraction-voice", userKey)`, streaming multipart cap (`MAX_VOICE_BYTES + 256 KiB`), audio magic-byte sniffing (OGG/MP3/MP4/WAV/WebM), and sanitized `fileName`.
5. **`P1-3` Storefront Checkout Stock Tx & Bounded Rate Limiters** ([`submit/route.ts`](../../src/app/api/storefront/submit/route.ts), [`reviews/route.ts`](../../src/app/api/storefront/reviews/route.ts), [`otp/send/route.ts`](../../src/app/api/storefront/otp/send/route.ts), [`cart-capture/route.ts`](../../src/app/api/storefront/cart-capture/route.ts), [`canonical-source-order.ts`](../../src/lib/orders/canonical-source-order.ts)): Move `sellableStockExhausted` inside the SQLite transaction; replace spoofable IP-header unbounded `Map`s with bounded LRU limiters honoring forwarded IP only behind an explicit trusted proxy, plus per-slug and per-phone buckets.
6. **`P1-4` Authenticate `device-approvals-v1.json`** ([`device-approvals.ts`](../../src/lib/connected-platform/device-approvals.ts#L77-L99)): Wrap file in installation-keyed HMAC-SHA256 envelope (`deriveInstallationKey(..., "connected-installation-authority")`) with fail-closed read verification.
7. **`P2` & `P3` Backend Hardening:**
   - Fix `SF_LICENSE_DEVICE_BINDING` typo -> `SF_DEVICE_BINDING` + add `SF_LICENSE_CLOCK_ANCHOR_STATUS` in [`license-authority.ts`](../../src/lib/license/license-authority.ts#L50-L60).
   - Route [`link-preview.ts`](../../src/lib/inbox/link-preview.ts) through `outboundFetch` (socket-pinned `{ all: true }` DNS), re-run `normalizePreviewUrl` on every redirect hop, add per-actor rate limiting.
   - Add `assertLegacyOrderFollowupAllowed` + `await dispatchStatusTransition` in [`returns/[id]/route.ts`](../../src/app/api/returns/%5Bid%5D/route.ts); coordinate `AuthSecret.secret` AEAD sealing with Rust ([`auth-secret-seal.ts`](../../src/lib/crypto/auth-secret-seal.ts)).
   - Bind OTP `"b"` bypass token to `orderPhone === payload.phone` + 15-min single-use replay set in [`otp-service.ts`](../../src/lib/storefront/otp-service.ts#L328-L339).
   - Key `getCurrentUserKey()` on durable `personId`; fail closed on empty pathname in [`with-error-handler.ts`](../../src/lib/api/with-error-handler.ts); explicitly pin `PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;` in [`src/lib/db.ts`](../../src/lib/db.ts).

#### Verification
- Clean test sandbox (`bun run test:sandbox`) + `bun run sf-verify` + new unit/integration tests for all P0/P1/P2 items.

---

### Package D — 2026 Algerian COD Integrations: Dual WhatsApp, SahelShield, Couriers, CAPI, AI & Commerce
- **Branch:** `fix/audit-wave1-integrations-whatsapp-sahelshield`
- **Closes:** `P0-11`, `P0-12`, `P1-9`, `P1-10`, `P1-11`, `P1-12`, `P1-13`, `P1-14`, `P2-Int` (all 6), `P3-Int` (all 5)
- **CI Lanes:** `Quality` + `Phase 5/6-7`

#### Code Changes
1. **`P0-11` Dual-Mode WhatsApp & Anti-Ban Cadence:** Wire `getWhatsAppTransportMode` into [`durable-send.ts`](../../src/lib/whatsapp/durable-send.ts) (branching between Cloud API + atomic monthly counter vs Baileys `sidecar.send` gated by atomic `recordBaileysOutboundSend()` daily cap + jitter delay); add authenticated Meta Cloud API webhook route (or explicit relay/UI note); fix `normalizeCloudPhone("002130551234567")` (`P3`) and atomic usage counters (`P3`).
2. **`P0-12` SahelShield Privacy, Encrypted-DB Local Query & Risk Wiring:** Fix local fallback in [`sahelshield.ts`](../../src/lib/risk-engine/sahelshield.ts) (`customer.findUnique({ where: { phone } })` -> `order.findMany({ where: { customerId } })`); remove hardcoded public pepper & unauthenticated GET `?h=...` query string (default to local-only encrypted-shop reputation; require authenticated POST + server-secret/OPRF + explicit Law 18-07 opt-in before remote calls); wire into [`risk-engine/service.ts`](../../src/lib/risk-engine/service.ts); require `["risk.read", "customers.contact.read"]` on [`api/risk/sahelshield/route.ts`](../../src/app/api/risk/sahelshield/route.ts).
3. **`P1-9` & `P1-10` Algerian Couriers:** Propagate `stopDeskId`, `fromWilaya`, `deliveryFee`, `isExchange` through [`canonical-courier.ts`](../../src/lib/delivery/canonical-courier.ts) and [`canonical-courier-booking-authority.ts`](../../src/lib/delivery/canonical-courier-booking-authority.ts); throw typed `*_OUTCOME_AMBIGUOUS` errors on 5xx/timeouts/post-create GET failures in [`zr-express-v2.ts`](../../src/lib/integrations/delivery/zr-express-v2.ts), [`zr-express.ts`](../../src/lib/integrations/delivery/zr-express.ts), and [`maystro.ts`](../../src/lib/integrations/delivery/maystro.ts).
4. **`P1-11` Ad Attribution (CAPI) & ROAS (`P2`):** Strip leading `+` for Snapchat v3, move Snapchat & Meta tokens to `Authorization: Bearer`, align Meta Graph version, route TikTok/Snapchat through durable outbox retries in [`ad-capi.ts`](../../src/lib/marketing/ad-capi.ts); align [`ad-roas.ts`](../../src/lib/accounting/ad-roas.ts) with canonical [`profitability.ts`](../../src/lib/accounting/profitability.ts) and exclude `demo-` orders.
5. **`P1-12` Groq Vision + AI Privacy (`P2`) + Return-Killers (`P2`):** Load `GROQ_API_KEY_SECRET` in [`api/extraction/image/route.ts`](../../src/app/api/extraction/image/route.ts), share `readableAnswer()`/`dropNulls()` + `requestGroq` in [`image-extractor.ts`](../../src/lib/ai/extraction/image-extractor.ts); tokenize already-detected phones before remote text extraction + per-provider Law 18-07 consent; require `["orders.read", "customers.contact.read"]` on [`api/automations/return-killers/route.ts`](../../src/app/api/automations/return-killers/route.ts) and wire enabled playbooks into scheduled sweeps.
6. **`P1-13`, `P1-14` & `P2`/`P3` Logistics & Commerce:** Require `https:` + reject `https:` -> `http:` redirect downgrades in [`woocommerce.ts`](../../src/lib/integrations/ecommerce/woocommerce.ts); neutralize leading `=+-@\t\r` + `@` text format in [`bridge-script.ts`](../../src/lib/integrations/google-sheets/bridge-script.ts); cap `Retry-After` at `30_000 ms` across Shopify/Woo/YouCan; persist explicit `deliveryMode` for Batch A6 labels + validate Code128B without silent 32-char truncation + drop inline `onclick`; scope Maystro/ZR caches by `(shopId, tokenHash)`; pass `isExchange` & internal `carrierWilayaName()` in EcoTrack/ZR v2; prevent `available: false` unpriced carriers from winning `"recommended"` in [`comparator.ts`](../../src/lib/integrations/delivery/comparator.ts); clean `yalidine.ts` `resolveBaseUrl`.

#### Verification
- Targeted + full `sf-verify` Vitest suite including encrypted-DB SahelShield integration test, Cloud API + Baileys cap dispatch tests, Stop-Desk canonical booking test, ZR v2 ambiguous outcome test, Snapchat digits-only hash test, Groq Vision `null`-field test, WooCommerce downgrade test, and Sheets formula escape test.

---

### Package E — Desktop Frontend, Store Studio Security, Performance & WCAG/RTL Polish
- **Branch:** `fix/audit-wave1-frontend-studio-a11y-perf`
- **Closes:** `P1-15`, `P1-16`, `P1-17`, `P1-18`, `P1-19`, `P2-FE` (all 5), `P3-FE` (all 4)
- **CI Lanes:** `Quality` + `Phase 5 Experience` + `Phase 6-7 Completion`

#### Code Changes
1. **`P1-15` & `P1-16` Store Studio Isolation & Preview Safety:** Add `sandbox="allow-scripts allow-same-origin"` to both Store Studio and Landing Page Studio `srcDoc` iframes ([`studio-canvas.tsx`](../../src/components/storefront/studio/studio-canvas.tsx), [`storefront-landing-pages-manager.tsx`](../../src/components/storefront/storefront-landing-pages-manager.tsx)); replace every wildcard `postMessage(..., "*")` with `window.location.origin`; make `studio-bridge.js` ([`preview-assets/[...path]/route.ts`](../../src/app/api/storefront/preview-assets/%5B...path%5D/route.ts)) fail closed when `data-sf-host-origin` is missing/invalid; sanitize `landingImages` via `normalizePreviewImageUrl` and switch all `.replace(needle, str)` HTML insertions in [`preview-renderer.ts`](../../src/lib/storefront/preview-renderer.ts) to callback form `() => str`.
2. **`P1-17` Remove `framer-motion` Bundle Tax:** Replace `motion.div` in [`template.tsx`](../../src/app/%28dashboard%29/template.tsx) with CSS `@keyframes` gated by `prefers-reduced-motion`; replace `useReducedMotion` in [`algeria-live-map.tsx`](../../src/components/brand/algeria-live-map.tsx) with a lightweight `matchMedia` hook; remove `framer-motion` from `package.json` & `bun.lock`.
3. **`P1-18` Error Handling & State Authority:** Add `try/catch`, `!res.ok`, optimistic rollback, and localized error/retry banners to [`cod-roas-card.tsx`](../../src/components/accounting/cod-roas-card.tsx), [`ad-capi-and-shield-panels.tsx`](../../src/components/settings/ad-capi-and-shield-panels.tsx), [`whatsapp-cloud-panel.tsx`](../../src/components/settings/whatsapp-cloud-panel.tsx), [`print-batch-labels-client.ts`](../../src/lib/delivery/print-batch-labels-client.ts), [`create-shipment.tsx`](../../src/components/orders/create-shipment.tsx), and [`storefront-landing-pages-manager.tsx`](../../src/components/storefront/storefront-landing-pages-manager.tsx).
4. **`P1-19` Style & Palette Consistency:** Clarify/align `souk` style role across [`presentation-types.ts`](../../src/lib/storefront/presentation-types.ts) and [`studio-design-panels.tsx`](../../src/components/storefront/studio/studio-design-panels.tsx), and preserve custom seller brand colors on style switch.
5. **`P2` & `P3` WCAG 2.2 AA, RTL, Double-Submit & Memory:** Add `aria-label` + `ConfirmDialog` to credential `<Trash2>` buttons; migrate lightbox in [`inbox-media-attachment.tsx`](../../src/components/inbox/inbox-media-attachment.tsx) to Radix `Dialog` + keyboard zoom; save `<input type="range">` on `onKeyUp`/`onBlur`; add `aria-pressed` on toggles; fix RTL `transformOrigin` in Landing Page Studio; localize `noirGold`/`cobalt`/`crimson` + A6 label errors + `<bdi dir="ltr">` on tracking/order numbers; use `useI18n().locale` instead of stale server `locale` props; add `inFlightRef` synchronous locks to [`confirmation-queue-table.tsx`](../../src/components/orders/confirmation-queue-table.tsx) and `create-shipment.tsx`; bound rendered tail window in [`inbox-v3-thread.tsx`](../../src/components/inbox/inbox-v3-thread.tsx) & revoke object URLs; fix `StorefrontStudio` hydration mismatch (`useMediaQuery`), `GlobalError` render-time `sendBeacon` -> `useEffect`, semantic `bg-success-soft`, Arabic font fallback, and migrate Internal.56–62 `ui(...)` strings into `locales/{ar,fr,en}.json`.

#### Verification
- `bun run sf-verify`, `bun run sf-phase5-experience`, Playwright AR/FR/EN + RTL + axe-core WCAG 2.2 AA specs.

---

### Milestone 1 — Cut Signed Desktop Release `Internal.63` (Founder Release Gate)
After Packages **A–E** merge to protected `main`:
- Open a separate **release-authority PR** updating `sahelflow.version.json` (`1.0.0-internal.63` / MSI `1.0.0.63`), `package.json`, `src-tauri/Cargo.toml`, `Cargo.lock`, `tauri.conf.json`, and adding a new `.github/release-requests/` entry.
- Full `Required PR gate` (including `installed-msi`) passes -> Founder approves merge -> `release.yml` publishes signed **`Internal.63`**.

---

### Package F — Cloudflare Control Plane & Marketing Production Hardening
- **Branch:** `fix/audit-wave2-control-plane-marketing`
- **Closes:** `P0-5`, `P0-6`, `P1-20`, `P1-21`, `P1-22`, `P1-23`, `P2-CP` (all 7), `P3-CP` (all 5)
- **CI Lanes:** `Quality` (runs all `control-plane/*/*.test.ts` suites)

#### Code Changes
1. **`P0-5` Backup Bootstrap Proof-of-Possession:** Port `desktopBootstrapProof` Ed25519 signature verification + IP rate limiting + `readBoundedJson` into [`control-plane/backup/auth.ts`](../../control-plane/backup/auth.ts) (and update desktop backup bootstrap client to attach `desktopBootstrapProof`).
2. **`P0-6` Fix 120 req/min Global Checkout Outage:** Authenticate internal `storefront` -> `connected` Service Binding calls via internal secret header or private RPC entrypoint; exempt internal authenticated calls from `storefront_authority_ip` (rate-limit per `workspaceId` with high burst ceiling); reject public internet requests to `/v1/storefront/authority`.
3. **`P1-20` Fix `/<slug>/p/home` Edge Cache Poisoning:** Use disjoint cache key prefixes in [`control-plane/storefront/web/page-route.ts`](../../control-plane/storefront/web/page-route.ts#L271-L285): `/__sf/home/${slug}/...` vs `/__sf/product/${slug}/${encodeURIComponent(productId)}/...`.
4. **`P1-21` Harden Storefront Anti-Bot Gate:** Require HMAC-signed server-issued form timestamp (or active Turnstile) in [`abuse.ts`](../../control-plane/storefront/abuse.ts); execute bot check *before* D1 writes/`connected` RPC/pricing in [`checkout.ts`](../../control-plane/storefront/checkout.ts); add `CHECKOUT_SHOP_RATE_LIMITER` to [`control-plane/storefront/wrangler.jsonc.example`](../../control-plane/storefront/wrangler.jsonc.example).
5. **`P1-22` Harden Telemetry Worker:** Stream-bound body (`readBoundedJson`), server-side regex scrubber for DZ phones/emails/Bearer/JWT/paths, Discord `allowed_mentions: { parse: [] }` + text sanitization, `ctx.waitUntil()` + global alert rate cap, `INSERT ... ON CONFLICT(fingerprint) DO UPDATE` in `DB.batch()`, `telemetry_issue` pruning + `telemetry_occurrence(received_at)` index, and lightweight client attestation in [`control-plane/telemetry/worker.ts`](../../control-plane/telemetry/worker.ts).
6. **`P1-23`, `P2-CP` & `P3-CP`:**
   - Add D1 hot-path index migrations: storefront receipt partial index on `state='received'` + release ordering index + global media byte counter; connected `connected_command(state, completed_at)` + `triggers.crons` in [`control-plane/connected/wrangler.jsonc.example`](../../control-plane/connected/wrangler.jsonc.example); backup `cloud_backup(state, created_at)`.
   - `FD-076` Media ([`media.ts`](../../control-plane/storefront/media.ts)): R2 conditional `onlyIf: { etagDoesNotMatch: "*" }`, verify `INSERT` `changes === 1`, add authenticated takedown/delete endpoint + scheduled R2 orphan sweep.
   - Turnstile ([`shop.ts`](../../control-plane/storefront/web/client/shop.ts)): call `window.turnstile?.reset()` on `403 challenge_failed`, separate `503 challenge_unavailable` copy, decouple token read from `fg.ts`.
   - Connected ([`connected/worker.ts`](../../control-plane/connected/worker.ts)): strict UTC ISO-8601 + `datetime(expires_at)`, enforce `MAX_COMMAND_TTL_MS` (< 7d prune window), catch `UNIQUE` race idempotently in `submitCommand`, wrap `exchangePairing` in `DB.batch()`, delete `connected_command_policy` on `revokeDevice`.
   - Licensing ([`licensing/worker.ts`](../../control-plane/licensing/worker.ts)): 4 KB body cap + rate limit *before* `request.json()`, persist `(workspace_id, installation_id)` on `trial_entitlement`, throttle `/healthz` D1 writes, lower `TRIAL_BACKUP_BYTES` to `1 GB`.
   - Backup retention ([`retention.ts`](../../control-plane/backup/retention.ts)): keep failed deletes in `'deleting'` state (never revert to `'verified'`).
   - Marketing ([`legal.mjs`](../../marketing/src/legal.mjs), [`marketing/wrangler.toml`](../../marketing/wrangler.toml), [`marketing/worker.js`](../../marketing/worker.js)): disclose telemetry + E2EE backups in `PRIVACY`, replace `"subscription"` with one-time permanent licence in `TERMS`, set `workers_dev = false`, add security headers + `Cache-Control: no-store` + `AbortSignal.timeout(4000)` to `/get/windows`.
   - Update [`CURRENT_STATE.md`](../system/CURRENT_STATE.md) to list `0007_storefront_media.sql` (and new index migrations); add `nosniff`/CSP headers on auxiliary Worker responses; rate limit receipt lookup; return `409 storefront_conflict` on cross-tenant `storefront_id` collision.

#### Verification
- All `control-plane/*` Vitest suites + new regression tests + `node marketing/build.mjs` + `bun run sf-audit`.

---

### Package G — Cross-Plane Mobile v1.1 Production Rewrite & Protocol Unification
Split into **G1** (Desktop + Control Plane) and **G2** (Isolated `mobile/`) to preserve `FD-094` CI isolation:

#### Package G1 — Desktop & Control Plane Mobile Protocol Extensions
- **Branch:** `feat/audit-wave3-connected-mobile-protocol`
- **Closes:** `P0-7` (Desktop & Control Plane side), `P3-1` (retire legacy `control-plane/pwa/` after cutover)
- **CI Lanes:** `Quality`
- **Changes:**
  1. Extend [`protocol.ts`](../../src/lib/connected-platform/protocol.ts), [`envelope.ts`](../../src/lib/connected-platform/envelope.ts), and [`control-plane/connected/worker.ts`](../../control-plane/connected/worker.ts) with `cipherAlgorithm: "x25519+aes-256-gcm-v2"` (keeping full 23-field envelope, 21-field `aadDigest`, Ed25519 signatures, `desktopKeyProof`, dual-key `pairingCode`, and 7-day token rotation) + committed cross-plane golden test vectors.
  2. Implement canonical desktop single-step `record_direct` delivery reconciliation (atomic stock consumption + `cod_receivable_created` `FinancialMovement` + optimistic `Order.version` + idempotency key) and register `command.deliveries.record_direct` (and approved mobile command kinds) across [`contracts.ts`](../../src/lib/connected-platform/contracts.ts), [`command-policy.ts`](../../src/lib/connected-platform/command-policy.ts), and [`command-handlers/index.ts`](../../src/lib/connected-platform/command-handlers/index.ts).
  3. Add owner-scoped `catalog` and encrypted `autonomous_vault` projection builders in [`remote-projection-worker.ts`](../../src/lib/connected-platform/remote-projection-worker.ts) and authenticated read-only mobile receipt pull support on `control-plane/storefront`.

#### Package G2 — Standalone Native Android Companion (`mobile/`) Production Rewrite
- **Branch:** `feat/audit-wave3-mobile-v1-1-production`
- **Closes:** `P0-7` (Mobile side), `P0-8`, `P0-9`, `P1-24`, `P1-25`, `P1-26`, `P1-27`, `P2-Mob` (all 5), `P3-Mob`
- **CI Lanes:** Isolated `mobile-ci.yml` (Typecheck + ESLint + Vitest + Android Gradle Debug APK)
- **Changes:**
  1. **`P0-8` & `P2-5` Hermes-Safe Crypto:** Replace `randomBytes` in [`mobile/src/crypto/e2ee.ts`](../../mobile/src/crypto/e2ee.ts) with `expo-crypto` `getRandomBytes` (fail closed; delete `Math.random()` fallback); replace bare `new TextDecoder()` with explicit UTF-8 helpers.
  2. **`P0-9` Real App Lock:** Require user-chosen 6–8 digit PIN setup UI (delete `"123456"`), delete `LOCK_KEY` on disable, PBKDF2-SHA256 (>=100k iterations) + exponential lockout, respect `biometricEnabled`, add `AppState` re-lock on `background`/`inactive`.
  3. **`P0-7` & `P1-27` Canonical Relay Client & Encrypted Local Storage:** Rewrite [`relay-client.ts`](../../mobile/src/sync/relay-client.ts) and [`storefront-pull.ts`](../../mobile/src/sync/storefront-pull.ts) to call exact Control Plane endpoints, speak canonical `ConnectedEnvelope` (verifying `desktopKeyProof`, Desktop Ed25519 signature, `aadDigest`, monotonic `sequence`), and satisfy strict Desktop Zod schemas; store a 32-byte Keystore DEK (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) to AES-GCM encrypt `AutonomousVault` & SQLite snapshot (beating the 2048B SecureStore limit, removing prod `memoryFallback`); set `android:allowBackup="false"` via Expo config plugin.
  4. **`P1-24` Verified APK Auto-Updater:** Dedicated mobile manifest URL (never repo `/releases/latest/`), pin `apkUrl` origin/path, download via `expo-file-system`, verify exact SHA-256 against `manifest.sha256` + monotonic `versionCode` before install.
  5. **`P1-25`, `P2-1` & `P2-2` Demo Isolation & State Architecture:** Refactor [`AppStoreContext.tsx`](../../mobile/src/state/AppStoreContext.tsx) into single `useReducer` + `connectionModeRef` + normalized SQLite tables; isolate Demo Mode in memory only (zero SQLite writes, zero `tel:`/`wa.me`/`fetch`, empty initial `vault`, explicit "Exit Demo & Pair PC" CTA); replace fabricated KPIs with real `projection.dashboard` / local aggregates.
  6. **`P1-26`, `P2-3`, `P2-4`, `P3` Autonomous Engine, UX & CI:** Port Desktop's live-verified carrier builders into [`couriers.ts`](../../mobile/src/autonomous/couriers.ts) (require carrier `success === true` + real tracking ID, HTTPS + origin allowlist); real Code128B SVG barcode in [`bordereau.ts`](../../mobile/src/autonomous/bordereau.ts); all 69 searchable wilayas + Home/Stop-Desk toggle in [`CreateOrderSheet.tsx`](../../mobile/src/components/CreateOrderSheet.tsx); implement Gemini in [`darija-ai.ts`](../../mobile/src/autonomous/darija-ai.ts); reset [`SmartDispatchSheet.tsx`](../../mobile/src/components/SmartDispatchSheet.tsx) on `order?.id`; full `I18nManager` RTL + localized toasts/chips + move UI prefs out of Keystore; handle HTTP `409` explicitly + prune terminal outbox; wire `eslint` in `mobile-ci.yml`; add cross-plane golden-vector tests.

---

### Package H — Production Go-Live, Releases & First Revenue Certification
**Requires explicit Founder approval per [`AGENTS.md`](../../AGENTS.md):**
1. **Cloudflare Production Deploy:** Upgrade `control-plane/storefront` to Workers Paid (`FD-075`), apply all D1 migrations (`storefront`, `connected`, `backup`, `telemetry`), bind R2 media bucket (`FD-076`), deploy all 5 Workers + `marketing`.
2. **Permanent Android Keystore & `Mobile v1.1.0`:** Provision `ANDROID_KEYSTORE_*` secrets in GitHub Actions -> dispatch `mobile-release.yml` for `v1.1.0` (`versionCode: 2`, `--latest=false`) -> verify install & live relay sync on real Android phone.
3. **Enable Live Desktop Pairing (`Internal.64`):** Flip `PHONE_PAIRING_AVAILABLE = true` in [`pairing-link.ts`](../../src/lib/connected-platform/pairing-link.ts), archive legacy `control-plane/pwa/`, cut signed **`Internal.64`**.
4. **Installed & Live Certification (`FRC-1`–`FRC-6`, `#230`, `#306`):** Founder-installed campaign on `Internal.64` + `Mobile v1.1.0` (AppData preserved, `#306` logout last) -> close `#230` on Algerian networks -> Representative Beta -> Stable promotion.

---

## 4. Complete 75-Finding Traceability Matrix

| Severity | Count | Assigned Packages |
|---|---:|---|
| **P0 Critical** | **12** | `P0-1` (A), `P0-2` (B), `P0-3` (C), `P0-4` (C), `P0-5` (F), `P0-6` (F), `P0-7` (G1+G2), `P0-8` (G2), `P0-9` (G2), `P0-10` (A), `P0-11` (D), `P0-12` (D) |
| **P1 High** | **27** | `P1-1..4` (C), `P1-5..8` (B), `P1-9..14` (D), `P1-15..19` (E), `P1-20..23` (F), `P1-24..27` (G2) |
| **P2 Medium** | **22** | Backend x4 (C), Tauri/Sidecars x5 (B), Integrations x6 (D), Frontend x5 (E), Control Plane/Marketing x7 (F), Mobile x5 (G2) *(22 deduplicated groups)* |
| **P3 Low** | **14** | CI (A), Native/Tools (B), Backend (C), Integrations (D), Frontend (E), Control Plane (F), Mobile/Legacy PWA (G1+G2) |
| **Total** | **75** | **100% covered across Packages A–H** |
