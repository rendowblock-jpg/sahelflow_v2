import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

import { diagnostics } from "./diagnostics-log";

const DOCUMENT_FORMAT_VERSION = 1 as const;
const ALGORITHM = "windows-dpapi-current-user" as const;
const PURPOSE = "sahelflow-whatsapp-sidecar-storage-v1" as const;
const AUTH_SUBKEY_PURPOSE = "sahelflow/whatsapp/auth-state/v1";
const SPOOL_SUBKEY_PURPOSE = "sahelflow/whatsapp/inbound-spool/v2";
const DOCUMENT_FILE = "whatsapp-sidecar-storage-authority.json";
const CANDIDATE_FILE = "whatsapp-sidecar-storage-authority.candidate.json";
const DEV_KEY_FILE = "whatsapp-sidecar-storage.dev.key";
const MAX_DOCUMENT_BYTES = 64 * 1024;
const DPAPI_PROCESS_TIMEOUT_MS = 30_000;
const HEX_32 = /^[0-9a-f]{32}$/i;
const HEX_64 = /^[0-9a-f]{64}$/i;

interface InstallationIdentity {
  workspaceId: string;
  installationId: string;
}

interface ProtectedStorageDocument {
  formatVersion: typeof DOCUMENT_FORMAT_VERSION;
  algorithm: typeof ALGORITHM;
  purpose: typeof PURPOSE;
  workspaceId: string;
  installationId: string;
  keyId: string;
  protectedPayloadBase64: string;
  documentSha256: string;
}

