#!/usr/bin/env bun

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

type VersionAuthority = {
  version: string;
  windowsMsiVersion: string;
  channel: string;
  licensing: {
    releaseMode: string;
    authorityDecision: string | null;
    ownedHostSuffix: string | null;
  };
  runtimeProtocolVersion: number;
  shopRegistryFormatVersion: number;
};

const root = resolve(process.env.SF_REPO_DIR ?? process.cwd());
const authority = JSON.parse(readFileSync(resolve(root, "sahelflow.version.json"), "utf8")) as VersionAuthority;
const packageVersion = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as { version: string };
const tauriVersion = JSON.parse(readFileSync(resolve(root, "src-tauri", "tauri.conf.json"), "utf8")) as {
  version: string;
  bundle?: { windows?: { wix?: { version?: string } } };
};
const cargo = readFileSync(resolve(root, "src-tauri", "Cargo.toml"), "utf8");
const cargoVersion = /^version\s*=\s*"([^"]+)"/m.exec(cargo)?.[1];
const runtimeProtocol = readFileSync(resolve(root, "src-tauri", "src", "runtime_protocol.rs"), "utf8");
const protocolVersion = /RUNTIME_PROTOCOL_VERSION:\s*u8\s*=\s*(\d+)/.exec(runtimeProtocol)?.[1];
const shopRegistry = readFileSync(resolve(root, "src", "lib", "shops", "index.ts"), "utf8");
const shopRegistryFormatVersion = /SHOP_REGISTRY_FORMAT_VERSION\s*=\s*(\d+)/.exec(shopRegistry)?.[1];
const migrationCoordinator = readFileSync(resolve(root, "src-tauri", "src", "migration_coordinator.rs"), "utf8");
const nativeShopRegistryFormatVersion = /const REGISTRY_FORMAT_VERSION:\s*u8\s*=\s*(\d+)/.exec(migrationCoordinator)?.[1];

const observed = [
  ["package.json", packageVersion.version],
  ["src-tauri/Cargo.toml", cargoVersion],
  ["src-tauri/tauri.conf.json", tauriVersion.version],
] as const;

const windowsMsiVersion = tauriVersion.bundle?.windows?.wix?.version;
let failed = false;
for (const [file, version] of observed) {
  if (version !== authority.version) {
    console.error(`${file}: expected ${authority.version}, found ${version ?? "missing"}`);
    failed = true;
  }
}
if (windowsMsiVersion !== authority.windowsMsiVersion) {
  console.error(`Windows MSI version: expected ${authority.windowsMsiVersion}, found ${windowsMsiVersion ?? "missing"}`);
  failed = true;
}

const internalVersion = /^(\d+)\.(\d+)\.(\d+)-internal\.(\d+)$/.exec(authority.version);
const msiParts = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(authority.windowsMsiVersion);
if (!internalVersion || !msiParts) {
  console.error("version authority must map an internal SemVer to a four-part MSI version");
  failed = true;
} else {
  const numericMsiParts = msiParts.slice(1).map(Number);
  const msiLimits = [255, 255, 65_535, 65_535];
  if (numericMsiParts.some((part, index) => part > msiLimits[index]!)) {
    console.error(`Windows MSI version ${authority.windowsMsiVersion} exceeds MSI field limits`);
    failed = true;
  }
  if (internalVersion.slice(1).join(".") !== msiParts.slice(1).join(".")) {
    console.error(`Windows MSI version ${authority.windowsMsiVersion} does not preserve ${authority.version}`);
    failed = true;
  }
}
if (Number(protocolVersion) !== authority.runtimeProtocolVersion) {
  console.error(`runtime protocol: expected ${authority.runtimeProtocolVersion}, found ${protocolVersion ?? "missing"}`);
  failed = true;
}
if (Number(shopRegistryFormatVersion) !== authority.shopRegistryFormatVersion) {
  console.error(`shop registry TypeScript authority: expected ${authority.shopRegistryFormatVersion}, found ${shopRegistryFormatVersion ?? "missing"}`);
  failed = true;
}
if (Number(nativeShopRegistryFormatVersion) !== authority.shopRegistryFormatVersion) {
  console.error(`shop registry native authority: expected ${authority.shopRegistryFormatVersion}, found ${nativeShopRegistryFormatVersion ?? "missing"}`);
  failed = true;
}

