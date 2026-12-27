# SahelFlow — Roadmap

> **Status:** Active order of work from the current shipped platform (Desktop Operations OS, 6-Style Couture Hosted Storefronts, 2026 Algerian COD Stack, and Standalone Native Android Companion APK) to Public Commercial Launch and Stable. Subordinate to Product, Experience, Architecture, and explicit Founder decisions.
> **Not here:** live open pull requests, release tags, or Founder-installed records (`CURRENT_STATE.md`). This file orders engineering and certification gates; it never turns source or CI confidence into live-provider, customer-online, Beta, or Stable truth.

## Order of work to commercial launch

1. **Live PC ↔ Mobile Pairing & Connected Relay Activation.**
   - Apply `control-plane/connected` D1 migrations (`0002`–`0004`) on `connect.sahelflow.com`.
   - Enable desktop QR pairing UI (`PHONE_PAIRING_AVAILABLE`), wire the expanded E2EE sync projections, and activate the idempotent `command.deliveries.record_direct` reconciliation handler so autonomous phone-booked shipments sync cleanly back to desktop with zero duplicate bookings.
   - Provision permanent Android release keystore secrets in GitHub Actions so every `SahelFlow Mobile` APK update installs smoothly over the prior build.
2. **Hosted Storefront Production Activation.**
   - Upgrade `control-plane/storefront` from Cloudflare Workers Free to Workers Paid before any seller runs paid ad traffic (FD-075).
   - Apply production D1 migrations (`0005`–`0006`) and bind the R2 media bucket for SahelFlow-hosted product photos (FD-076).
   - Verify live custom-slug publishing (`shop.sahelflow.com/<slug>`) across all 6 flagship Couture styles (`Noir`, `Bloom`, `Lumen`, `Atelier`, `Pulse`, `Souk`) with real checkout receipts flowing back to desktop and mobile.
3. **Installed Validation & First Revenue Certification (FRC-1 through FRC-5).**
   - Execute the Founder-installed pass on the latest signed desktop build + paired Android APK (preserving AppData, registry, keys, and databases; `#306` logout last).
   - Convert `FRC-3` ledger rows in order A, D, C, B.
   - Progress `FRC-2` (AI/Darija voice extraction), `FRC-4` (Shopify/WooCommerce/YouCan), and `FRC-5` (Algerian couriers: Yalidine, Guepex, ZR Express, EcoTrack, NOEST) as live/sandbox credentials allow.
4. **Connected Platform & Algerian-Network Closure (`#230`).**
   - Prove clean install, trial, recovery, reinstall, replay, expiry, clock, key-rotation, and signed update behavior on representative Algerian fixed (ADSL/FTTH) and mobile (4G) networks.
5. **First Assisted Paid Seller (`FRC-6`) & Representative Beta.**
   - Onboard 3–5 representative Algerian COD sellers with full scope disclosure, live storefronts, and paired desktop + Android workflows.
6. **Explicit Stable Promotion.**
   - Complete independent security/privacy review (including Law 18-07 mapping), recovery/incident drills, low-end hardware verification (4 GB dual-core floor + ThinkPad T470), and zero unresolved launch-blocking P0/P1 defects.

## First Revenue Certification (FRC)

Goal: the fastest honest route to first revenue, with no customer used as an undisclosed experiment. Completion confidence means every publicly promised Required capability and journey has current evidence at the applicable layer, the exact candidate has zero known P0/P1, residual external and provider risks are explicit, and only exact live-certified provider actions are marketed as certified. Current status is tracked in `CURRENT_STATE.md`, section 4.

**FRC-1 — real-phone WhatsApp installed/provider proof (`#306`).** On the installed candidate with state preserved: verify exact version, normal launch, system-tray close/reopen, and native desktop push; prove automatic no-refresh inbound with durable exact-once persistence across both Baileys (Anti-Ban Guard) and Meta WhatsApp Cloud API BYOK where configured; observe Inbox in English and Arabic RTL; exercise governed status and safe message/voice-to-reviewed-order-draft path; validate `#316` and `#317` installed/real-phone rows; disconnect and log out last.

**FRC-2 — AI, tools, and Darija order extraction.** The evidence matrix and frozen frontier live in `../operations/AI_ORDER_EXTRACTION_CAPABILITY_LEDGER.md`. Covers Gemini + Groq Vision/Text and Darija Vocal-to-Order extraction with synthetic or redacted data on free tiers, professional Arabic responses, and full manual fallback when AI is absent.

**FRC-3 — Required complete-product assurance.** Finite evidence ledger in `../operations/FRC3_REQUIRED_CAPABILITY_JOURNEY_LEDGER.md` mapping capabilities, journeys, page-completion, and architecture invariants to exact evidence. Classes: `proven`, `partially proven`, `externally blocked`, `demonstrated defect`; "implemented" alone is not `proven`.

**FRC-4 — commerce live certification** (Shopify, WooCommerce, YouCan). On official development or test environments, per capability: credentials, scopes, revoke/rotate; webhook signatures and replay; order create, update, cancel, refund, and fulfillment; pagination, conflicts, duplicates, out-of-order events; scheduled reconciliation and missed-event repair; rate limits, timeouts, outage, retry, kill switch; sanitized exact-environment evidence.

**FRC-5 — courier live certification** (Yalidine, Guepex, Yalitec, Easy&Speed, EcoTrack/NOEST presets, ZR Express v2, Maystro). For each courier and action: current provider-issued contract and auth scope; sandbox, demo, or explicitly authorized real credentials through protected secret storage; credential test, live Stop-Desk center sync, fee calculation, 69-wilaya and commune mapping, shipment create, 100×150mm A6 Code128B label print, track, and edit/cancel/return/pickup where supported; duplicate and ambiguous-success handling (including mobile direct-dispatch reconciliation); sanitized evidence with limitations.

**FRC-6 — first revenue and first customer.** High-touch assisted deployment whose actual commerce and courier combination has passed applicable FRC-1 through FRC-5 rows, with plain scope and limitation disclosure, valid customer-online licensing authority (FD-066), `#230` satisfied (or explicit bounded offline exception), and settled support, recovery, data-portability, and refund terms.

## Gates that stay open

**Performance and reliability.** The budgets of the closed `#226` remain regression criteria across desktop cold start, navigation, search, low-end 4 GB / HDD behavior, and storefront Core Web Vitals (`shop.css` < 10 KB gz, `shop.js` < 9.1 KB gz).

**Connected platform (`#230`).** The owned production hostname (`sahelflow.com`) is provisioned. Still required: resilient primary/recovery ingress; bounded DNS/TCP/TLS/HTTP diagnostics and timeouts; representative Algerian fixed and mobile network evidence; clean install, trial, recovery, reinstall, replay, expiry, clock, and key-rotation proof; exact signed installed Windows proof.

**Stable** requires: FRC Required capability and journey closure; Founder-selected live-certified provider launch set; `#230` closed; representative Algerian seller beta with live storefronts and paired mobile companions; independent security and privacy review including Law 18-07; recovery and incident drills; supported-Windows compatibility evidence; rollout, support, monitoring, and rollback readiness; zero unresolved launch-blocking P0/P1; explicit Founder promotion.

## Delivery discipline

For every package: audit affected authority, consumers, tests, and evidence; branch from current protected `main`; run targeted checks while implementing; freeze one exact head; pass risk-selected CI (desktop or isolated mobile); complete adversarial review and close findings; expected-head merge; verify the durable tree; keep automated, installed, live-provider, and customer evidence strictly distinct.
