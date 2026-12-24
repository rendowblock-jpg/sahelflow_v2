import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("production licensing authority inventory", () => {
  it("uses direct native SMBIOS binding without raw browser or shell identity", () => {
    const nativeBinding = read("src-tauri/src/device_binding.rs");
    const tauri = read("src-tauri/src/lib.rs");
    expect(nativeBinding).toContain("GetSystemFirmwareTable");
    expect(nativeBinding).toContain("sahelflow.device-binding.v1");
    expect(tauri).toContain('\"SF_DEVICE_BINDING\"');
    expect(tauri).not.toContain("Get-CimInstance");
    expect(tauri).not.toContain("MachineGuid");
    expect(existsSync(join(process.cwd(), "src/lib/license/machine-id.ts"))).toBe(false);
  });

  it("removes self-issued, browser-persisted and shop-setting license authority", () => {
    expect(existsSync(join(process.cwd(), "src/lib/license/license-client.ts"))).toBe(false);
    expect(read("src/stores/license-store.ts")).not.toContain("persist(");
    expect(read("src/lib/license/license-authority.ts")).not.toContain("active_license_status");
    expect(read("src/app/api/license/sync/route.ts")).not.toContain("prisma.setting");
  });

  it("keeps permanent signing offline and trial signing in the bounded worker", () => {
    const signer = read("scripts/sign-license-entitlement.ts");
    const worker = read("control-plane/licensing/worker.ts");
    expect(signer).toContain('claims.issuer !== "founder-offline"');
    expect(signer).toContain("Permanent private key must remain outside the repository");
    expect(worker).toContain("TRIAL_PRIVATE_KEY_PKCS8");
    expect(worker).not.toContain("PERMANENT_PRIVATE");
  });

  it("version-binds the Founder offline checkpoint while customer releases still fail closed", () => {
    const build = read("src-tauri/build.rs");
    const tauri = read("src-tauri/src/lib.rs");
    const release = read(".github/workflows/release.yml");
    const versionAuthority = read("sahelflow.version.json");
    const versionAudit = read("scripts/sf-version.ts");
    const statusRoute = read("src/app/api/license/status/route.ts");
    const trialRoute = read("src/app/api/license/trial/route.ts");
    const licensePanel = read("src/components/settings/license-panel.tsx");
    for (const name of ["SF_LICENSE_SERVICE_URL", "SF_LICENSE_TRIAL_PUBLIC_KEYS", "SF_LICENSE_PERMANENT_PUBLIC_KEYS"]) {
      expect(build).toContain(`\"${name}\"`);
      expect(tauri).toContain(`env!(\"${name}\")`);
    }
    expect(build).toContain("required_release_value(name)");
    expect(build).toContain("configured_service_urls");
    expect(build).toContain("split('|')");
    expect(build).toContain("primary and recovery HTTPS origins");
    expect(build).toContain("workers.dev must not be packaged");
    expect(build).toContain("production trial primary and recovery origins must be distinct");
    expect(build).toContain("configured_owned_host_suffix");
    expect(build).toContain("../sahelflow.version.json");
    expect(build).toContain("std::net::IpAddr");
    expect(build).toContain("public DNS hostnames, not IP/reserved/private-style destinations");
    expect(build).toContain("provisioned SahelFlow-owned host suffix");
    expect(versionAuthority).toContain('\"version\": \"1.0.0-internal.56\"');
    expect(versionAuthority).toContain('\"releaseMode\": \"customer-online\"');
    expect(versionAuthority).toContain('\"authorityDecision\": \"FD-088\"');
    expect(versionAuthority).toContain('\"ownedHostSuffix\": \"sahelflow.com\"');
    expect(versionAudit).toContain("founder-offline-only licensing is authorized only for Internal.15/FD-032, Internal.16/FD-034, Internal.17/FD-036, Internal.18/FD-037, Internal.19/FD-038, Internal.20/FD-039, Internal.21/FD-040, Internal.22/FD-041, Internal.23/FD-042, Internal.24/FD-043, Internal.25/FD-044, Internal.26/FD-046, Internal.27/FD-047, Internal.28/FD-049, Internal.29/FD-050, Internal.30/FD-051, Internal.31/FD-053, Internal.32/FD-055, Internal.33/FD-056, Internal.34/FD-057, Internal.35/FD-058, Internal.36/FD-059, Internal.37/FD-060, or Internal.38/FD-062, or Internal.39/FD-065 on the internal channel with no owned host suffix");
    expect(build).toContain('Some(\"1.0.0-internal.15\"), Some(\"FD-032\")');
    expect(build).toContain('Some(\"1.0.0-internal.16\"), Some(\"FD-034\")');
    expect(build).toContain('Some(\"1.0.0-internal.17\"), Some(\"FD-036\")');
    expect(build).toContain('Some(\"1.0.0-internal.18\"), Some(\"FD-037\")');
    expect(build).toContain('Some(\"1.0.0-internal.19\"), Some(\"FD-038\")');
    expect(build).toContain('Some(\"1.0.0-internal.20\"), Some(\"FD-039\")');
    expect(build).toContain('Some(\"1.0.0-internal.21\"), Some(\"FD-040\")');
    expect(build).toContain('Some(\"1.0.0-internal.22\"), Some(\"FD-041\")');
    expect(build).toContain('Some(\"1.0.0-internal.23\"), Some(\"FD-042\")');
    expect(build).toContain('Some(\"1.0.0-internal.24\"), Some(\"FD-043\")');
    expect(build).toContain('Some(\"1.0.0-internal.25\"), Some(\"FD-044\")');
    expect(build).toContain('Some(\"1.0.0-internal.26\"), Some(\"FD-046\")');
    expect(build).toContain('Some(\"1.0.0-internal.27\"), Some(\"FD-047\")');
    expect(build).toContain('Some(\"1.0.0-internal.28\"), Some(\"FD-049\")');
    expect(build).toContain("founder-offline-only licensing is authorized only for exact FD-032/Internal.15, FD-034/Internal.16, FD-036/Internal.17, FD-037/Internal.18, FD-038/Internal.19, FD-039/Internal.20, FD-040/Internal.21, FD-041/Internal.22, FD-042/Internal.23, FD-043/Internal.24, FD-044/Internal.25, FD-046/Internal.26, FD-047/Internal.27, FD-049/Internal.28, FD-050/Internal.29, FD-051/Internal.30, FD-053/Internal.31, FD-055/Internal.32, FD-056/Internal.33, FD-057/Internal.34, FD-058/Internal.35, FD-059/Internal.36, FD-060/Internal.37, or FD-062/Internal.38, or FD-065/Internal.39");
    expect(build).toContain("Founder-only offline checkpoints must not package SF_LICENSE_SERVICE_URL");
    expect(build).toContain("cargo:rustc-env=SF_LICENSE_SERVICE_URL=");
    expect(build).toContain("customer-online releases require SF_LICENSE_SERVICE_URL");
    expect(build).toContain('std::env::var(\"GITHUB_WORKFLOW\")');
    expect(build).toContain('\"CI\" | \"Native source contract\" | \"Windows Rust release parity\"');
    expect(build).toContain('routes == [\"https://license.invalid\"]');
    expect(build).toContain("validate_keyring");
    expect(release).toContain("name: Build Signed Internal Windows Update");
    expect(release).toContain("SF_LICENSE_SERVICE_URL: ${{ secrets.SF_LICENSE_SERVICE_URL || vars.SF_LICENSE_SERVICE_URL }}");
    expect(release).toContain("'SF_LICENSE_SERVICE_URL=' >> $env:GITHUB_ENV");
    expect(release).toContain("exact FD-032/Internal.15, FD-034/Internal.16, FD-036/Internal.17, FD-037/Internal.18, FD-038/Internal.19, FD-039/Internal.20, FD-040/Internal.21, FD-041/Internal.22, FD-042/Internal.23, FD-043/Internal.24, FD-044/Internal.25, FD-046/Internal.26, FD-047/Internal.27, FD-049/Internal.28, FD-050/Internal.29, FD-051/Internal.30, FD-053/Internal.31, FD-055/Internal.32, FD-056/Internal.33, FD-057/Internal.34, FD-058/Internal.35, FD-059/Internal.36, FD-060/Internal.37, or FD-062/Internal.38, or FD-065/Internal.39");
    expect(statusRoute).toContain("onlineTrialAvailable:");
    expect(trialRoute).toContain("LICENSE_TRIAL_DISABLED_FOR_FOUNDER_CHECKPOINT");
    expect(licensePanel).toContain("projection?.onlineTrialAvailable === true");
    expect(licensePanel).toContain('t(\"license.founderOfflineCheckpoint\")');
    expect(build).not.toContain('\"Build Signed Internal Windows Update\" |');
  });

  it("keeps the production worker off workers.dev and makes health prove issuance readiness", () => {
    const wrangler = read("control-plane/licensing/wrangler.toml.example");
    const worker = read("control-plane/licensing/worker.ts");
    const schema = read("control-plane/licensing/schema.sql");
    expect(wrangler).toContain("workers_dev = false");
    expect(wrangler).toContain("[observability]");
    expect(wrangler).toContain("enabled = true");
    expect(wrangler).toContain("SF_LICENSE_TRIAL_PUBLIC_KEYS =");
    expect(worker).toContain('url.pathname === "/healthz"');
    expect(worker).toContain('\"SELECT device_binding, license_id, issued_at, expires_at FROM trial_entitlement LIMIT 1\"');
    expect(worker).toContain('\"SELECT sql FROM sqlite_master WHERE type = \'table\' AND name = \'trial_entitlement\'\"');
    expect(worker).toContain("assertTrialSchemaDefinition");
    expect(worker).toContain('\"device_binding text primary key not null\"');
    expect(worker).toContain('\"license_id text unique not null\"');
    expect(worker).toContain("trialConfiguration(environment)");
    expect(worker).toContain("publishedTrialPublicKey");
    expect(worker).toContain("assertTrialSignerIdentity");
    expect(worker).toContain("importTrialPublicKey");
    expect(worker).toContain("TRIAL_PRIVATE_KEY_PKCS8 does not match SF_LICENSE_TRIAL_PUBLIC_KEYS[TRIAL_KEY_ID]");
    expect(worker).toContain("TRIAL_KEY_ID is absent from SF_LICENSE_TRIAL_PUBLIC_KEYS");
    expect(worker).toContain("TRIAL_KEY_ID_PATTERN");
    expect(worker).toContain("TRIAL_MEMBER_LIMIT, \"TRIAL_MEMBER_LIMIT\", 25");
    expect(schema).toContain("CREATE TABLE IF NOT EXISTS licensing_readiness");
    expect(schema).toContain("probe_key TEXT PRIMARY KEY NOT NULL");
    expect(worker).toContain("INSERT INTO licensing_readiness (probe_key, observed_at)");
    expect(worker).toContain("ON CONFLICT(probe_key) DO UPDATE");
    expect(worker).toContain("await assertD1WriteReadiness(environment)");
    expect(worker).toContain("D1 licensing readiness write failed");
    expect(worker).toContain('RATE_LIMITER_HEALTH_KEY = \"health:licensing-readiness\"');
    expect(worker).toContain("await limitForKey(environment, healthRateKey)");
    expect(worker).toContain("await limitForKey(environment, `trial-ip:${clientIp}`)");
    expect(worker).toContain("TRIAL_RATE_LIMITER binding is unavailable");
    expect(worker).toContain("const signingKey = await assertTrialSignerIdentity(environment)");
    expect(worker).toContain("signature: await signTrial(claims, signingKey)");
    expect(worker).toContain('return json({ status: \"unavailable\" }, 503)');
  });

  it("anchors trial time outside replayable AppData before starting the server", () => {
    const anchor = read("src-tauri/src/license_clock.rs");
    const tauri = read("src-tauri/src/lib.rs");
    const authority = read("src/lib/license/license-authority.ts");
    const nativeAuthority = read("src/lib/license/native-commercial-authority.ts");
    expect(anchor).toContain("HKEY_CURRENT_USER");
    expect(anchor).toContain("CryptProtectData");
    expect(anchor).toContain("CryptUnprotectData");
    expect(anchor).not.toContain("authority_file_exists");
    expect(anchor).toContain("start_runtime_observer");
    expect(anchor).toContain("RUNTIME_OBSERVE_INTERVAL");
    expect(anchor).toContain("minimum_revocation_epoch");
    expect(anchor).toContain("minimum_permanent_recovery_epoch");
    expect(anchor).toContain("permanent_recovery_challenge");
    expect(anchor).toContain("process_revocation_requests");
    expect(anchor).toContain("installation_authority_preexists");
    expect(anchor).toContain("observe(&device_binding, true)");
    expect(tauri).toContain("license_clock::start_runtime_observer");
    expect(tauri).toContain('\"SF_LICENSE_REVOCATION_FLOOR\"');
    expect(tauri).toContain('\"SF_LICENSE_MINIMUM_PERMANENT_RECOVERY_EPOCH\"');
    expect(authority).toContain("advanceNativeRevocationFloor");
    expect(authority).toContain("nativeRevocationFloor");
    expect(nativeAuthority).toContain("timingSafeEqual");
    expect(nativeAuthority).toContain("REQUEST_MAC_DOMAIN");
    expect(nativeAuthority).toContain("initializePermanentRecovery");
    expect(nativeAuthority).toContain('process.env.SF_LICENSE_CLOCK_ANCHOR_STATUS = \"ready\"');
    expect(authority).toContain("LICENSE_ENTITLEMENT_DOWNGRADE");
    expect(authority).toContain("LICENSE_RECOVERY_CHALLENGE_REQUIRED");
    expect(authority).toContain('reconcileExpiredOnlineTrial =');
    expect(authority).toContain("reconcileInstalledPermanent");
    const licensePanel = read("src/components/settings/license-panel.tsx");
    expect(licensePanel).toContain("minimumPermanentRecoveryEpoch");
    expect(licensePanel).toContain("permanentActivationAvailable = !valid || !permanent");
    expect(licensePanel).toContain("{permanentActivationAvailable && (");
    const trialRoute = read("src/app/api/license/trial/route.ts");
    expect(trialRoute).toContain("nativeAuthorityNeedsOnlineInitialization");
    expect(trialRoute).toContain("allowOnlineTrialInitialization: true");
    expect(tauri).toContain('\"SF_LICENSE_CLOCK_ANCHOR_MS\"');
    expect(tauri).toContain('\"SF_LICENSE_CLOCK_ANCHOR_STATUS\"');
    expect(authority).toContain("highestObservedAt(lastObservedAt, permitsClockRecovery)");
  });

  it("gates protected server rendering and background provider effects", () => {
    const rootLayout = read("src/app/layout.tsx");
    const dashboardLayout = read("src/app/(dashboard)/layout.tsx");
    const whatsAppWorker = read("src/lib/whatsapp/outbox-worker.ts");
    const courierWorker = read("src/lib/delivery/outbox-worker.ts");
    expect(rootLayout).not.toContain("<LicenseBoundary>");
    expect(dashboardLayout).toContain("getLicenseAuthorityProjection");
    expect(dashboardLayout.indexOf("if (!licenseValid)")).toBeLessThan(dashboardLayout.indexOf("{children}"));

    const whatsAppEntitlement = whatsAppWorker.indexOf("requireLicenseEntitlement");
    expect(whatsAppEntitlement).toBeGreaterThanOrEqual(0);
    for (const effectMarker of [
      "await drainDueWhatsAppEffects(context",
      "await reconcileQueuedWhatsAppMediaFetches(context",
      "await drainDueWhatsAppMediaFetches(context",
    ]) {
      const effectIndex = whatsAppWorker.indexOf(effectMarker);
      expect(effectIndex).toBeGreaterThan(whatsAppEntitlement);
    }

    expect(courierWorker.indexOf("requireLicenseEntitlement")).toBeLessThan(courierWorker.indexOf("drainDueCourierBookings({"));
  });
});