const DPAPI_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$payload = [System.Console]::In.ReadToEnd() | ConvertFrom-Json
$workspace = ([string]$payload.workspaceId).ToLowerInvariant()
$installation = ([string]$payload.installationId).ToLowerInvariant()
$nullChar = [char]0
$domain = "sahelflow.whatsapp.sidecar.dpapi.v1" + $nullChar + $workspace + $nullChar + $installation
$domainBytes = [System.Text.Encoding]::UTF8.GetBytes($domain)
$sha = [System.Security.Cryptography.SHA256]::Create()
try {
  $entropy = $sha.ComputeHash($domainBytes)
} finally {
  $sha.Dispose()
  [System.Array]::Clear($domainBytes, 0, $domainBytes.Length)
}
$data = [System.Convert]::FromBase64String([string]$payload.dataBase64)
try {
  if ([string]$payload.operation -eq 'protect') {
    $result = [System.Security.Cryptography.ProtectedData]::Protect(
      $data,
      $entropy,
      [System.Security.Cryptography.DataProtectionScope]::CurrentUser
    )
  } elseif ([string]$payload.operation -eq 'unprotect') {
    $result = [System.Security.Cryptography.ProtectedData]::Unprotect(
      $data,
      $entropy,
      [System.Security.Cryptography.DataProtectionScope]::CurrentUser
    )
  } else {
    throw 'invalid operation'
  }
  try {
    [System.Console]::Out.Write([System.Convert]::ToBase64String($result))
  } finally {
    [System.Array]::Clear($result, 0, $result.Length)
  }
} finally {
  [System.Array]::Clear($data, 0, $data.Length)
  [System.Array]::Clear($entropy, 0, $entropy.Length)
}
`;

function dataDirectory(): string {
  return resolve(process.env.SF_DATA_DIR ?? join(process.cwd(), "data"));
}

function systemDirectory(): string {
  return join(dataDirectory(), "system");
}

function documentPath(): string {
  return join(systemDirectory(), DOCUMENT_FILE);
}

function candidatePath(): string {
  return join(systemDirectory(), CANDIDATE_FILE);
}

function devKeyPath(): string {
  return join(dataDirectory(), DEV_KEY_FILE);
}

function registryPath(): string {
  return join(dataDirectory(), "shop-registry.json");
}

function productionMode(): boolean {
  return process.env.NODE_ENV === "production";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function assertSafePath(path: string, expected: "file" | "directory" | "missing-ok"): void {
  try {
    const metadata = lstatSync(path);
    if (metadata.isSymbolicLink()) {
      throw new Error("WhatsApp protected storage authority contains a symbolic link");
    }
    if (expected === "file" && !metadata.isFile()) {
      throw new Error("WhatsApp protected storage authority is not a regular file");
    }
    if (expected === "directory" && !metadata.isDirectory()) {
      throw new Error("WhatsApp protected storage authority is not a directory");
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" && expected === "missing-ok") return;
    throw error;
  }
}

function ensureDirectory(path: string): void {
  if (existsSync(path)) {
    assertSafePath(path, "directory");
    return;
  }
  mkdirSync(path, { recursive: true, mode: 0o700 });
  assertSafePath(path, "directory");
  try {
    chmodSync(path, 0o700);
  } catch {
    // Windows ACLs remain authoritative when POSIX chmod is unavailable.
  }
}

function syncParentDirectory(path: string): void {
  if (process.platform === "win32") return;
  const descriptor = openSync(dirname(path), "r");
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

function flushCommittedFile(path: string): void {
  const descriptor = openSync(path, "r+");
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

function writeFileDurable(path: string, content: string): void {
  ensureDirectory(dirname(path));
  assertSafePath(path, "missing-ok");
  const temporary = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const descriptor = openSync(temporary, "wx", 0o600);
  try {
    writeFileSync(descriptor, content, "utf8");
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  try {
    chmodSync(temporary, 0o600);
  } catch {
    // Windows ACLs remain authoritative when POSIX chmod is unavailable.
  }
  renameSync(temporary, path);
  flushCommittedFile(path);
  syncParentDirectory(path);
}

function parseFixedRoot(value: string, source: string): Buffer {
  const normalized = value.trim();
  if (!HEX_64.test(normalized)) {
    throw new Error(`${source} must contain exactly 64 hexadecimal characters`);
  }
  return Buffer.from(normalized, "hex");
}

function readInstallationIdentity(): InstallationIdentity {
  assertSafePath(registryPath(), "file");
  const raw = readFileSync(registryPath(), "utf8");
  if (Buffer.byteLength(raw, "utf8") > MAX_DOCUMENT_BYTES) {
    throw new Error("WhatsApp storage identity registry exceeds the size limit");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new Error("WhatsApp storage identity registry is unreadable");
  }
  if (!isRecord(parsed)) throw new Error("WhatsApp storage identity registry is invalid");
  if (
    parsed.formatVersion !== 2 ||
    typeof parsed.workspaceId !== "string" ||
    !HEX_32.test(parsed.workspaceId) ||
    typeof parsed.installationId !== "string" ||
    !HEX_32.test(parsed.installationId)
  ) {
    throw new Error("WhatsApp storage identity registry is invalid");
  }
  return {
    workspaceId: parsed.workspaceId.toLowerCase(),
    installationId: parsed.installationId.toLowerCase(),
  };
}

function powershellPath(): string {
  const windowsRoot = process.env.WINDIR ?? process.env.SystemRoot;
  if (!windowsRoot) {
    throw new Error("Windows protected storage runtime is unavailable");
  }
  const executable = join(
    windowsRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  if (!existsSync(executable)) {
    throw new Error("Windows protected storage runtime is unavailable");
  }
  return executable;
}

function safeProcessDiagnostic(value: string): string {
  return value
    .replace(/[A-Za-z0-9+/=]{64,}/g, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
}

function dpapi(
  operation: "protect" | "unprotect",
  data: Buffer,
  identity: InstallationIdentity,
): Buffer {
  if (process.platform !== "win32") {
    throw new Error("Packaged WhatsApp protected storage requires Windows DPAPI");
  }
  const input = JSON.stringify({
    operation,
    workspaceId: identity.workspaceId,
    installationId: identity.installationId,
    dataBase64: data.toString("base64"),
  });
  const result = spawnSync(
    powershellPath(),
    ["-NoProfile", "-NonInteractive", "-Command", DPAPI_SCRIPT],
    {
      input,
      encoding: "utf8",
      windowsHide: true,
      timeout: DPAPI_PROCESS_TIMEOUT_MS,
      maxBuffer: 64 * 1024,
    },
  );
  if (result.error || result.status !== 0 || !result.stdout) {
    const diagnostic = safeProcessDiagnostic(
      [result.error?.message, result.stderr]
        .filter((entry): entry is string => typeof entry === "string" && entry.length > 0)
        .join(" | "),
    );
    throw new Error(
      diagnostic
        ? `Windows protected WhatsApp storage operation failed: ${diagnostic}`
        : "Windows protected WhatsApp storage operation failed",
    );
  }
  const encoded = result.stdout.trim();
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    throw new Error("Windows protected WhatsApp storage returned invalid data");
  }
  const output = Buffer.from(encoded, "base64");
  if (output.length === 0 || output.toString("base64") !== encoded) {
    output.fill(0);
    throw new Error("Windows protected WhatsApp storage returned invalid data");
  }
  return output;
}

function keyId(root: Buffer): string {
  return createHash("sha256")
    .update("sahelflow.whatsapp.sidecar.storage-key-id.v1\0", "utf8")
    .update(root)
    .digest("hex");
}

function documentHash(document: Omit<ProtectedStorageDocument, "documentSha256">): string {
  return createHash("sha256")
    .update("sahelflow.whatsapp.sidecar.storage-document.v1\0", "utf8")
    .update(JSON.stringify(document), "utf8")
    .digest("hex");
}

function createDocument(root: Buffer, identity: InstallationIdentity): ProtectedStorageDocument {
  const protectedPayload = dpapi("protect", root, identity);
  try {
    const unsigned = {
      formatVersion: DOCUMENT_FORMAT_VERSION,
      algorithm: ALGORITHM,
      purpose: PURPOSE,
      workspaceId: identity.workspaceId,
      installationId: identity.installationId,
      keyId: keyId(root),
      protectedPayloadBase64: protectedPayload.toString("base64"),
    } as const;
    return {
      ...unsigned,
      documentSha256: documentHash(unsigned),
    };
  } finally {
    protectedPayload.fill(0);
  }
}

function parseDocument(raw: string, identity: InstallationIdentity): ProtectedStorageDocument {
  if (Buffer.byteLength(raw, "utf8") === 0 || Buffer.byteLength(raw, "utf8") > MAX_DOCUMENT_BYTES) {
    throw new Error("WhatsApp protected storage authority has invalid size");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new Error("WhatsApp protected storage authority is unreadable");
  }
  if (
    !isRecord(parsed) ||
    !exactKeys(parsed, [
      "formatVersion",
      "algorithm",
      "purpose",
      "workspaceId",
      "installationId",
      "keyId",
      "protectedPayloadBase64",
      "documentSha256",
    ]) ||
    parsed.formatVersion !== DOCUMENT_FORMAT_VERSION ||
    parsed.algorithm !== ALGORITHM ||
    parsed.purpose !== PURPOSE ||
    parsed.workspaceId !== identity.workspaceId ||
    parsed.installationId !== identity.installationId ||
    typeof parsed.keyId !== "string" ||
    !HEX_64.test(parsed.keyId) ||
    typeof parsed.protectedPayloadBase64 !== "string" ||
    typeof parsed.documentSha256 !== "string" ||
    !HEX_64.test(parsed.documentSha256)
  ) {
    throw new Error("WhatsApp protected storage authority is invalid");
  }
  const document = parsed as unknown as ProtectedStorageDocument;
  const expected = Buffer.from(
    documentHash({
      formatVersion: document.formatVersion,
      algorithm: document.algorithm,
      purpose: document.purpose,
      workspaceId: document.workspaceId,
      installationId: document.installationId,
      keyId: document.keyId,
      protectedPayloadBase64: document.protectedPayloadBase64,
    }),
    "hex",
  );
  const supplied = Buffer.from(document.documentSha256, "hex");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    throw new Error("WhatsApp protected storage authority integrity check failed");
  }
  return document;
}

function openDocument(path: string, identity: InstallationIdentity): Buffer {
  assertSafePath(path, "file");
  const document = parseDocument(readFileSync(path, "utf8"), identity);
  const ciphertext = Buffer.from(document.protectedPayloadBase64, "base64");
  if (
    ciphertext.length === 0 ||
    ciphertext.toString("base64") !== document.protectedPayloadBase64
  ) {
    ciphertext.fill(0);
    throw new Error("WhatsApp protected storage authority has invalid ciphertext");
  }
  const root = dpapi("unprotect", ciphertext, identity);
  ciphertext.fill(0);
  if (root.length !== 32 || keyId(root) !== document.keyId) {
    root.fill(0);
    throw new Error("WhatsApp protected storage authority authentication failed");
  }
  return root;
}

function verifyCommittedDocumentMatches(
  path: string,
  expected: ProtectedStorageDocument,
  identity: InstallationIdentity,
): boolean {
  assertSafePath(path, "file");
  const committed = parseDocument(readFileSync(path, "utf8"), identity);
  const expectedHash = Buffer.from(expected.documentSha256, "hex");
  const committedHash = Buffer.from(committed.documentSha256, "hex");
  const expectedPayload = Buffer.from(expected.protectedPayloadBase64, "utf8");
  const committedPayload = Buffer.from(committed.protectedPayloadBase64, "utf8");
  return (
    expectedHash.length === committedHash.length &&
    timingSafeEqual(expectedHash, committedHash) &&
    expectedPayload.length === committedPayload.length &&
    timingSafeEqual(expectedPayload, committedPayload)
  );
}

function recoverOrCreateProductionRoot(): Buffer {
  if (process.env.SF_WHATSAPP_STORAGE_KEY) {
    throw new Error("Packaged WhatsApp storage refuses raw key environment authority");
  }
  const identity = readInstallationIdentity();
  ensureDirectory(systemDirectory());
  const current = documentPath();
  const candidate = candidatePath();

  if (existsSync(current)) {
    const root = openDocument(current, identity);
    if (existsSync(candidate)) rmSync(candidate, { force: true });
    return root;
  }

  if (existsSync(candidate)) {
    assertSafePath(candidate, "file");
    const candidateDocument = parseDocument(readFileSync(candidate, "utf8"), identity);
    const root = openDocument(candidate, identity);
    renameSync(candidate, current);
    flushCommittedFile(current);
    syncParentDirectory(current);
    // Verify the committed file on disk matches the already DPAPI-verified candidate
    // byte-for-byte without paying a redundant synchronous powershell.exe DPAPI spawn.
    if (!verifyCommittedDocumentMatches(current, candidateDocument, identity)) {
      root.fill(0);
      throw new Error("WhatsApp protected storage recovery changed key authority");
    }
    return root;
  }

  const generated = randomBytes(32);
  try {
    const document = createDocument(generated, identity);
    writeFileDurable(candidate, `${JSON.stringify(document)}\n`);
    const verifiedCandidate = openDocument(candidate, identity);
    if (!timingSafeEqual(generated, verifiedCandidate)) {
      verifiedCandidate.fill(0);
      throw new Error("WhatsApp protected storage candidate failed verification");
    }
    renameSync(candidate, current);
    flushCommittedFile(current);
    syncParentDirectory(current);
    // The candidate ciphertext already passed full DPAPI unprotect verification above;
    // confirming the committed file's SHA-256 and ciphertext match avoids a 3rd DPAPI spawn.
    if (!verifyCommittedDocumentMatches(current, document, identity)) {
      verifiedCandidate.fill(0);
      throw new Error("WhatsApp protected storage commit failed verification");
    }
    return verifiedCandidate;
  } finally {
    generated.fill(0);
  }
}

function loadOrCreateDevelopmentRoot(): Buffer {
  const configured = process.env.SF_WHATSAPP_STORAGE_KEY;
  if (configured) return parseFixedRoot(configured, "SF_WHATSAPP_STORAGE_KEY");

  const path = devKeyPath();
  if (existsSync(path)) {
    assertSafePath(path, "file");
    return parseFixedRoot(readFileSync(path, "utf8"), path);
  }
  const generated = randomBytes(32);
  try {
    writeFileDurable(path, `${generated.toString("hex")}\n`);
    return Buffer.from(generated);
  } finally {
    generated.fill(0);
  }
}

function storageRoot(): Buffer {
  return productionMode()
    ? recoverOrCreateProductionRoot()
    : loadOrCreateDevelopmentRoot();
}

function deriveFromRoot(root: Buffer, purpose: string): Buffer {
  return createHmac("sha256", root).update(purpose, "utf8").digest();
}

// Unlocking the packaged storage root runs a synchronous powershell.exe that
// blocks the sidecar's event loop (Add-Type alone is slow on a low-end PC), and
// it used to run once when the spool opened and again at every connect. The two
// derived sub-keys are therefore resolved together, once per process, and kept
// only in this module's memory: never written to disk or logs, handed out as
// copies (callers wipe their own), and zeroed when the process exits. The root
// itself is wiped as soon as both sub-keys are derived. Both sub-keys already
// live in memory for the whole run (the spool and the auth state hold theirs),
// so this adds no new secret to the process. Development and test modes read a
// plain key and never spawn anything, so they are not cached.
interface DerivedStorageKeys {
  scope: string;
  auth: Buffer;
  spool: Buffer;
}

let derivedKeys: DerivedStorageKeys | null = null;
let exitHookRegistered = false;

/** Zero and drop the cached sub-keys. Runs at process exit. */
export function clearWhatsAppStorageKeyCache(): void {
  const current = derivedKeys;
  derivedKeys = null;
  if (!current) return;
  current.auth.fill(0);
  current.spool.fill(0);
}

function deriveSubkey(which: "auth" | "spool"): Buffer {
  if (!productionMode()) {
    const root = storageRoot();
    try {
      return deriveFromRoot(
        root,
        which === "auth" ? AUTH_SUBKEY_PURPOSE : SPOOL_SUBKEY_PURPOSE,
      );
    } finally {
      root.fill(0);
    }
  }

  // The installation identity is re-read on every call (a small file, no
  // PowerShell) and is part of the cache key: a different identity must be
  // refused by the DPAPI authority exactly as before, not served a cached key.
  const identity = readInstallationIdentity();
  const scope = [documentPath(), identity.workspaceId, identity.installationId].join("\0");
  if (!derivedKeys || derivedKeys.scope !== scope) {
    clearWhatsAppStorageKeyCache();
    const startedAt = performance.now();
    // A failed unlock throws here and caches nothing, so the next call asks
    // again instead of serving a stale failure.
    const root = storageRoot();
    try {
      derivedKeys = {
        scope,
        auth: deriveFromRoot(root, AUTH_SUBKEY_PURPOSE),
        spool: deriveFromRoot(root, SPOOL_SUBKEY_PURPOSE),
      };
    } finally {
      root.fill(0);
    }
    if (!exitHookRegistered) {
      exitHookRegistered = true;
      process.once("exit", clearWhatsAppStorageKeyCache);
    }
    // How long the unlock took on this PC. A duration only: no key, no path.
    diagnostics.record("storage-key.unlocked", {
      ms: Math.round(performance.now() - startedAt),
    });
  }
  return Buffer.from(which === "auth" ? derivedKeys.auth : derivedKeys.spool);
}

export function getWhatsAppAuthStorageKey(): Buffer {
  return deriveSubkey("auth");
}

export function getWhatsAppInboundSpoolStorageKey(): Buffer {
  return deriveSubkey("spool");
}

export function whatsappProtectedStorageAuthorityPath(): string {
  return documentPath();
}
