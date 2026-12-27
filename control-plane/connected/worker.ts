import {
  LICENSE_ENTITLEMENT_DOMAIN,
  LICENSE_ENTITLEMENT_FORMAT,
  canonicalEntitlementBytes,
} from "../../src/lib/license/entitlement-canonical";
import type { SignedEntitlement } from "../../src/lib/license/entitlement";
import { readEntitlementExpiry } from "../../src/lib/license/entitlement-expiry";
import { isRemoteCommandType } from "../../src/lib/connected-platform/command-policy";
import {
  canonicalConnectedEnvelopeBytes,
  isConnectedEnvelope,
  type ConnectedEnvelope,
} from "../../src/lib/connected-platform/protocol";
import { allowedOrigin, corsHeaders, parseAllowedOrigins } from "./cors";
import {
  canonicalBootstrapProofBytes,
  parseBootstrapProof,
} from "../../src/lib/connected-platform/bootstrap-proof";
import { tokenRotationProofBytes } from "../../src/lib/connected-platform/token-rotation-proof";
import {
  MAX_ROTATE_BODY_BYTES,
  MAX_ROTATE_SIGNATURE_CHARS,
  TOKEN_ROTATE_GRACE_MS,
  proofIsFresh,
  rotationDue,
  tokenExpiresAt,
  tokenIsLive,
  type TokenMatch,
} from "./device-token";
import { parseDesktopKeyProofField } from "./key-proof";
import { RATE_PRUNE_BATCH, RATE_RULES, decideRate, pruneBeforeMs, windowStartMs, type RateBucket } from "./rate-limit";

type D1RunResult = {
  success: boolean;
  meta?: { changes?: number; last_row_id?: number };
};
type D1AllResult<T> = { success: boolean; results?: T[] };
type D1Statement = {
  bind: (...values: unknown[]) => D1Statement;
  first: <T>() => Promise<T | null>;
  all: <T>() => Promise<D1AllResult<T>>;
  run: () => Promise<D1RunResult>;
};
type D1Database = {
  prepare: (query: string) => D1Statement;
  batch: (statements: D1Statement[]) => Promise<D1RunResult[]>;
};

export interface ConnectedWorkerEnvironment {
  DB: D1Database;
  PRODUCT_MAJOR: string;
  SF_LICENSE_TRIAL_PUBLIC_KEYS: string;
  SF_LICENSE_PERMANENT_PUBLIC_KEYS: string;
  /** Comma list of exact phone-app origins allowed to call the relay from a browser. */
  PWA_ORIGINS?: string;
  /** Retention window for terminal commands in seconds (default 7 days, min 60s). */
  COMMAND_RETENTION_SECONDS?: string;
  /** Shared secret authenticating internal storefront -> connected Service Binding requests (P0-6). */
  INTERNAL_SERVICE_SECRET?: string;
}

type WorkspaceRow = {
  workspace_id: string;
  license_id: string;
  installation_id: string;
  device_binding: string;
  product_major: number;
  license_type: "trial" | "extension" | "permanent" | null;
  entitlement_expires_at: string | null;
  shop_slots: number;
  member_limit: number;
  device_limit: number;
  features_json: string;
  entitlement_revocation_epoch: number;
  desktop_token_hash: string;
  desktop_signing_public_key: string;
  desktop_encryption_public_key: string;
  revoked_at: string | null;
};

type PairingRow = {
  pairing_id: string;
  workspace_id: string;
  member_id: string;
  device_id: string;
  token_hash: string;
  expires_at: string;
  consumed_at: string | null;
  desktop_key_proof: string | null;
};

type DeviceRow = {
  workspace_id: string;
  device_id: string;
  member_id: string;
  token_hash: string;
  signing_public_key: string;
  encryption_public_key: string;
  revocation_epoch: number;
  revoked_at: string | null;
  // Token lifetime (migration 0004). Optional: the other selects of this row do not name them.
  token_issued_at?: number | null;
  prev_token_hash?: string | null;
  prev_token_valid_until?: number | null;
};

type CommandRow = {
  relay_sequence: number;
  workspace_id: string;
  command_id: string;
  idempotency_key: string;
  envelope_digest: string;
  shop_id: string;
  member_id: string;
  device_id: string;
  envelope_json: string;
  state: "queued" | "committed" | "rejected" | "conflict" | "revoked" | "expired";
  expires_at: string;
  result_digest: string | null;
  result_json: string | null;
};

const OPAQUE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/;
const HEX_ID = /^[0-9a-f]{32}$/i;
const DEVICE_BINDING = /^sfdb1_[0-9a-f]{64}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_JWK_CHARS = 4096;
const PAIRING_TTL_MS = 10 * 60 * 1000;
const MAX_POLL_LIMIT = 100;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const DEFAULT_COMMAND_RETENTION_SECONDS = 7 * 24 * 60 * 60;
const COMMAND_PRUNE_BATCH = 200;
// Body limits for the two routes a phone (or a stranger) can reach. Read BEFORE parsing and before the token is
// checked, so nobody can make the worker buffer megabytes. 512 KiB is the ciphertext cap in protocol.ts, plus 16 KiB of fields.
const MAX_COMMAND_BODY_BYTES = 512 * 1024 + 16 * 1024;
const MAX_PAIRING_BODY_BYTES = 16 * 1024;
// The other seven routes carry a desktop's own data; each limit is read from what that body really holds and is checked before the parse.
// Bootstrap: a signed entitlement, two public keys of at most MAX_JWK_CHARS each and one boolean.
const MAX_BOOTSTRAP_BODY_BYTES = 64 * 1024;
// A command policy: four ids, three counters and at most 32 command names.
const MAX_POLICY_BODY_BYTES = 16 * 1024;
// Creating a pairing: three ids and a key proof of at most 512 characters (key-proof.ts).
const MAX_PAIRING_CREATE_BODY_BYTES = 16 * 1024;
// A projection is one envelope: ciphertext cap 512 KiB (protocol.ts) plus 16 KiB of fields. The real largest is about 458 KB (250 KiB sealed, base64 twice).
const MAX_PROJECTION_BODY_BYTES = 512 * 1024 + 16 * 1024;
// Dropping the policies of one member: two ids.
const MAX_POLICY_INVALIDATE_BODY_BYTES = 4 * 1024;
// A command result is a state plus one small sealed envelope (a code, an order id and a version): far under 64 KiB.
const MAX_COMPLETE_BODY_BYTES = 64 * 1024;
// Revoking a device: a workspace id and an epoch number.
const MAX_REVOKE_BODY_BYTES = 4 * 1024;
const COMPLETE_FEATURE = "sahelflow.complete";
const CONNECTED_FEATURE = "sahelflow.connected";
const STOREFRONT_FEATURE = "sahelflow.storefront";
const COMMAND_POLICY_MAX_TTL_MS = 20 * 60 * 1000;
// Commands must expire well before the 7-day terminal prune window (P2-CP).
const MAX_COMMAND_TTL_MS = 24 * 60 * 60 * 1000;
const ISO_UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const INTERNAL_SERVICE_SECRET_HEADER = "X-SahelFlow-Internal-Secret";

function constantTimeStringEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
// Presence needs two-minute accuracy, so one write per 30 s per device is plenty.
const LAST_SEEN_THROTTLE_SECONDS = 30;

type BoundedJson = { ok: true; value: unknown } | { ok: false; response: Response };

/** Reads the body in chunks and stops at `maxBytes` (413). Not JSON is 400 invalid_json, as before. */
async function readBoundedJson(request: Request, maxBytes: number): Promise<BoundedJson> {
  const tooLarge = (): BoundedJson => ({ ok: false, response: json({ error: "payload_too_large" }, 413) });
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) return tooLarge();
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return tooLarge();
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
  } catch {
    return { ok: false, response: json({ error: "invalid_json" }, 400) };
  }
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function validIdentity(value: unknown): value is string {
  return typeof value === "string" && (HEX_ID.test(value) || OPAQUE_ID.test(value));
}

function hasWorkspaceFeature(workspace: Pick<WorkspaceRow, "features_json">, feature: string): boolean {
  try {
    const features = JSON.parse(workspace.features_json) as unknown;
    return Array.isArray(features) && features.every((entry) => typeof entry === "string") &&
      (features.includes(COMPLETE_FEATURE) || features.includes(feature));
  } catch {
    return false;
  }
}

