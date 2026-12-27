# SahelFlow documentation

This directory is the documentation authority for SahelFlow (Windows Desktop Operations OS, Cloudflare Hosted Storefronts & Control Plane, and the standalone Native Android Companion APK). Superseded material is deleted, not archived: git history is the record. Rules for agents are in [`../AGENTS.md`](../AGENTS.md). Live facts (latest release tags, open pull requests, `main` tip, issues, CI results) are never copied into static documents; `../AGENTS.md` lists where to read each one.

## Where things live

| Need | Read |
|---|---|
| What the Founder has installed, current shipped scope, non-claims, open decisions | `system/CURRENT_STATE.md` |
| Order of work to live pairing, hosted launch, First Revenue Certification, and Stable | `system/ROADMAP.md` |
| Research, review, CI (desktop + isolated mobile), evidence, and release process | `operations/WORKFLOW.md` |
| Founder decisions (FD-001 through FD-094) | `product/DECISIONS.md` |
| Product promise, entitlements, commercial boundaries, mobile & storefront contract | `product/PRODUCT.md` |
| Experience contract, journeys, page-completion rules | `product/EXPERIENCE.md` |
| The interface & atmospheric theme system every desktop and mobile surface conforms to | `product/INTERFACE_SYSTEM.md` |
| Engineering invariants, system planes (Desktop, Cloud, Storefront, Mobile APK) | `system/ARCHITECTURE.md` |
| Per-release history (Desktop internal releases & Mobile APK releases) | `../CHANGELOG.md` |
| Evidence ledgers (WhatsApp inbox, AI/order extraction, FRC-3 journeys, MCP surface, CodFlow extraction) | `operations/*_LEDGER.md`, `operations/CODFLOW_EXTRACTION_REGISTER.md` |
| Principal engineering audit (2026-12-27) and 75-finding remediation plan (`A`–`H`) | `operations/PRINCIPAL_AUDIT_2026_12_27.md`, `operations/AUDIT_REMEDIATION_PLAN.md` |
| Source-level transformation track and evidence-closed rows | `operations/TRANSFORMATION_REGISTER.md` |
| Research and adopted findings | `research/RESEARCH.md`, `research/CODFLOW_EXTRACTION.md` |
| Security, threat models, Law 18-07 mapping, and privacy inventory | `security/`, `privacy/` |

## Reading order

1. `system/CURRENT_STATE.md`
2. `system/ROADMAP.md`
3. `operations/WORKFLOW.md`
4. Then only what the task touches: `product/PRODUCT.md`, `product/EXPERIENCE.md`, `product/DECISIONS.md`, `system/ARCHITECTURE.md`; the ledger for the area (WhatsApp, AI, FRC-3) when its evidence is in scope; `product/INTERFACE_SYSTEM.md` and `operations/TRANSFORMATION_REGISTER.md` for interface work.

Reading order is not authority order. The authority order is in `../AGENTS.md`: a newer explicit Founder decision outranks every lower document for the choice it changes, and protected GitHub source, exact Actions evidence, and signed releases outrank stale chat summaries.

## Security evidence

`security/phase4-vulnerability-triage.json` records accepted dispositions only (CycloneDX VEX input). An empty findings list means no exception was accepted; it never says an exact head is vulnerability-free. The only machine-proven audit truth for an exact head is the blocking `bun audit --production` check in CI. The SBOM and VEX are generated deterministically by `scripts/generate-phase4-evidence.ts`, which also hashes `privacy/phase4-data-inventory.json` and the five files in `security/`, and `scripts/verify-phase4-closure.ts` re-verifies them. Those file paths are fixed; their contents can change.

## Keeping this clean

`MANIFEST.json` in this directory lists every allowed document with a byte ceiling. The audit (`bun run sf-audit`) fails on an unlisted or missing document, a document over its ceiling, a cited file that does not exist, a decision id that `product/DECISIONS.md` does not define, and a release name in a document that is not allowed to name one. When a document is added, renamed, or must grow, update `MANIFEST.json` in the same pull request and state why. Allowances for the last three rules may only shrink.