const founderOfflineCheckpoint =
  authority.channel === "internal" &&
  authority.licensing?.releaseMode === "founder-offline-only" &&
  authority.licensing?.ownedHostSuffix === null &&
  ((authority.version === "1.0.0-internal.15" && authority.licensing?.authorityDecision === "FD-032") ||
    (authority.version === "1.0.0-internal.16" && authority.licensing?.authorityDecision === "FD-034") ||
    (authority.version === "1.0.0-internal.17" && authority.licensing?.authorityDecision === "FD-036") ||
    (authority.version === "1.0.0-internal.18" && authority.licensing?.authorityDecision === "FD-037") ||
    (authority.version === "1.0.0-internal.19" && authority.licensing?.authorityDecision === "FD-038") ||
    (authority.version === "1.0.0-internal.20" && authority.licensing?.authorityDecision === "FD-039") ||
    (authority.version === "1.0.0-internal.21" && authority.licensing?.authorityDecision === "FD-040") ||
    (authority.version === "1.0.0-internal.22" && authority.licensing?.authorityDecision === "FD-041") ||
    (authority.version === "1.0.0-internal.23" && authority.licensing?.authorityDecision === "FD-042") ||
    (authority.version === "1.0.0-internal.24" && authority.licensing?.authorityDecision === "FD-043") ||
    (authority.version === "1.0.0-internal.25" && authority.licensing?.authorityDecision === "FD-044") ||
    (authority.version === "1.0.0-internal.26" && authority.licensing?.authorityDecision === "FD-046") ||
    (authority.version === "1.0.0-internal.27" && authority.licensing?.authorityDecision === "FD-047") ||
    (authority.version === "1.0.0-internal.28" && authority.licensing?.authorityDecision === "FD-049") ||
    (authority.version === "1.0.0-internal.29" && authority.licensing?.authorityDecision === "FD-050") ||
    (authority.version === "1.0.0-internal.30" && authority.licensing?.authorityDecision === "FD-051") ||
    (authority.version === "1.0.0-internal.31" && authority.licensing?.authorityDecision === "FD-053") ||
    (authority.version === "1.0.0-internal.32" && authority.licensing?.authorityDecision === "FD-055") ||
    (authority.version === "1.0.0-internal.33" && authority.licensing?.authorityDecision === "FD-056") ||
    (authority.version === "1.0.0-internal.34" && authority.licensing?.authorityDecision === "FD-057") ||
    (authority.version === "1.0.0-internal.35" && authority.licensing?.authorityDecision === "FD-058") ||
    (authority.version === "1.0.0-internal.36" && authority.licensing?.authorityDecision === "FD-059") ||
    (authority.version === "1.0.0-internal.37" && authority.licensing?.authorityDecision === "FD-060") ||
    (authority.version === "1.0.0-internal.38" && authority.licensing?.authorityDecision === "FD-062") ||
    (authority.version === "1.0.0-internal.39" && authority.licensing?.authorityDecision === "FD-065"));
if (authority.licensing?.releaseMode === "founder-offline-only") {
  if (!founderOfflineCheckpoint) {
    console.error("founder-offline-only licensing is authorized only for Internal.15/FD-032, Internal.16/FD-034, Internal.17/FD-036, Internal.18/FD-037, Internal.19/FD-038, Internal.20/FD-039, Internal.21/FD-040, Internal.22/FD-041, Internal.23/FD-042, Internal.24/FD-043, Internal.25/FD-044, Internal.26/FD-046, Internal.27/FD-047, Internal.28/FD-049, Internal.29/FD-050, Internal.30/FD-051, Internal.31/FD-053, Internal.32/FD-055, Internal.33/FD-056, Internal.34/FD-057, Internal.35/FD-058, Internal.36/FD-059, Internal.37/FD-060, or Internal.38/FD-062, or Internal.39/FD-065 on the internal channel with no owned host suffix");
    failed = true;
  }
} else if (authority.licensing?.releaseMode === "customer-online") {
  const internalNum = internalVersion ? Number(internalVersion[4]) : Number.NaN;
  const isInternal52Plus =
    internalVersion !== null &&
    internalVersion[1] === "1" &&
    internalVersion[2] === "0" &&
    internalVersion[3] === "0" &&
    Number.isSafeInteger(internalNum) &&
    internalNum >= 52;
  const customerLaunch =
    authority.channel === "internal" &&
    isInternal52Plus &&
    authority.licensing?.authorityDecision === "FD-088" &&
    authority.licensing?.ownedHostSuffix === "sahelflow.com";
  if (!customerLaunch) {
    console.error("customer-online licensing is authorized only for exact FD-088/Internal.52+ on the internal channel with owned host sahelflow.com");
    failed = true;
  }
  if (typeof authority.licensing.ownedHostSuffix !== "string" || authority.licensing.ownedHostSuffix.trim() === "") {
    console.error("customer-online licensing requires a provisioned ownedHostSuffix");
    failed = true;
  }
} else {
  console.error(`unsupported licensing.releaseMode ${authority.licensing?.releaseMode ?? "missing"}`);
  failed = true;
}

if (failed) process.exit(1);
console.log(`SahelFlow ${authority.version}; MSI ${authority.windowsMsiVersion}; runtime protocol ${authority.runtimeProtocolVersion}; shop registry ${authority.shopRegistryFormatVersion}; authority synchronized`);