function base64Bytes(value: string): Uint8Array {
  if (!BASE64.test(value)) throw new Error("invalid base64");
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function arrayBuffer(value: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(value.byteLength);
  new Uint8Array(copy).set(value);
  return copy;
}

function base64Url(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Hex(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", arrayBuffer(bytes)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

function parsedKeyring(value: string): Record<string, string> {
  const parsed = JSON.parse(value) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("keyring must be an object");
  }
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(parsed)) {
    if (!OPAQUE_ID.test(key) || typeof item !== "string") throw new Error("invalid keyring");
    result[key] = item;
  }
  return result;
}

async function importEd25519PublicKey(value: string): Promise<CryptoKey> {
  const raw = base64Bytes(value);
  if (raw.byteLength !== 32) throw new Error("Ed25519 public key must be 32 bytes");
  return crypto.subtle.importKey("raw", arrayBuffer(raw), { name: "Ed25519" }, false, ["verify"]);
}

async function verifyEd25519(
  publicKeyBase64: string,
  signatureBase64: string,
  message: Uint8Array,
): Promise<boolean> {
  const key = await importEd25519PublicKey(publicKeyBase64);
  return crypto.subtle.verify(
    { name: "Ed25519" },
    key,
    arrayBuffer(base64Bytes(signatureBase64)),
    arrayBuffer(message),
  );
}

const BASE64URL_X25519 = /^[A-Za-z0-9_-]{42,44}$/;

function validEncryptionJwk(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 32 || value.length > MAX_JWK_CHARS) return false;
  try {
    const jwk = JSON.parse(value) as Record<string, unknown>;
    if (jwk.kty === "RSA" && typeof jwk.n === "string" && typeof jwk.e === "string") {
      return true;
    }
    if (
      jwk.kty === "OKP" &&
      jwk.crv === "X25519" &&
      typeof jwk.x === "string" &&
      BASE64URL_X25519.test(jwk.x)
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function verifyEntitlement(
  input: unknown,
  environment: ConnectedWorkerEnvironment,
): Promise<SignedEntitlement> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("invalid entitlement");
  const entitlement = input as SignedEntitlement;
  const claims = entitlement.claims;
  if (
    !claims ||
    claims.domain !== LICENSE_ENTITLEMENT_DOMAIN ||
    claims.formatVersion !== LICENSE_ENTITLEMENT_FORMAT ||
    !validIdentity(claims.workspaceId) ||
    !HEX_ID.test(claims.installationId) ||
    !DEVICE_BINDING.test(claims.deviceBinding) ||
    !OPAQUE_ID.test(claims.licenseId) ||
    !OPAQUE_ID.test(claims.keyId) ||
    typeof entitlement.signature !== "string" ||
    !BASE64.test(entitlement.signature) ||
    claims.transferState !== "active" ||
    !Number.isSafeInteger(claims.revocationEpoch) ||
    claims.revocationEpoch < 0 ||
    !Number.isSafeInteger(claims.shopSlots) ||
    claims.shopSlots < 1 ||
    !Number.isSafeInteger(claims.memberLimit) ||
    claims.memberLimit < 1 ||
    !Number.isSafeInteger(claims.deviceLimit) ||
    claims.deviceLimit < 1 ||
    !Array.isArray(claims.features) ||
    claims.features.length < 1 ||
    !claims.features.every((feature) => typeof feature === "string")
  ) {
    throw new Error("invalid entitlement claims");
  }
  const productMajor = Number(environment.PRODUCT_MAJOR);
  if (!Number.isSafeInteger(productMajor) || productMajor < 1 || claims.productMajor !== productMajor) {
    throw new Error("product major mismatch");
  }
  // Strict: null (never expires) or a real ISO-8601 instant. An unreadable expiry
  // used to pass as "not expired" and enrol a workspace that could never authenticate.
  const expiresAtMs = readEntitlementExpiry(claims.expiresAt);
  if (expiresAtMs !== null && expiresAtMs <= Date.now()) throw new Error("entitlement expired");
  const ring = claims.issuer === "founder-offline"
    ? parsedKeyring(environment.SF_LICENSE_PERMANENT_PUBLIC_KEYS)
    : parsedKeyring(environment.SF_LICENSE_TRIAL_PUBLIC_KEYS);
  const publicKey = ring[claims.keyId];
  if (!publicKey) throw new Error("entitlement key unavailable");
  const verified = await verifyEd25519(
    publicKey,
    entitlement.signature,
    canonicalEntitlementBytes(claims),
  );
  if (!verified) throw new Error("entitlement signature invalid");
  return entitlement;
}

function bearerToken(request: Request): string | null {
  const value = request.headers.get("Authorization");
  if (!value?.startsWith("Bearer ")) return null;
  const token = value.slice(7).trim();
  return token.length >= 32 && token.length <= 256 ? token : null;
}

async function authenticateDesktop(
  request: Request,
  environment: ConnectedWorkerEnvironment,
  workspaceId: string,
  requiredFeature = CONNECTED_FEATURE,
): Promise<WorkspaceRow | null> {
  const token = bearerToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const workspace = await environment.DB.prepare(
    `SELECT workspace_id, license_id, installation_id, device_binding, product_major, license_type,
            entitlement_expires_at, shop_slots, member_limit, device_limit, features_json,
            entitlement_revocation_epoch, desktop_token_hash, desktop_signing_public_key,
            desktop_encryption_public_key, revoked_at
       FROM connected_workspace
      WHERE workspace_id = ?1 AND desktop_token_hash = ?2 AND revoked_at IS NULL
        AND (entitlement_expires_at IS NULL OR datetime(entitlement_expires_at) > CURRENT_TIMESTAMP)`,
  ).bind(workspaceId, tokenHash).first<WorkspaceRow>();
  return workspace && hasWorkspaceFeature(workspace, requiredFeature) ? workspace : null;
}

type DeviceAuth = {
  device: DeviceRow & { features_json: string };
  /** The presented token was the current one, or the one the last swap replaced (still inside its grace window). */
  match: TokenMatch;
  tokenHash: string;
  /** When the current token was issued; a row from before migration 0004 is stamped "now" at its first use. */
  issuedAt: number;
};

/** The device behind a bearer token, with which token matched. A token past its life, a revoked device and an unknown token all give null. */
async function authenticateDeviceDetailed(
  request: Request,
  environment: ConnectedWorkerEnvironment,
  workspaceId: string,
  deviceId: string,
): Promise<DeviceAuth | null> {
  const token = bearerToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const device = await environment.DB.prepare(
    `SELECT d.workspace_id, d.device_id, d.member_id, d.token_hash, d.signing_public_key,
            d.encryption_public_key, d.revocation_epoch, d.revoked_at,
            d.token_issued_at, d.prev_token_hash, d.prev_token_valid_until, w.features_json
       FROM connected_device d
       JOIN connected_workspace w ON w.workspace_id = d.workspace_id
      WHERE d.workspace_id = ?1 AND d.device_id = ?2 AND (d.token_hash = ?3 OR d.prev_token_hash = ?3)
        AND d.revoked_at IS NULL AND w.revoked_at IS NULL
        AND (w.entitlement_expires_at IS NULL OR datetime(w.entitlement_expires_at) > CURRENT_TIMESTAMP)`,
  ).bind(workspaceId, deviceId, tokenHash).first<DeviceRow & { features_json: string }>();
  if (!device || !hasWorkspaceFeature(device, CONNECTED_FEATURE)) return null;
  const now = Date.now();
  const match: TokenMatch = device.token_hash === tokenHash ? "current" : "previous";
  let issuedAt = device.token_issued_at === null || device.token_issued_at === undefined ? null : Number(device.token_issued_at);
  if (issuedAt === null) {
    // A phone paired by the worker that ran before migration 0004 (and after it was applied): its age is unknown, so it starts now.
    issuedAt = now;
    await environment.DB.prepare(
      `UPDATE connected_device SET token_issued_at = ?3
        WHERE workspace_id = ?1 AND device_id = ?2 AND token_issued_at IS NULL`,
    ).bind(workspaceId, deviceId, now).run();
  }
  const prevValidUntil = device.prev_token_valid_until === null || device.prev_token_valid_until === undefined ? null : Number(device.prev_token_valid_until);
  if (!tokenIsLive({ match, issuedAt, prevValidUntil, now })) return null;
  await environment.DB.prepare(
    `UPDATE connected_device SET last_seen_at = CURRENT_TIMESTAMP
     WHERE workspace_id = ?1 AND device_id = ?2
      AND (last_seen_at IS NULL OR last_seen_at <= datetime('now', ?3))`,
  ).bind(workspaceId, deviceId, `-${LAST_SEEN_THROTTLE_SECONDS} seconds`).run();
  return { device, match, tokenHash, issuedAt };
}

async function authenticateDevice(
  request: Request,
  environment: ConnectedWorkerEnvironment,
  workspaceId: string,
  deviceId: string,
): Promise<DeviceRow | null> {
  return (await authenticateDeviceDetailed(request, environment, workspaceId, deviceId))?.device ?? null;
}

function rateLimited(bucket: RateBucket, retryAfterSeconds: number): Response {
  const response = json({ error: "rate_limited", scope: bucket, retryAfterSeconds }, 429);
  response.headers.set("Retry-After", String(retryAfterSeconds));
  return response;
}

async function subjectHash(value: string): Promise<string> {
  return (await sha256Hex(value)).slice(0, 32);
}

/** One atomic upsert; returns the count of the current window including this event. */
async function bumpCounter(
  environment: ConnectedWorkerEnvironment,
  bucket: RateBucket,
  subject: string,
  nowMs: number,
): Promise<number> {
  const row = await environment.DB.prepare(
    `INSERT INTO connected_rate_limit (bucket, subject, window_start, count)
     VALUES (?1, ?2, ?3, 1)
     ON CONFLICT(bucket, subject, window_start) DO UPDATE SET count = count + 1
     RETURNING count`,
  ).bind(bucket, subject, windowStartMs(nowMs, RATE_RULES[bucket].windowMs)).first<{ count: number }>();
  return Number(row?.count ?? 0);
}

/**
 * Counts one event and answers 429 when the window is over its limit. It fails
 * OPEN: if the counter cannot be written (migration 0002 not applied yet) the
 * request goes through, and /healthz reports the missing table. The pairing
 * exchange passes failClosed: it is the route that guesses a secret, so with no
 * working counter it answers 503 instead of letting the guesses through.
 */
async function hitRate(
  environment: ConnectedWorkerEnvironment,
  bucket: RateBucket,
  subject: string,
  failClosed = false,
): Promise<Response | null> {
  const rule = RATE_RULES[bucket];
  const nowMs = Date.now();
  try {
    const count = await bumpCounter(environment, bucket, subject, nowMs);
    if (count < 1) return null;
    if (count === 1) {
      await environment.DB.prepare(
        `DELETE FROM connected_rate_limit
         WHERE rowid IN (SELECT rowid FROM connected_rate_limit WHERE window_start < ?1 LIMIT ?2)`,
      ).bind(pruneBeforeMs(nowMs), RATE_PRUNE_BATCH).run();
    }
    const decision = decideRate({ count, limit: rule.limit, nowMs, windowMs: rule.windowMs });
    return decision.allowed ? null : rateLimited(bucket, decision.retryAfterSeconds);
  } catch {
    return failClosed ? pairingUnavailable() : null;
  }
}

function pairingUnavailable(): Response {
  return json({ error: "pairing_unavailable" }, 503);
}

/** A pairing that already failed its limit this minute is locked, even for the right token. Only the exchange calls it: it fails closed. */
async function pairingLocked(environment: ConnectedWorkerEnvironment, pairingId: string): Promise<Response | null> {
  const rule = RATE_RULES.exchange_pairing_failure;
  const nowMs = Date.now();
  try {
    const row = await environment.DB.prepare(
      "SELECT count FROM connected_rate_limit WHERE bucket = ?1 AND subject = ?2 AND window_start = ?3",
    ).bind("exchange_pairing_failure", await subjectHash(pairingId), windowStartMs(nowMs, rule.windowMs))
      .first<{ count: number }>();
    const decision = decideRate({ count: Number(row?.count ?? 0) + 1, limit: rule.limit, nowMs, windowMs: rule.windowMs });
    return decision.allowed ? null : rateLimited("exchange_pairing_failure", decision.retryAfterSeconds);
  } catch {
    return pairingUnavailable();
  }
}

/** False when the miss could not be counted: the exchange then answers 503 (fail closed, see hitRate). */
async function recordPairingFailure(environment: ConnectedWorkerEnvironment, pairingId: string): Promise<boolean> {
  try {
    await bumpCounter(environment, "exchange_pairing_failure", await subjectHash(pairingId), Date.now());
    return true;
  } catch {
    return false;
  }
}

function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false;
  const weak = (value: string) => value.replace(/^W\//, "");
  return header.split(",").some((part) => {
    const candidate = part.trim();
    return candidate === "*" || weak(candidate) === weak(etag);
  });
}

async function verifyEnvelopeSignature(
  envelope: ConnectedEnvelope,
  publicKey: string,
): Promise<boolean> {
  return verifyEd25519(
    publicKey,
    envelope.signature,
    canonicalConnectedEnvelopeBytes(envelope),
  );
}

async function bootstrap(request: Request, environment: ConnectedWorkerEnvironment): Promise<Response> {
  const bounded = await readBoundedJson(request, MAX_BOOTSTRAP_BODY_BYTES);
  if (!bounded.ok) return bounded.response;
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const ipLimited = await hitRate(environment, "bootstrap_ip", await subjectHash(ip), true);
  if (ipLimited) return ipLimited;
  const body = bounded.value;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "invalid_request" }, 400);
  const input = body as {
    entitlement?: unknown;
    desktopSigningPublicKey?: unknown;
    desktopEncryptionPublicKey?: unknown;
    recoveryTransfer?: unknown;
    desktopBootstrapProof?: unknown;
  };
  if (
    typeof input.desktopSigningPublicKey !== "string" ||
    !BASE64.test(input.desktopSigningPublicKey) ||
    base64Bytes(input.desktopSigningPublicKey).byteLength !== 32 ||
    !validEncryptionJwk(input.desktopEncryptionPublicKey)
  ) {
    return json({ error: "invalid_keys" }, 400);
  }
  const parsedProof = parseBootstrapProof(input.desktopBootstrapProof, Date.now());
  if (!parsedProof.ok) {
    return json({ error: "desktop_key_proof_invalid" }, 403);
  }
  let entitlement: SignedEntitlement;
  try { entitlement = await verifyEntitlement(input.entitlement, environment); }
  catch { return json({ error: "entitlement_rejected" }, 403); }
  const { claims } = entitlement;
  if (
    !claims.features.includes(COMPLETE_FEATURE) &&
    !claims.features.includes(CONNECTED_FEATURE) &&
    !claims.features.includes(STOREFRONT_FEATURE)
  ) {
    return json({ error: "connected_not_entitled" }, 403);
  }
  const proofOk = await verifyEd25519(
    input.desktopSigningPublicKey,
    parsedProof.proof.signature,
    canonicalBootstrapProofBytes({
      workspaceId: claims.workspaceId,
      installationId: claims.installationId,
      deviceBinding: claims.deviceBinding,
      desktopSigningPublicKey: input.desktopSigningPublicKey,
      desktopEncryptionPublicKey: input.desktopEncryptionPublicKey,
      issuedAt: parsedProof.proof.issuedAt,
    }),
  );
  if (!proofOk) {
    return json({ error: "desktop_key_proof_invalid" }, 403);
  }
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const existing = await environment.DB.prepare(
    `SELECT workspace_id, license_id, installation_id, device_binding, product_major, license_type,
            entitlement_expires_at, shop_slots, member_limit, device_limit, features_json,
            entitlement_revocation_epoch, desktop_token_hash, desktop_signing_public_key,
            desktop_encryption_public_key, revoked_at
       FROM connected_workspace WHERE workspace_id = ?1`,
  ).bind(claims.workspaceId).first<WorkspaceRow>();
  if (existing) {
    const currentExpiry = existing.entitlement_expires_at
      ? Date.parse(existing.entitlement_expires_at)
      : null;
    const nextExpiry = claims.expiresAt ? Date.parse(claims.expiresAt) : null;
    const rank = { trial: 0, extension: 1, permanent: 2 } as const;
    const existingType = existing.license_type ??
      (currentExpiry === null ? "permanent" : "trial");
    const recoveryTransfer = input.recoveryTransfer === true &&
      existing.license_id === claims.licenseId &&
      claims.revocationEpoch > existing.entitlement_revocation_epoch;
    if (
      existing.revoked_at !== null ||
      (rank[claims.type] === rank[existingType] && existing.license_id !== claims.licenseId) ||
      rank[claims.type] < rank[existingType] ||
      (!recoveryTransfer && existing.installation_id !== claims.installationId) ||
      (!recoveryTransfer && existing.device_binding !== claims.deviceBinding) ||
      existing.product_major !== claims.productMajor ||
      (!recoveryTransfer && existing.desktop_signing_public_key !== input.desktopSigningPublicKey) ||
      (!recoveryTransfer && existing.desktop_encryption_public_key !== input.desktopEncryptionPublicKey) ||
      claims.revocationEpoch < existing.entitlement_revocation_epoch ||
      (currentExpiry === null && nextExpiry !== null) ||
      (currentExpiry !== null && nextExpiry !== null && nextExpiry < currentExpiry)
    ) {
      return json({ error: "entitlement_refresh_rejected" }, 409);
    }
    const workspaceUpdate = environment.DB.prepare(recoveryTransfer
      ? `UPDATE connected_workspace
          SET license_id = ?9, installation_id = ?10, device_binding = ?11,
              product_major = ?12, desktop_signing_public_key = ?13,
              desktop_encryption_public_key = ?14, license_type = ?15,
              entitlement_expires_at = ?2, shop_slots = ?3, member_limit = ?4,
              device_limit = ?5, features_json = ?6,
              entitlement_revocation_epoch = ?7, desktop_token_hash = ?8,
              updated_at = CURRENT_TIMESTAMP
        WHERE workspace_id = ?1 AND license_id = ?9 AND revoked_at IS NULL
          AND entitlement_revocation_epoch < ?7`
      :
      `UPDATE connected_workspace
          SET license_id = ?9, license_type = ?15,
              entitlement_expires_at = ?2, shop_slots = ?3, member_limit = ?4,
              device_limit = ?5, features_json = ?6,
              entitlement_revocation_epoch = ?7, desktop_token_hash = ?8,
              updated_at = CURRENT_TIMESTAMP
        WHERE workspace_id = ?1 AND installation_id = ?10
          AND device_binding = ?11 AND product_major = ?12
          AND desktop_signing_public_key = ?13 AND desktop_encryption_public_key = ?14
          AND revoked_at IS NULL AND entitlement_revocation_epoch <= ?7`).bind(
      claims.workspaceId,
      claims.expiresAt,
      claims.shopSlots,
      claims.memberLimit,
      claims.deviceLimit,
      JSON.stringify(claims.features),
      claims.revocationEpoch,
      tokenHash,
      claims.licenseId,
      claims.installationId,
      claims.deviceBinding,
      claims.productMajor,
      input.desktopSigningPublicKey,
      input.desktopEncryptionPublicKey,
      claims.type,
    );
    const outcomes = await environment.DB.batch([
      workspaceUpdate,
      ...(recoveryTransfer ? [
        environment.DB.prepare(
          `UPDATE connected_device
              SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP),
                  revocation_epoch = MAX(revocation_epoch, ?2)
            WHERE workspace_id = ?1 AND revoked_at IS NULL`,
        ).bind(claims.workspaceId, claims.revocationEpoch),
        environment.DB.prepare(
          "DELETE FROM connected_command_policy WHERE workspace_id = ?1",
        ).bind(claims.workspaceId),
        environment.DB.prepare(
          `UPDATE connected_command SET state = 'revoked', completed_at = CURRENT_TIMESTAMP
            WHERE workspace_id = ?1 AND state = 'queued'`,
        ).bind(claims.workspaceId),
      ] : []),
    ]);
    if (outcomes.some((outcome) => !outcome.success) || outcomes[0]?.meta?.changes !== 1) {
      return json({ error: "entitlement_refresh_conflict" }, 409);
    }
    return json({
      workspaceId: claims.workspaceId,
      desktopToken: token,
      protocolVersion: 1,
      status: recoveryTransfer ? "recovered" : "refreshed",
    });
  }

  const inserted = await environment.DB.prepare(
    `INSERT OR IGNORE INTO connected_workspace
      (workspace_id, license_id, installation_id, device_binding, product_major, license_type,
       entitlement_expires_at, shop_slots, member_limit, device_limit, features_json,
       entitlement_revocation_epoch, desktop_token_hash, desktop_signing_public_key,
       desktop_encryption_public_key)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
  ).bind(
    claims.workspaceId,
    claims.licenseId,
    claims.installationId,
    claims.deviceBinding,
    claims.productMajor,
    claims.type,
    claims.expiresAt,
    claims.shopSlots,
    claims.memberLimit,
    claims.deviceLimit,
    JSON.stringify(claims.features),
    claims.revocationEpoch,
    tokenHash,
    input.desktopSigningPublicKey,
    input.desktopEncryptionPublicKey,
  ).run();
  if (!inserted.success || inserted.meta?.changes === 0) return json({ error: "bootstrap_conflict" }, 409);
  return json({
    workspaceId: claims.workspaceId,
    desktopToken: token,
    protocolVersion: 1,
  }, 201);
}

async function putCommandPolicy(
  request: Request,
  environment: ConnectedWorkerEnvironment,
): Promise<Response> {
  const bounded = await readBoundedJson(request, MAX_POLICY_BODY_BYTES);
  if (!bounded.ok) return bounded.response;
  const body = bounded.value;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "invalid_request" }, 400);
  }
  const input = body as Record<string, unknown>;
  const workspaceId = input.workspaceId;
  const shopId = input.shopId;
  const memberId = input.memberId;
  const deviceId = input.deviceId;
  const policyVersion = Number(input.policyVersion);
  const memberRevocationEpoch = Number(input.memberRevocationEpoch);
  const deviceRevocationEpoch = Number(input.deviceRevocationEpoch);
  const expiresAt = String(input.expiresAt ?? "");
  const expiry = Date.parse(expiresAt);
  const allowedCommands = input.allowedCommands;
  if (
    !validIdentity(workspaceId) || !validIdentity(shopId) ||
    !validIdentity(memberId) || !validIdentity(deviceId) ||
    !Number.isSafeInteger(policyVersion) || policyVersion < 0 ||
    !Number.isSafeInteger(memberRevocationEpoch) || memberRevocationEpoch < 0 ||
    !Number.isSafeInteger(deviceRevocationEpoch) || deviceRevocationEpoch < 0 ||
    !Number.isFinite(expiry) || expiry <= Date.now() ||
    expiry > Date.now() + COMMAND_POLICY_MAX_TTL_MS ||
    !Array.isArray(allowedCommands) || allowedCommands.length > 32 ||
    new Set(allowedCommands).size !== allowedCommands.length ||
    !allowedCommands.every(isRemoteCommandType)
  ) return json({ error: "invalid_command_policy" }, 400);
  const workspace = await authenticateDesktop(request, environment, workspaceId);
  if (!workspace) return json({ error: "unauthorized" }, 401);
  const device = await environment.DB.prepare(
    `SELECT workspace_id, device_id, member_id, token_hash, signing_public_key,
            encryption_public_key, revocation_epoch, revoked_at
       FROM connected_device
      WHERE workspace_id = ?1 AND device_id = ?2 AND member_id = ?3
        AND revocation_epoch = ?4 AND revoked_at IS NULL`,
  ).bind(workspaceId, deviceId, memberId, deviceRevocationEpoch).first<DeviceRow>();
  if (!device) return json({ error: "device_authority_rejected" }, 409);

  const result = await environment.DB.prepare(
    `INSERT INTO connected_command_policy
      (workspace_id, shop_id, member_id, device_id, policy_version,
       member_revocation_epoch, device_revocation_epoch, allowed_commands_json, expires_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
     ON CONFLICT(workspace_id, shop_id, member_id, device_id) DO UPDATE SET
       policy_version = excluded.policy_version,
       member_revocation_epoch = excluded.member_revocation_epoch,
       device_revocation_epoch = excluded.device_revocation_epoch,
       allowed_commands_json = excluded.allowed_commands_json,
       expires_at = excluded.expires_at,
       updated_at = CURRENT_TIMESTAMP
     WHERE excluded.policy_version >= connected_command_policy.policy_version
       AND excluded.member_revocation_epoch >= connected_command_policy.member_revocation_epoch
       AND excluded.device_revocation_epoch >= connected_command_policy.device_revocation_epoch`,
  ).bind(
    workspaceId,
    shopId,
    memberId,
    deviceId,
    policyVersion,
    memberRevocationEpoch,
    deviceRevocationEpoch,
    JSON.stringify(allowedCommands),
    expiresAt,
  ).run();
  if (!result.success || result.meta?.changes !== 1) {
    return json({ error: "command_policy_conflict" }, 409);
  }
  return json({ status: "stored", policyVersion });
}

async function createPairing(request: Request, environment: ConnectedWorkerEnvironment): Promise<Response> {
  const bounded = await readBoundedJson(request, MAX_PAIRING_CREATE_BODY_BYTES);
  if (!bounded.ok) return bounded.response;
  const body = bounded.value;
  const input = body as {
    workspaceId?: unknown;
    memberId?: unknown;
    deviceId?: unknown;
    desktopKeyProof?: unknown;
    pairingTokenHash?: unknown;
  };
  if (!validIdentity(input.workspaceId) || !validIdentity(input.memberId) || !validIdentity(input.deviceId)) {
    return json({ error: "invalid_request" }, 400);
  }
  const keyProof = parseDesktopKeyProofField(input.desktopKeyProof);
  if (!keyProof.ok) return json({ error: "invalid_key_proof" }, 400);
  let clientTokenHash: string | null = null;
  if (input.pairingTokenHash !== undefined && input.pairingTokenHash !== null) {
    if (typeof input.pairingTokenHash !== "string" || !SHA256_HEX.test(input.pairingTokenHash)) {
      return json({ error: "invalid_pairing_token_hash" }, 400);
    }
    clientTokenHash = input.pairingTokenHash;
  }
  const workspace = await authenticateDesktop(request, environment, input.workspaceId);
  if (!workspace) return json({ error: "unauthorized" }, 401);
  const pairLimited = await hitRate(environment, "pairing_create", await subjectHash(input.workspaceId), true);
  if (pairLimited) return pairLimited;
  const pairingId = `pair_${crypto.randomUUID().replace(/-/g, "")}`;
  // W4SEC-02: when the desktop sends pairingTokenHash, the relay stores ONLY the hash and never mints or sees plaintext.
  const pairingToken = clientTokenHash ? null : randomToken();
  const tokenHash = clientTokenHash ?? (await sha256Hex(pairingToken!));
  const expiresAt = new Date(Date.now() + PAIRING_TTL_MS).toISOString();
  const result = await environment.DB.prepare(
    `INSERT INTO connected_pairing
      (pairing_id, workspace_id, member_id, device_id, token_hash, expires_at, desktop_key_proof)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?9
      WHERE NOT EXISTS (
        SELECT 1 FROM connected_device
         WHERE workspace_id = ?2 AND device_id = ?4 AND revoked_at IS NULL
      )
        AND NOT EXISTS (
          SELECT 1 FROM connected_pairing
           WHERE workspace_id = ?2 AND device_id = ?4 AND consumed_at IS NULL
             AND datetime(expires_at) > CURRENT_TIMESTAMP
        )
        AND (
          (SELECT COUNT(*) FROM connected_device
            WHERE workspace_id = ?2 AND revoked_at IS NULL) +
          (SELECT COUNT(*) FROM connected_pairing
            WHERE workspace_id = ?2 AND consumed_at IS NULL
              AND datetime(expires_at) > CURRENT_TIMESTAMP)
        ) < ?7
        AND (
          EXISTS (
            SELECT 1 FROM connected_device
             WHERE workspace_id = ?2 AND member_id = ?3 AND revoked_at IS NULL
          )
          OR EXISTS (
            SELECT 1 FROM connected_pairing
             WHERE workspace_id = ?2 AND member_id = ?3 AND consumed_at IS NULL
               AND datetime(expires_at) > CURRENT_TIMESTAMP
          )
          OR (
            SELECT COUNT(*) FROM (
              SELECT member_id FROM connected_device
               WHERE workspace_id = ?2 AND revoked_at IS NULL
              UNION
              SELECT member_id FROM connected_pairing
               WHERE workspace_id = ?2 AND consumed_at IS NULL
                 AND datetime(expires_at) > CURRENT_TIMESTAMP
            )
          ) < ?8
        )`,
  ).bind(
    pairingId,
    input.workspaceId,
    input.memberId,
    input.deviceId,
    tokenHash,
    expiresAt,
    workspace.device_limit,
    workspace.member_limit,
    keyProof.proof,
  ).run();
  if (!result.success) return json({ error: "pairing_unavailable" }, 503);
  if (result.meta?.changes !== 1) return json({ error: "entitlement_limit_reached" }, 403);
  return json(
    pairingToken !== null ? { pairingId, pairingToken, expiresAt } : { pairingId, expiresAt },
    201,
  );
}

async function exchangePairing(request: Request, environment: ConnectedWorkerEnvironment): Promise<Response> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const ipLimited = await hitRate(environment, "exchange_ip", await subjectHash(ip), true);
  if (ipLimited) return ipLimited;
  const parsed = await readBoundedJson(request, MAX_PAIRING_BODY_BYTES);
  if (!parsed.ok) return parsed.response;
  const input = parsed.value as {
    pairingId?: unknown;
    pairingToken?: unknown;
    signingPublicKey?: unknown;
    encryptionPublicKey?: unknown;
  };
  if (
    !validIdentity(input.pairingId) ||
    typeof input.pairingToken !== "string" ||
    typeof input.signingPublicKey !== "string" ||
    !BASE64.test(input.signingPublicKey) ||
    base64Bytes(input.signingPublicKey).byteLength !== 32 ||
    !validEncryptionJwk(input.encryptionPublicKey)
  ) {
    return json({ error: "invalid_request" }, 400);
  }
  const locked = await pairingLocked(environment, input.pairingId);
  if (locked) return locked;
  const tokenHash = await sha256Hex(input.pairingToken);
  const pairing = await environment.DB.prepare(
    `SELECT pairing_id, workspace_id, member_id, device_id, token_hash, expires_at, consumed_at,
            desktop_key_proof
       FROM connected_pairing
      WHERE pairing_id = ?1 AND token_hash = ?2`,
  ).bind(input.pairingId, tokenHash).first<PairingRow>();
  if (!pairing || pairing.consumed_at || Date.parse(pairing.expires_at) <= Date.now()) {
    if (!(await recordPairingFailure(environment, input.pairingId))) return pairingUnavailable();
    return json({ error: "pairing_rejected" }, 403);
  }
  const workspace = await environment.DB.prepare(
    `SELECT workspace_id, license_id, installation_id, device_binding, product_major, license_type,
            entitlement_expires_at, shop_slots, member_limit, device_limit, features_json,
            entitlement_revocation_epoch, desktop_token_hash, desktop_signing_public_key,
            desktop_encryption_public_key, revoked_at
       FROM connected_workspace
      WHERE workspace_id = ?1 AND revoked_at IS NULL
        AND (entitlement_expires_at IS NULL OR datetime(entitlement_expires_at) > CURRENT_TIMESTAMP)`,
  ).bind(pairing.workspace_id).first<WorkspaceRow>();
  if (!workspace || !hasWorkspaceFeature(workspace, CONNECTED_FEATURE)) {
    return json({ error: "workspace_unavailable" }, 409);
  }

  const deviceToken = randomToken();
  const deviceTokenHash = await sha256Hex(deviceToken);
  try {
    // Atomic DB.batch(): only insert device if the pairing is still unconsumed & unexpired AND limits hold,
    // and mark the pairing consumed in the same transaction (P2-CP).
    const [inserted, consumed] = await environment.DB.batch([
      environment.DB.prepare(
        `INSERT INTO connected_device
          (workspace_id, device_id, member_id, token_hash, signing_public_key, encryption_public_key,
           revocation_epoch, token_issued_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?10
          WHERE EXISTS (
            SELECT 1 FROM connected_pairing
             WHERE pairing_id = ?11 AND token_hash = ?12 AND consumed_at IS NULL
               AND datetime(expires_at) > CURRENT_TIMESTAMP
          )
            AND (
              SELECT COUNT(*) FROM connected_device
               WHERE workspace_id = ?1 AND revoked_at IS NULL
            ) < ?8
            AND (
              EXISTS (
                SELECT 1 FROM connected_device
                 WHERE workspace_id = ?1 AND member_id = ?3 AND revoked_at IS NULL
              )
              OR (
                SELECT COUNT(DISTINCT member_id) FROM connected_device
                 WHERE workspace_id = ?1 AND revoked_at IS NULL
              ) < ?9
            )`,
      ).bind(
        pairing.workspace_id,
        pairing.device_id,
        pairing.member_id,
        deviceTokenHash,
        input.signingPublicKey,
        input.encryptionPublicKey,
        workspace.entitlement_revocation_epoch,
        workspace.device_limit,
        workspace.member_limit,
        Date.now(),
        pairing.pairing_id,
        tokenHash,
      ),
      environment.DB.prepare(
        `UPDATE connected_pairing SET consumed_at = CURRENT_TIMESTAMP
          WHERE pairing_id = ?1 AND token_hash = ?2 AND consumed_at IS NULL
            AND datetime(expires_at) > CURRENT_TIMESTAMP
            AND EXISTS (
              SELECT 1 FROM connected_device
               WHERE workspace_id = ?3 AND device_id = ?4 AND token_hash = ?5
            )`,
      ).bind(pairing.pairing_id, tokenHash, pairing.workspace_id, pairing.device_id, deviceTokenHash),
    ]);
    if (!inserted?.success || !consumed?.success) return pairingUnavailable();
    if (inserted.meta?.changes !== 1) {
      // Distinguish consumed/expired race vs entitlement limit reached.
      const recheck = await environment.DB.prepare(
        `SELECT consumed_at, expires_at FROM connected_pairing WHERE pairing_id = ?1`,
      ).bind(pairing.pairing_id).first<{ consumed_at: string | null; expires_at: string }>();
      if (!recheck || recheck.consumed_at !== null || Date.parse(recheck.expires_at) <= Date.now()) {
        return json({ error: "pairing_conflict" }, 409);
      }
      return json({ error: "entitlement_limit_reached" }, 403);
    }
    if (consumed.meta?.changes !== 1) {
      await environment.DB.prepare(
        `DELETE FROM connected_device
          WHERE workspace_id = ?1 AND device_id = ?2 AND token_hash = ?3`,
      ).bind(pairing.workspace_id, pairing.device_id, deviceTokenHash).run();
      return json({ error: "pairing_conflict" }, 409);
    }
  } catch {
    return json({ error: "pairing_conflict" }, 409);
  }
  return json({
    workspaceId: pairing.workspace_id,
    memberId: pairing.member_id,
    deviceId: pairing.device_id,
    deviceToken,
    desktopSigningPublicKey: workspace.desktop_signing_public_key,
    desktopEncryptionPublicKey: workspace.desktop_encryption_public_key,
    desktopKeyProof: pairing.desktop_key_proof ?? null,
    revocationEpoch: workspace.entitlement_revocation_epoch,
  }, 201);
}

/**
 * A phone swaps its device token (W4SEC-05). The phone asks; the relay decides whether a swap is due. Only a holder of the phone's signing
 * key can ask: the body carries an Ed25519 signature, checked against the key stored at pairing, over this workspace, device, token and time.
 * The new token is returned once and stored only as a SHA-256; the old one keeps working for TOKEN_ROTATE_GRACE_MS. Every refusal here
 * leaves the stored token exactly as it was.
 */
async function rotateDeviceToken(request: Request, environment: ConnectedWorkerEnvironment): Promise<Response> {
  const parsed = await readBoundedJson(request, MAX_ROTATE_BODY_BYTES);
  if (!parsed.ok) return parsed.response;
  const input = parsed.value as { workspaceId?: unknown; deviceId?: unknown; issuedAt?: unknown; signature?: unknown } | null;
  if (
    !input ||
    !validIdentity(input.workspaceId) ||
    !validIdentity(input.deviceId) ||
    typeof input.issuedAt !== "number" ||
    !Number.isSafeInteger(input.issuedAt) ||
    typeof input.signature !== "string" ||
    input.signature.length > MAX_ROTATE_SIGNATURE_CHARS
  ) {
    return json({ error: "invalid_request" }, 400);
  }
  const auth = await authenticateDeviceDetailed(request, environment, input.workspaceId, input.deviceId);
  if (!auth) return json({ error: "unauthorized" }, 401);
  const limited = await hitRate(environment, "token_rotate", `${input.workspaceId}:${input.deviceId}`);
  if (limited) return limited;
  const now = Date.now();
  let proven = false;
  if (proofIsFresh(input.issuedAt, now)) {
    try {
      proven = await verifyEd25519(
        auth.device.signing_public_key,
        input.signature,
        tokenRotationProofBytes({
          workspaceId: input.workspaceId,
          deviceId: input.deviceId,
          tokenSha256Hex: auth.tokenHash,
          issuedAt: input.issuedAt,
        }),
      );
    } catch {
      proven = false;
    }
  }
  if (!proven) return json({ error: "invalid_proof" }, 403);
  if (!rotationDue({ match: auth.match, issuedAt: auth.issuedAt, now })) {
    return json({ rotated: false, tokenExpiresAt: tokenExpiresAt(auth.issuedAt) });
  }
  const deviceToken = randomToken();
  // Swapping from the current token makes it the previous one for a day. Swapping from the PREVIOUS token (the phone never got the
  // last answer) hands out another token but keeps the original deadline: asking again never lengthens the old token's life.
  const previousHash = auth.match === "current" ? auth.tokenHash : auth.device.prev_token_hash ?? auth.tokenHash;
  const previousUntil = auth.match === "current" ? now + TOKEN_ROTATE_GRACE_MS : auth.device.prev_token_valid_until ?? now + TOKEN_ROTATE_GRACE_MS;
  const swapped = await environment.DB.prepare(
    `UPDATE connected_device
        SET token_hash = ?4, token_issued_at = ?5, prev_token_hash = ?6, prev_token_valid_until = ?7
      WHERE workspace_id = ?1 AND device_id = ?2 AND token_hash = ?3 AND revoked_at IS NULL`,
  ).bind(
    input.workspaceId,
    input.deviceId,
    auth.device.token_hash,
    await sha256Hex(deviceToken),
    now,
    previousHash,
    previousUntil,
  ).run();
  // Another swap got there first (or the device was revoked meanwhile). The phone keeps what it has and asks again later.
  if (!swapped.success || swapped.meta?.changes !== 1) return json({ error: "rotation_conflict" }, 409);
  return json({ rotated: true, deviceToken, tokenExpiresAt: tokenExpiresAt(now) });
}

async function listDevices(request: Request, environment: ConnectedWorkerEnvironment, url: URL): Promise<Response> {
  const workspaceId = url.searchParams.get("workspaceId");
  if (!validIdentity(workspaceId)) return json({ error: "invalid_request" }, 400);
  if (!(await authenticateDesktop(request, environment, workspaceId))) return json({ error: "unauthorized" }, 401);
  const result = await environment.DB.prepare(
    `SELECT device_id, member_id, signing_public_key, encryption_public_key, revocation_epoch, last_seen_at,
            created_at, revoked_at
       FROM connected_device WHERE workspace_id = ?1 AND revoked_at IS NULL ORDER BY created_at ASC`,
  ).bind(workspaceId).all<{
    device_id: string;
    member_id: string;
    signing_public_key: string;
    encryption_public_key: string;
    revocation_epoch: number;
    last_seen_at: string | null;
    created_at: string;
    revoked_at: string | null;
  }>();
  return json({ devices: result.results ?? [] });
}

async function workspaceAuthority(
  request: Request,
  environment: ConnectedWorkerEnvironment,
  url: URL,
): Promise<Response> {
  const workspaceId = url.searchParams.get("workspaceId");
  const feature = url.searchParams.get("feature");
  if (!validIdentity(workspaceId) || (feature !== "connected" && feature !== "storefront")) {
    return json({ error: "invalid_request" }, 400);
  }
  const requiredFeature = feature === "storefront" ? STOREFRONT_FEATURE : CONNECTED_FEATURE;
  const workspace = await authenticateDesktop(request, environment, workspaceId, requiredFeature);
  if (!workspace) return json({ error: "unauthorized" }, 401);
  return json({
    workspaceId: workspace.workspace_id,
    shopSlots: workspace.shop_slots,
    memberLimit: workspace.member_limit,
    deviceLimit: workspace.device_limit,
    entitlementExpiresAt: workspace.entitlement_expires_at,
  });
}

async function publicStorefrontAuthority(
  request: Request,
  environment: ConnectedWorkerEnvironment,
  url: URL,
): Promise<Response> {
  // P0-6: /v1/storefront/authority is an internal storefront -> connected Service Binding endpoint.
  // Reject public internet calls and rate-limit internal calls per workspaceId (never one global "unknown" IP bucket).
  const configuredSecret = environment.INTERNAL_SERVICE_SECRET?.trim();
  if (configuredSecret) {
    const provided = request.headers.get(INTERNAL_SERVICE_SECRET_HEADER) ?? "";
    if (!provided || !constantTimeStringEqual(provided, configuredSecret)) {
      return json({ error: "forbidden" }, 403);
    }
  } else if (url.hostname !== "connected.internal" && request.headers.has("CF-Connecting-IP")) {
    return json({ error: "forbidden" }, 403);
  }
  const workspaceId = url.searchParams.get("workspaceId");
  if (!validIdentity(workspaceId)) return json({ error: "invalid_request" }, 400);
  const limited = await hitRate(environment, "storefront_authority_workspace", workspaceId);
  if (limited) return limited;
  const workspace = await environment.DB.prepare(
    `SELECT features_json
       FROM connected_workspace
      WHERE workspace_id = ?1 AND revoked_at IS NULL
        AND (entitlement_expires_at IS NULL OR datetime(entitlement_expires_at) > CURRENT_TIMESTAMP)`,
  ).bind(workspaceId).first<Pick<WorkspaceRow, "features_json">>();
  if (!workspace || !hasWorkspaceFeature(workspace, STOREFRONT_FEATURE)) {
    return json({ error: "storefront_unavailable" }, 404);
  }
  return json({ workspaceId, storefrontActive: true });
}

async function mobileStorefrontAuthority(
  request: Request,
  environment: ConnectedWorkerEnvironment,
  url: URL,
): Promise<Response> {
  // Internal storefront -> connected Service Binding endpoint authenticating a paired mobile device
  // for read-only hosted storefront receipt pulls (Audit Package G1 / P0-7).
  const configuredSecret = environment.INTERNAL_SERVICE_SECRET?.trim();
  if (configuredSecret) {
    const provided = request.headers.get(INTERNAL_SERVICE_SECRET_HEADER) ?? "";
    if (!provided || !constantTimeStringEqual(provided, configuredSecret)) {
      return json({ error: "forbidden" }, 403);
    }
  } else if (url.hostname !== "connected.internal" && request.headers.has("CF-Connecting-IP")) {
    return json({ error: "forbidden" }, 403);
  }
  const workspaceId = url.searchParams.get("workspaceId");
  const deviceId = url.searchParams.get("deviceId");
  if (!validIdentity(workspaceId) || !validIdentity(deviceId)) {
    return json({ error: "invalid_request" }, 400);
  }
  const device = await authenticateDevice(request, environment, workspaceId, deviceId);
  if (!device) return json({ error: "unauthorized" }, 401);
  const workspace = await environment.DB.prepare(
    `SELECT features_json
       FROM connected_workspace
      WHERE workspace_id = ?1 AND revoked_at IS NULL
        AND (entitlement_expires_at IS NULL OR datetime(entitlement_expires_at) > CURRENT_TIMESTAMP)`,
  ).bind(workspaceId).first<Pick<WorkspaceRow, "features_json">>();
  if (!workspace || !hasWorkspaceFeature(workspace, STOREFRONT_FEATURE)) {
    return json({ error: "storefront_unavailable" }, 404);
  }
  return json({
    workspaceId: device.workspace_id,
    deviceId: device.device_id,
    memberId: device.member_id,
    storefrontActive: true,
  });
}

async function putProjection(request: Request, environment: ConnectedWorkerEnvironment): Promise<Response> {
  const bounded = await readBoundedJson(request, MAX_PROJECTION_BODY_BYTES);
  if (!bounded.ok) return bounded.response;
  const body = bounded.value;
  if (!isConnectedEnvelope(body)) return json({ error: "invalid_envelope" }, 400);
  const envelope = body;
  if (
    envelope.senderKind !== "desktop" ||
    envelope.recipientKind !== "device" ||
    envelope.senderId !== envelope.installationId ||
    envelope.recipientId !== envelope.deviceId ||
    !envelope.messageType.startsWith("projection.") ||
    Date.parse(envelope.expiresAt) <= Date.now()
  ) return json({ error: "invalid_projection_scope" }, 400);
  const workspace = await authenticateDesktop(request, environment, envelope.workspaceId);
  if (!workspace || workspace.installation_id !== envelope.installationId) return json({ error: "unauthorized" }, 401);
  if (!(await verifyEnvelopeSignature(envelope, workspace.desktop_signing_public_key))) {
    return json({ error: "invalid_signature" }, 403);
  }
  const device = await environment.DB.prepare(
    `SELECT workspace_id, device_id, member_id, token_hash, signing_public_key,
            encryption_public_key, revocation_epoch, revoked_at
       FROM connected_device WHERE workspace_id = ?1 AND device_id = ?2 AND revoked_at IS NULL`,
  ).bind(envelope.workspaceId, envelope.deviceId).first<DeviceRow>();
  if (!device || device.member_id !== envelope.memberId || envelope.revocationEpoch !== device.revocation_epoch) {
    return json({ error: "projection_recipient_rejected" }, 403);
  }
  const projectionType = envelope.messageType.slice("projection.".length);
  const result = await environment.DB.prepare(
    `INSERT INTO connected_projection
      (workspace_id, shop_id, member_id, device_id, projection_type, sequence, envelope_id,
       envelope_json, expires_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, CURRENT_TIMESTAMP)
     ON CONFLICT(workspace_id, shop_id, device_id, projection_type) DO UPDATE SET
       member_id = excluded.member_id,
       sequence = excluded.sequence,
       envelope_id = excluded.envelope_id,
       envelope_json = excluded.envelope_json,
       expires_at = excluded.expires_at,
       updated_at = CURRENT_TIMESTAMP
     WHERE excluded.sequence > connected_projection.sequence`,
  ).bind(
    envelope.workspaceId,
    envelope.shopId,
    envelope.memberId,
    envelope.deviceId,
    projectionType,
    envelope.sequence,
    envelope.envelopeId,
    JSON.stringify(envelope),
    envelope.expiresAt,
  ).run();
  if (!result.success) return json({ error: "projection_unavailable" }, 503);
  if (result.meta?.changes === 0) return json({ error: "stale_projection" }, 409);
  return json({ status: "stored", sequence: envelope.sequence }, 202);
}

async function invalidateCommandPolicies(
  request: Request,
  environment: ConnectedWorkerEnvironment,
): Promise<Response> {
  const bounded = await readBoundedJson(request, MAX_POLICY_INVALIDATE_BODY_BYTES);
  if (!bounded.ok) return bounded.response;
  const body = bounded.value;
  const input = body as { workspaceId?: unknown; memberId?: unknown };
  if (!validIdentity(input.workspaceId) || !validIdentity(input.memberId)) {
    return json({ error: "invalid_request" }, 400);
  }
  if (!(await authenticateDesktop(request, environment, input.workspaceId))) {
    return json({ error: "unauthorized" }, 401);
  }
  const outcomes = await environment.DB.batch([
    environment.DB.prepare(
      "DELETE FROM connected_command_policy WHERE workspace_id = ?1 AND member_id = ?2",
    ).bind(input.workspaceId, input.memberId),
    environment.DB.prepare(
      `UPDATE connected_command
          SET state = 'revoked', completed_at = CURRENT_TIMESTAMP
        WHERE workspace_id = ?1 AND member_id = ?2 AND state = 'queued'`,
    ).bind(input.workspaceId, input.memberId),
  ]);
  if (outcomes.some((outcome) => !outcome.success)) {
    return json({ error: "policy_invalidation_unavailable" }, 503);
  }
  return json({ memberId: input.memberId, status: "invalidated" });
}

async function getProjection(request: Request, environment: ConnectedWorkerEnvironment, url: URL): Promise<Response> {
  const workspaceId = url.searchParams.get("workspaceId");
  const deviceId = url.searchParams.get("deviceId");
  const shopId = url.searchParams.get("shopId");
  const type = url.searchParams.get("type");
  // shopId is OPTIONAL: a freshly paired phone does not know it (the exchange reply carries none). Absent = "the
  // device's own live projection"; present but malformed is still a 400.
  if (!validIdentity(workspaceId) || !validIdentity(deviceId) || (shopId !== null && !validIdentity(shopId)) || !type || !/^[a-z0-9._-]{2,95}$/.test(type)) {
    return json({ error: "invalid_request" }, 400);
  }
  const sinceRaw = url.searchParams.get("sinceSequence");
  const since = sinceRaw === null ? null : /^\d{1,15}$/.test(sinceRaw) ? Number(sinceRaw) : Number.NaN;
  if (since !== null && !Number.isSafeInteger(since)) return json({ error: "invalid_request" }, 400);
  const device = await authenticateDevice(request, environment, workspaceId, deviceId);
  if (!device) return json({ error: "unauthorized" }, 401);
  const limited = await hitRate(environment, "projection_get", `${workspaceId}:${deviceId}`);
  if (limited) return limited;
  type ProjectionRow = { shop_id: string; envelope_json: string; expires_at: string; sequence: number };
  let row: ProjectionRow | null;
  if (shopId !== null) {
    row = await environment.DB.prepare(
      `SELECT shop_id, envelope_json, expires_at, sequence FROM connected_projection
        WHERE workspace_id = ?1 AND shop_id = ?2 AND device_id = ?3 AND member_id = ?4 AND projection_type = ?5`,
    ).bind(workspaceId, shopId, deviceId, device.member_id, type).first<ProjectionRow>();
    if (row && Date.parse(row.expires_at) <= Date.now()) row = null;
  } else {
    // Scoped to THIS device and member, like the query above. Zero live shops = not approved yet (404); one = serve it;
    // more = the phone must choose (409 with the ids, which are the device's own).
    const found = await environment.DB.prepare(
      `SELECT shop_id, envelope_json, expires_at, sequence FROM connected_projection
        WHERE workspace_id = ?1 AND device_id = ?2 AND member_id = ?3 AND projection_type = ?4
        ORDER BY shop_id ASC LIMIT 20`,
    ).bind(workspaceId, deviceId, device.member_id, type).all<ProjectionRow>();
    const live = (found.results ?? []).filter((candidate) => Date.parse(candidate.expires_at) > Date.now());
    if (live.length > 1) return json({ error: "shop_required", shops: live.map((candidate) => candidate.shop_id) }, 409);
    row = live[0] ?? null;
  }
  if (!row) return json({ error: "projection_unavailable" }, 404);
  // Weak ETag from (device, kind, sequence): a newer sequence is the only way the body changes.
  const etag = `W/"${deviceId}.${type}.${row.sequence}"`;
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ETag: etag };
  if ((since !== null && since >= row.sequence) || etagMatches(request.headers.get("If-None-Match"), etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(row.envelope_json, { status: 200, headers: { "Content-Type": "application/json", ...headers } });
}

async function submitCommand(request: Request, environment: ConnectedWorkerEnvironment): Promise<Response> {
  const parsed = await readBoundedJson(request, MAX_COMMAND_BODY_BYTES);
  if (!parsed.ok) return parsed.response;
  const body = parsed.value;
  if (!isConnectedEnvelope(body)) return json({ error: "invalid_envelope" }, 400);
  const envelope = body;
  const nowMs = Date.now();
  const expiresAtMs = ISO_UTC_TIMESTAMP.test(envelope.expiresAt) ? Date.parse(envelope.expiresAt) : Number.NaN;
  if (
    envelope.senderKind !== "device" ||
    envelope.recipientKind !== "desktop" ||
    envelope.senderId !== envelope.deviceId ||
    envelope.recipientId !== envelope.installationId ||
    !envelope.messageType.startsWith("command.") ||
    envelope.messageType === "command.result" ||
    !Number.isFinite(expiresAtMs) ||
    expiresAtMs <= nowMs ||
    expiresAtMs > nowMs + MAX_COMMAND_TTL_MS
  ) return json({ error: "invalid_command_scope" }, 400);
  const device = await authenticateDevice(request, environment, envelope.workspaceId, envelope.deviceId);
  if (!device || device.member_id !== envelope.memberId) {
    return json({ error: "unauthorized" }, 401);
  }
  const limited = await hitRate(environment, "command_submit", `${envelope.workspaceId}:${envelope.deviceId}`);
  if (limited) return limited;
  const workspace = await environment.DB.prepare(
    "SELECT installation_id, revoked_at FROM connected_workspace WHERE workspace_id = ?1",
  ).bind(envelope.workspaceId).first<{ installation_id: string; revoked_at: string | null }>();
  if (!workspace || workspace.revoked_at || workspace.installation_id !== envelope.installationId) {
    return json({ error: "workspace_scope_rejected" }, 403);
  }
  if (!(await verifyEnvelopeSignature(envelope, device.signing_public_key))) {
    return json({ error: "invalid_signature" }, 403);
  }
  const policy = await environment.DB.prepare(
    `SELECT policy_version, member_revocation_epoch, allowed_commands_json,
            expires_at, device_revocation_epoch
       FROM connected_command_policy
      WHERE workspace_id = ?1 AND shop_id = ?2 AND member_id = ?3 AND device_id = ?4`,
  ).bind(
    envelope.workspaceId,
    envelope.shopId,
    envelope.memberId,
    envelope.deviceId,
  ).first<{
    policy_version: number;
    member_revocation_epoch: number;
    allowed_commands_json: string;
    expires_at: string;
    device_revocation_epoch: number;
  }>();
  let allowed = false;
  if (
    policy &&
    Date.parse(policy.expires_at) > Date.now() &&
    policy.policy_version === envelope.sequence &&
    policy.member_revocation_epoch === envelope.revocationEpoch &&
    policy.device_revocation_epoch === device.revocation_epoch
  ) {
    try {
      const commands = JSON.parse(policy.allowed_commands_json) as unknown;
      allowed = Array.isArray(commands) && commands.every(isRemoteCommandType) &&
        commands.some((command) => command === envelope.messageType);
    } catch {
      allowed = false;
    }
  }
  if (!allowed) return json({ error: "command_not_authorized" }, 403);
  const digest = await sha256Hex(canonicalConnectedEnvelopeBytes(envelope));
  const existing = await environment.DB.prepare(
    `SELECT relay_sequence, workspace_id, command_id, idempotency_key, envelope_digest, shop_id,
            member_id, device_id, envelope_json, state, expires_at, result_digest, result_json
       FROM connected_command
      WHERE workspace_id = ?1 AND (command_id = ?2 OR idempotency_key = ?3)`,
  ).bind(envelope.workspaceId, envelope.envelopeId, envelope.idempotencyKey).first<CommandRow>();
  if (existing) {
    if (existing.envelope_digest !== digest) return json({ error: "idempotency_conflict" }, 409);
    return json({ commandId: existing.command_id, state: existing.state, relaySequence: existing.relay_sequence }, 200);
  }
  let result: D1RunResult;
  try {
    result = await environment.DB.prepare(
      `INSERT INTO connected_command
        (workspace_id, command_id, idempotency_key, envelope_digest, shop_id, member_id, device_id,
         envelope_json, state, expires_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'queued', ?9
       WHERE EXISTS (
        SELECT 1 FROM connected_device
        WHERE workspace_id = ?1 AND device_id = ?7 AND revoked_at IS NULL
       )`,
    ).bind(
      envelope.workspaceId,
      envelope.envelopeId,
      envelope.idempotencyKey,
      digest,
      envelope.shopId,
      envelope.memberId,
      envelope.deviceId,
      JSON.stringify(envelope),
      envelope.expiresAt,
    ).run();
  } catch {
    // Handle concurrent UNIQUE(workspace_id, command_id/idempotency_key) race idempotently.
    const raced = await environment.DB.prepare(
      `SELECT relay_sequence, command_id, envelope_digest, state
         FROM connected_command
        WHERE workspace_id = ?1 AND (command_id = ?2 OR idempotency_key = ?3)`,
    ).bind(envelope.workspaceId, envelope.envelopeId, envelope.idempotencyKey).first<
      Pick<CommandRow, "relay_sequence" | "command_id" | "envelope_digest" | "state">
    >();
    if (raced) {
      if (raced.envelope_digest !== digest) return json({ error: "idempotency_conflict" }, 409);
      return json({ commandId: raced.command_id, state: raced.state, relaySequence: raced.relay_sequence }, 200);
    }
    return json({ error: "command_unavailable" }, 503);
  }
  if (!result.success) return json({ error: "command_unavailable" }, 503);
  // The device was revoked between authentication and now: nothing may stay queued for it.
  if (result.meta?.changes === 0) return json({ error: "unauthorized" }, 401);
  return json({ commandId: envelope.envelopeId, state: "queued", relaySequence: result.meta?.last_row_id ?? null }, 202);
}

async function pollCommands(request: Request, environment: ConnectedWorkerEnvironment, url: URL): Promise<Response> {
  const workspaceId = url.searchParams.get("workspaceId");
  const shopId = url.searchParams.get("shopId");
  const afterRaw = url.searchParams.get("after") ?? "0";
  const limitRaw = url.searchParams.get("limit") ?? "50";
  const after = Number(afterRaw);
  const limit = Number(limitRaw);
  if (!validIdentity(workspaceId) || !validIdentity(shopId) || !Number.isSafeInteger(after) || after < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > MAX_POLL_LIMIT) {
    return json({ error: "invalid_request" }, 400);
  }
  if (!(await authenticateDesktop(request, environment, workspaceId))) return json({ error: "unauthorized" }, 401);
  await environment.DB.prepare(
    `UPDATE connected_command SET state = 'expired', completed_at = CURRENT_TIMESTAMP
      WHERE workspace_id = ?1 AND state = 'queued' AND expires_at <= ?2`,
  ).bind(workspaceId, new Date().toISOString()).run();
  await pruneFinishedCommands(environment).catch(() => {});
  const rows = await environment.DB.prepare(
    `SELECT relay_sequence, command_id, envelope_json
       FROM connected_command
      WHERE workspace_id = ?1 AND shop_id = ?2 AND relay_sequence > ?3 AND state = 'queued'
      ORDER BY relay_sequence ASC LIMIT ?4`,
  ).bind(workspaceId, shopId, after, limit).all<{ relay_sequence: number; command_id: string; envelope_json: string }>();
  const commands = (rows.results ?? []).map((row) => ({
    relaySequence: row.relay_sequence,
    commandId: row.command_id,
    envelope: JSON.parse(row.envelope_json) as unknown,
  }));
  // Presence lets the desktop poll quickly only while a phone is in use and
  // fall back to a slow heartbeat when none is paired (poll-cadence.ts). A
  // device counts as active for two minutes after any authenticated request
  // (authenticateDevice stamps last_seen_at). No identifiers leave the relay.
  const presence = await environment.DB.prepare(
    `SELECT COUNT(*) AS paired,
            COALESCE(SUM(CASE WHEN last_seen_at IS NOT NULL
                               AND datetime(last_seen_at) > datetime('now', '-120 seconds')
                              THEN 1 ELSE 0 END), 0) AS active
       FROM connected_device
      WHERE workspace_id = ?1 AND revoked_at IS NULL`,
  ).bind(workspaceId).first<{ paired: number; active: number }>();
  return json({
    commands,
    nextCursor: commands.at(-1)?.relaySequence ?? after,
    pairedDevices: Number(presence?.paired ?? 0),
    activeDevices: Number(presence?.active ?? 0),
  });
}

async function completeCommand(
  request: Request,
  environment: ConnectedWorkerEnvironment,
  commandId: string,
): Promise<Response> {
  const bounded = await readBoundedJson(request, MAX_COMPLETE_BODY_BYTES);
  if (!bounded.ok) return bounded.response;
  const body = bounded.value;
  const input = body as { state?: unknown; envelope?: unknown };
  if (!(["committed", "rejected", "conflict"] as const).includes(input.state as "committed") || !isConnectedEnvelope(input.envelope)) {
    return json({ error: "invalid_request" }, 400);
  }
  const envelope = input.envelope;
  if (
    envelope.envelopeId !== commandId ||
    envelope.messageType !== "command.result" ||
    envelope.senderKind !== "desktop" ||
    envelope.recipientKind !== "device" ||
    envelope.senderId !== envelope.installationId ||
    envelope.recipientId !== envelope.deviceId ||
    Date.parse(envelope.expiresAt) <= Date.now()
  ) return json({ error: "invalid_result_scope" }, 400);
  const workspace = await authenticateDesktop(request, environment, envelope.workspaceId);
  if (!workspace || workspace.installation_id !== envelope.installationId) return json({ error: "unauthorized" }, 401);
  if (!(await verifyEnvelopeSignature(envelope, workspace.desktop_signing_public_key))) return json({ error: "invalid_signature" }, 403);
  const command = await environment.DB.prepare(
    `SELECT relay_sequence, workspace_id, command_id, idempotency_key, envelope_digest, shop_id,
            member_id, device_id, envelope_json, state, expires_at, result_digest, result_json
       FROM connected_command WHERE workspace_id = ?1 AND command_id = ?2`,
  ).bind(envelope.workspaceId, commandId).first<CommandRow>();
  if (!command || command.shop_id !== envelope.shopId || command.member_id !== envelope.memberId || command.device_id !== envelope.deviceId) {
    return json({ error: "command_not_found" }, 404);
  }
  const digest = await sha256Hex(canonicalConnectedEnvelopeBytes(envelope));
  if (command.state !== "queued") {
    if (command.state === input.state && command.result_digest === digest) {
      return json({ commandId, state: command.state }, 200);
    }
    return json({ error: "terminal_conflict", state: command.state }, 409);
  }
  const result = await environment.DB.prepare(
    `UPDATE connected_command
        SET state = ?1, result_digest = ?2, result_json = ?3, completed_at = CURRENT_TIMESTAMP
      WHERE workspace_id = ?4 AND command_id = ?5 AND state = 'queued'`,
  ).bind(input.state, digest, JSON.stringify(envelope), envelope.workspaceId, commandId).run();
  if (!result.success || result.meta?.changes === 0) return json({ error: "command_completion_conflict" }, 409);
  await pruneFinishedCommands(environment).catch(() => {});
  return json({ commandId, state: input.state }, 200);
}

async function commandStatus(
  request: Request,
  environment: ConnectedWorkerEnvironment,
  commandId: string,
  url: URL,
): Promise<Response> {
  const workspaceId = url.searchParams.get("workspaceId");
  const deviceId = url.searchParams.get("deviceId");
  if (!validIdentity(workspaceId) || !validIdentity(deviceId)) return json({ error: "invalid_request" }, 400);
  const device = await authenticateDevice(request, environment, workspaceId, deviceId);
  if (!device) return json({ error: "unauthorized" }, 401);
  const limited = await hitRate(environment, "command_status", `${workspaceId}:${deviceId}`);
  if (limited) return limited;
  let command = await environment.DB.prepare(
    `SELECT relay_sequence, workspace_id, command_id, idempotency_key, envelope_digest, shop_id,
            member_id, device_id, envelope_json, state, expires_at, result_digest, result_json
       FROM connected_command WHERE workspace_id = ?1 AND command_id = ?2 AND device_id = ?3`,
  ).bind(workspaceId, commandId, deviceId).first<CommandRow>();
  if (!command || command.member_id !== device.member_id) return json({ error: "command_not_found" }, 404);
  if (command.state === "queued" && Date.parse(command.expires_at) <= Date.now()) {
    await environment.DB.prepare(
      `UPDATE connected_command SET state = 'expired', completed_at = CURRENT_TIMESTAMP
        WHERE workspace_id = ?1 AND command_id = ?2 AND state = 'queued'`,
    ).bind(workspaceId, commandId).run();
    command = { ...command, state: "expired" };
  }
  return json({
    commandId,
    state: command.state,
    relaySequence: command.relay_sequence,
    result: command.result_json ? JSON.parse(command.result_json) as unknown : null,
  });
}

async function revokeDevice(
  request: Request,
  environment: ConnectedWorkerEnvironment,
  deviceId: string,
): Promise<Response> {
  const bounded = await readBoundedJson(request, MAX_REVOKE_BODY_BYTES);
  if (!bounded.ok) return bounded.response;
  const body = bounded.value;
  const input = body as { workspaceId?: unknown; revocationEpoch?: unknown };
  if (!validIdentity(input.workspaceId) || !Number.isSafeInteger(input.revocationEpoch) || (input.revocationEpoch as number) < 1) {
    return json({ error: "invalid_request" }, 400);
  }
  if (!(await authenticateDesktop(request, environment, input.workspaceId))) return json({ error: "unauthorized" }, 401);
  const device = await environment.DB.prepare(
    "SELECT revocation_epoch, revoked_at FROM connected_device WHERE workspace_id = ?1 AND device_id = ?2",
  ).bind(input.workspaceId, deviceId).first<{ revocation_epoch: number; revoked_at: string | null }>();
  if (!device) return json({ error: "device_not_found" }, 404);
  if (input.revocationEpoch <= device.revocation_epoch) return json({ error: "revocation_epoch_conflict" }, 409);
  try {
    await environment.DB.batch([
      environment.DB.prepare(
        `UPDATE connected_device SET revoked_at = CURRENT_TIMESTAMP, revocation_epoch = ?1
          WHERE workspace_id = ?2 AND device_id = ?3`,
      ).bind(input.revocationEpoch, input.workspaceId, deviceId),
      environment.DB.prepare(
        "DELETE FROM connected_projection WHERE workspace_id = ?1 AND device_id = ?2",
      ).bind(input.workspaceId, deviceId),
      environment.DB.prepare(
        `UPDATE connected_command SET state = 'revoked', completed_at = CURRENT_TIMESTAMP
          WHERE workspace_id = ?1 AND device_id = ?2 AND state = 'queued'`,
      ).bind(input.workspaceId, deviceId),
      environment.DB.prepare(
        "DELETE FROM connected_command_policy WHERE workspace_id = ?1 AND device_id = ?2",
      ).bind(input.workspaceId, deviceId),
    ]);
  } catch {
    return json({ error: "revocation_unavailable" }, 503);
  }
  return json({ deviceId, status: "revoked", revocationEpoch: input.revocationEpoch });
}

async function health(environment: ConnectedWorkerEnvironment): Promise<Response> {
  try {
    await environment.DB.prepare("SELECT workspace_id FROM connected_workspace LIMIT 1").first<{ workspace_id: string }>();
    await environment.DB.prepare("SELECT device_id FROM connected_device LIMIT 1").first<{ device_id: string }>();
    await environment.DB.prepare("SELECT command_id FROM connected_command LIMIT 1").first<{ command_id: string }>();
    await environment.DB.prepare("SELECT bucket FROM connected_rate_limit LIMIT 1").first<{ bucket: string }>();
    // Migration 0003 (pairing key proof): without it createPairing and exchange fail, so say so here first.
    await environment.DB.prepare("SELECT desktop_key_proof FROM connected_pairing LIMIT 1").first<{ desktop_key_proof: string | null }>();
    // Migration 0004 (device token lifetime): without it every phone call would fail, so say so here first.
    await environment.DB.prepare("SELECT token_issued_at FROM connected_device LIMIT 1").first<{ token_issued_at: number | null }>();
    parsedKeyring(environment.SF_LICENSE_TRIAL_PUBLIC_KEYS);
    parsedKeyring(environment.SF_LICENSE_PERMANENT_PUBLIC_KEYS);
    const productMajor = Number(environment.PRODUCT_MAJOR);
    if (!Number.isSafeInteger(productMajor) || productMajor < 1) throw new Error("invalid product major");
    return json({ status: "ok", protocolVersion: 1 });
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}

function withCors(response: Response, origin: string | null, preflight: boolean): Response {
  const headers = new Headers(response.headers);
  headers.append("Vary", "Origin");
  if (origin) for (const [name, value] of Object.entries(corsHeaders(origin, preflight))) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function handleConnectedRequest(
  request: Request,
  environment: ConnectedWorkerEnvironment,
): Promise<Response> {
  const requestOrigin = request.headers.get("Origin");
  const origin = allowedOrigin(requestOrigin, parseAllowedOrigins(environment.PWA_ORIGINS));
  if (request.method === "OPTIONS" && requestOrigin !== null) {
    // A preflight is answered here and never reaches a route: allowed origins get 204, others get nothing.
    const status = origin ? 204 : 403;
    return withCors(new Response(null, { status, headers: { "Cache-Control": "no-store" } }), origin, true);
  }
  return withCors(await routeRequest(request, environment), origin, false);
}

async function routeRequest(
  request: Request,
  environment: ConnectedWorkerEnvironment,
): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/healthz") return health(environment);
  if (request.method === "POST" && url.pathname === "/v1/bootstrap") return bootstrap(request, environment);
  if (request.method === "POST" && url.pathname === "/v1/desktop/pairings") return createPairing(request, environment);
  if (request.method === "POST" && url.pathname === "/v1/pairings/exchange") return exchangePairing(request, environment);
  if (request.method === "POST" && url.pathname === "/v1/devices/rotate-token") return rotateDeviceToken(request, environment);
  if (request.method === "GET" && url.pathname === "/v1/desktop/authority") return workspaceAuthority(request, environment, url);
  if (request.method === "GET" && url.pathname === "/v1/storefront/authority") return publicStorefrontAuthority(request, environment, url);
  if (request.method === "GET" && url.pathname === "/v1/mobile/authority") return mobileStorefrontAuthority(request, environment, url);
  if (request.method === "GET" && url.pathname === "/v1/desktop/devices") return listDevices(request, environment, url);
  if (request.method === "PUT" && url.pathname === "/v1/desktop/projections") return putProjection(request, environment);
  if (request.method === "PUT" && url.pathname === "/v1/desktop/command-policies") return putCommandPolicy(request, environment);
  if (request.method === "DELETE" && url.pathname === "/v1/desktop/command-policies") return invalidateCommandPolicies(request, environment);
  if (request.method === "GET" && url.pathname === "/v1/projections") return getProjection(request, environment, url);
  if (request.method === "POST" && url.pathname === "/v1/commands") return submitCommand(request, environment);
  if (request.method === "GET" && url.pathname === "/v1/desktop/commands") return pollCommands(request, environment, url);

  const resultMatch = /^\/v1\/desktop\/commands\/([A-Za-z0-9][A-Za-z0-9_-]{7,127})\/result$/.exec(url.pathname);
  if (request.method === "POST" && resultMatch?.[1]) return completeCommand(request, environment, resultMatch[1]);
  const commandMatch = /^\/v1\/commands\/([A-Za-z0-9][A-Za-z0-9_-]{7,127})$/.exec(url.pathname);
  if (request.method === "GET" && commandMatch?.[1]) return commandStatus(request, environment, commandMatch[1], url);
  const revokeMatch = /^\/v1\/desktop\/devices\/([A-Za-z0-9][A-Za-z0-9_-]{7,127})\/revoke$/.exec(url.pathname);
  if (request.method === "POST" && revokeMatch?.[1]) return revokeDevice(request, environment, revokeMatch[1]);
  return json({ error: "not_found" }, 404);
}

function commandRetentionSeconds(environment: ConnectedWorkerEnvironment): number {
  const parsed = Number(environment.COMMAND_RETENTION_SECONDS);
  return Number.isSafeInteger(parsed) && parsed >= 60 ? parsed : DEFAULT_COMMAND_RETENTION_SECONDS;
}

/**
 * Retention rule for finished commands: removes sealed terminal rows older than
 * COMMAND_RETENTION_SECONDS (default 7 days) in bounded batches so old ciphertexts
 * do not accumulate indefinitely in D1. Active queued commands are never touched.
 */
export async function pruneFinishedCommands(
  environment: ConnectedWorkerEnvironment,
  nowMs = Date.now(),
): Promise<number> {
  const cutoffIso = new Date(nowMs - commandRetentionSeconds(environment) * 1000)
    .toISOString()
    .replace("T", " ")
    .replace(/\.\d{3}Z$/, "");
  const deleted = await environment.DB.prepare(
    `DELETE FROM connected_command
      WHERE rowid IN (
        SELECT rowid FROM connected_command
         WHERE state IN ('committed', 'rejected', 'conflict', 'expired', 'revoked')
           AND completed_at IS NOT NULL
           AND datetime(completed_at) <= datetime(?1)
         LIMIT ?2
      )`,
  ).bind(cutoffIso, COMMAND_PRUNE_BATCH).run();
  return Number(deleted.meta?.changes ?? 0);
}

export async function handleConnectedScheduled(
  _controller: unknown,
  environment: ConnectedWorkerEnvironment,
): Promise<void> {
  await pruneFinishedCommands(environment);
}

export default { fetch: handleConnectedRequest, scheduled: handleConnectedScheduled };
