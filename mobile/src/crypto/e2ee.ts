import { gcm } from "@noble/ciphers/aes";
import { ed25519, x25519 } from "@noble/curves/ed25519";
import { hkdf } from "@noble/hashes/hkdf";
import { pbkdf2 } from "@noble/hashes/pbkdf2";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils";
import { getRandomBytes } from "expo-crypto";

export const CONNECTED_PROTOCOL_VERSION = 1 as const;
export const CONNECTED_CIPHER_ALGORITHM_V2 = "x25519+aes-256-gcm-v2" as const;
export const CONNECTED_SIGNATURE_ALGORITHM = "ed25519-v1" as const;
export const CONNECTED_X25519_HKDF_INFO = "sahelflow-connected-x25519-aes256gcm-v2" as const;
export const DESKTOP_KEY_CONTEXT_RSA = "sahelflow.pairing.rsa-key.v1" as const;
export const DESKTOP_KEY_CONTEXT_X25519 = "sahelflow.pairing.x25519-key.v2" as const;
export const TOKEN_ROTATION_PROOF_DOMAIN = "sahelflow.device-token-rotate.v1" as const;

const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;
const AES_KEY_BYTES = 32;
const X25519_KEY_BYTES = 32;
const ED25519_SIG_BYTES = 64;

const OPAQUE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/;
const HEX_ID = /^[0-9a-f]{32}$/i;
const HEX_DIGEST = /^[0-9a-f]{64}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const MESSAGE_TYPE = /^[a-z][a-z0-9._-]{2,95}$/;
const PIN_PATTERN = /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/;
const DESKTOP_KEY_PROOF = /^[A-Za-z0-9+/_-]{16,500}={0,2}\.[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const MAX_CIPHERTEXT_CHARS = 512 * 1024;
const MAX_JWK_CHARS = 4096;

/**
 * Pure Hermes-safe UTF-8 encoder (P2-5: zero reliance on global TextEncoder/TextDecoder).
 */
export function utf8Encode(text: string): Uint8Array {
  return utf8ToBytes(text);
}

/**
 * Pure Hermes-safe UTF-8 decoder (P2-5: handles multi-byte Arabic/Darija/emoji cleanly
 * even when Hermes omits or limits global TextDecoder).
 */
export function utf8Decode(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  const len = bytes.length;
  while (i < len) {
    const b0 = bytes[i++]!;
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0 && i < len) {
      const b1 = bytes[i++]!;
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < len) {
      const b1 = bytes[i++]!;
      const b2 = bytes[i++]!;
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < len) {
      const b1 = bytes[i++]!;
      const b2 = bytes[i++]!;
      const b3 = bytes[i++]!;
      const cp =
        (((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)) -
        0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      out += "\uFFFD";
    }
  }
  return out;
}

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64_CHARS.length; i += 1) {
    table[B64_CHARS.charCodeAt(i)] = i;
  }
  return table;
})();

export function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(triple >> 18) & 0x3f]!;
    out += B64_CHARS[(triple >> 12) & 0x3f]!;
    out += i + 1 < bytes.length ? B64_CHARS[(triple >> 6) & 0x3f]! : "=";
    out += i + 2 < bytes.length ? B64_CHARS[triple & 0x3f]! : "=";
  }
  return out;
}

export function fromBase64(b64: string): Uint8Array {
  const clean = b64.trim();
  if (clean.length === 0) return new Uint8Array(0);
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(clean, "base64"));
  }
  const normalized = clean.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = normalized.endsWith("==") ? 2 : normalized.endsWith("=") ? 1 : 0;
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const out = new Uint8Array((padded.length / 4) * 3 - padLen);
  let outIdx = 0;
  for (let i = 0; i < padded.length; i += 4) {
    const v0 = B64_LOOKUP[padded.charCodeAt(i)] ?? 0;
    const v1 = B64_LOOKUP[padded.charCodeAt(i + 1)] ?? 0;
    const v2 = padded[i + 2] === "=" ? 0 : (B64_LOOKUP[padded.charCodeAt(i + 2)] ?? 0);
    const v3 = padded[i + 3] === "=" ? 0 : (B64_LOOKUP[padded.charCodeAt(i + 3)] ?? 0);
    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (outIdx < out.length) out[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < out.length) out[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < out.length) out[outIdx++] = triple & 0xff;
  }
  return out;
}

export function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function fromBase64Url(b64url: string): Uint8Array {
  const normalized = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  return fromBase64(padded);
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

/**
 * Cryptographically secure random bytes backed by Android SecureRandom (`expo-crypto`)
 * or WebCrypto on Node/Vitest. Fails closed (P0-8: zero insecure PRNG fallback).
 */
export function randomBytes(length: number): Uint8Array {
  if (!Number.isInteger(length) || length < 0) {
    throw new RangeError("randomBytes length must be a non-negative integer");
  }
  if (length === 0) return new Uint8Array(0);
  if (typeof getRandomBytes === "function") {
    const out = getRandomBytes(length);
    if (out instanceof Uint8Array && out.byteLength === length) {
      return out;
    }
  }
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    const out = new Uint8Array(length);
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  throw new Error("CSPRNG_UNAVAILABLE: native cryptographic randomness is required");
}

export function randomHex(byteLength: number): string {
  return bytesToHex(randomBytes(byteLength));
}

export function sha256Hex(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? utf8Encode(data) : data;
  return bytesToHex(sha256(bytes));
}

export function pkcs8ToRaw32(pkcs8Base64: string): Uint8Array {
  const der = fromBase64(pkcs8Base64);
  if (der.byteLength < 32) {
    throw new Error("Invalid PKCS#8 private key length");
  }
  return der.subarray(der.byteLength - 32);
}

export function x25519PublicKeyToJwk(rawPublicKeyB64: string): string {
  const raw = fromBase64(rawPublicKeyB64);
  if (raw.byteLength !== X25519_KEY_BYTES) {
    throw new Error("X25519 public key must be 32 bytes");
  }
  return JSON.stringify({
    kty: "OKP",
    crv: "X25519",
    x: toBase64Url(raw),
  });
}

export function jwkToX25519PublicKey(jwkString: string): Uint8Array {
  if (typeof jwkString !== "string" || jwkString.length < 32 || jwkString.length > MAX_JWK_CHARS) {
    throw new TypeError("Invalid X25519 JWK string");
  }
  const jwk = JSON.parse(jwkString) as Record<string, unknown>;
  if (
    !jwk ||
    jwk.kty !== "OKP" ||
    jwk.crv !== "X25519" ||
    typeof jwk.x !== "string" ||
    !BASE64URL.test(jwk.x)
  ) {
    throw new TypeError("Key is not an OKP X25519 JWK");
  }
  const raw = fromBase64Url(jwk.x);
  if (raw.byteLength !== X25519_KEY_BYTES) {
    throw new TypeError("X25519 JWK public key must decode to 32 bytes");
  }
  return raw;
}

export interface DeviceKeyBundle {
  signingPrivateKey: string;
  signingPublicKey: string;
  encryptionPrivateKey: string;
  encryptionPublicKey: string;
  encryptionPublicKeyJwk: string;
}

/**
 * Generates fresh Ed25519 (signing) + X25519 (key agreement) keypairs for Android Keystore.
 * Pure audited @noble/curves — works identically on Hermes Android and Node/Vitest.
 */
export function generateDeviceKeyBundle(): DeviceKeyBundle {
  const signPriv = randomBytes(32);
  const signPub = ed25519.getPublicKey(signPriv);
  const encPriv = randomBytes(32);
  const encPub = x25519.getPublicKey(encPriv);
  const encPubB64 = toBase64(encPub);
  return {
    signingPrivateKey: toBase64(signPriv),
    signingPublicKey: toBase64(signPub),
    encryptionPrivateKey: toBase64(encPriv),
    encryptionPublicKey: encPubB64,
    encryptionPublicKeyJwk: x25519PublicKeyToJwk(encPubB64),
  };
}

/**
 * Computes the human-verifiable 16-hex fingerprint ("XXXX-XXXX-XXXX-XXXX")
 * matching desktop src/lib/connected-platform/web/fingerprint.ts.
 */
export function computeKeyFingerprint(rawPublicKeyB64: string): string {
  const digest = sha256(fromBase64(rawPublicKeyB64));
  let hex = "";
  for (let i = 0; i < 8; i += 1) {
    hex += (digest[i] ?? 0).toString(16).padStart(2, "0").toUpperCase();
  }
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

export function signPayload(payload: Uint8Array | string, signingPrivateKeyB64: string): string {
  const msg = typeof payload === "string" ? utf8Encode(payload) : payload;
  const sig = ed25519.sign(msg, fromBase64(signingPrivateKeyB64));
  return toBase64(sig);
}

export function verifySignature(
  payload: Uint8Array | string,
  signatureB64: string,
  signingPublicKeyB64: string,
): boolean {
  try {
    const msg = typeof payload === "string" ? utf8Encode(payload) : payload;
    const sig = fromBase64(signatureB64);
    const pub = fromBase64(signingPublicKeyB64);
    if (sig.byteLength !== ED25519_SIG_BYTES || pub.byteLength !== 32) return false;
    return ed25519.verify(sig, msg, pub);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Canonical Connected Protocol v2 (`x25519+aes-256-gcm-v2`) — Bit-for-bit
// parity with Desktop `src/lib/connected-platform/envelope.ts` & `payload-crypto.ts`.
// ---------------------------------------------------------------------------

export interface ConnectedEnvelope {
  protocolVersion: typeof CONNECTED_PROTOCOL_VERSION;
  envelopeId: string;
  idempotencyKey: string;
  workspaceId: string;
  shopId: string;
  memberId: string;
  deviceId: string;
  installationId: string;
  senderKind: "desktop" | "device";
  senderId: string;
  recipientKind: "desktop" | "device";
  recipientId: string;
  messageType: string;
  sequence: number;
  issuedAt: string;
  expiresAt: string;
  revocationEpoch: number;
  cipherAlgorithm: typeof CONNECTED_CIPHER_ALGORITHM_V2 | "rsa-oaep-256+aes-256-gcm-v1";
  encryptionKeyId: string;
  aadDigest: string;
  ciphertext: string;
  signatureAlgorithm: typeof CONNECTED_SIGNATURE_ALGORITHM;
  signingKeyId: string;
  signature: string;
}

export type ConnectedEnvelopeMetadata = Omit<
  ConnectedEnvelope,
  "aadDigest" | "ciphertext" | "signature"
>;

function validOpaqueId(value: unknown): value is string {
  return typeof value === "string" && OPAQUE_ID.test(value);
}

function validIdentity(value: unknown): value is string {
  return typeof value === "string" && (HEX_ID.test(value) || OPAQUE_ID.test(value));
}

function validIso(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

export function isConnectedEnvelope(value: unknown): value is ConnectedEnvelope {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const env = value as Partial<ConnectedEnvelope>;
  return (
    env.protocolVersion === CONNECTED_PROTOCOL_VERSION &&
    validOpaqueId(env.envelopeId) &&
    validOpaqueId(env.idempotencyKey) &&
    validIdentity(env.workspaceId) &&
    validIdentity(env.shopId) &&
    validIdentity(env.memberId) &&
    validIdentity(env.deviceId) &&
    validIdentity(env.installationId) &&
    (env.senderKind === "desktop" || env.senderKind === "device") &&
    validIdentity(env.senderId) &&
    (env.recipientKind === "desktop" || env.recipientKind === "device") &&
    validIdentity(env.recipientId) &&
    typeof env.messageType === "string" &&
    MESSAGE_TYPE.test(env.messageType) &&
    Number.isSafeInteger(env.sequence) &&
    (env.sequence ?? -1) >= 0 &&
    validIso(env.issuedAt) &&
    validIso(env.expiresAt) &&
    Date.parse(env.expiresAt) > Date.parse(env.issuedAt) &&
    Number.isSafeInteger(env.revocationEpoch) &&
    (env.revocationEpoch ?? -1) >= 0 &&
    (env.cipherAlgorithm === CONNECTED_CIPHER_ALGORITHM_V2 ||
      env.cipherAlgorithm === "rsa-oaep-256+aes-256-gcm-v1") &&
    validOpaqueId(env.encryptionKeyId) &&
    typeof env.aadDigest === "string" &&
    HEX_DIGEST.test(env.aadDigest) &&
    typeof env.ciphertext === "string" &&
    env.ciphertext.length > 0 &&
    env.ciphertext.length <= MAX_CIPHERTEXT_CHARS &&
    BASE64.test(env.ciphertext) &&
    env.signatureAlgorithm === CONNECTED_SIGNATURE_ALGORITHM &&
    validOpaqueId(env.signingKeyId) &&
    typeof env.signature === "string" &&
    env.signature.length >= 40 &&
    env.signature.length <= 256 &&
    BASE64.test(env.signature)
  );
}

export function canonicalConnectedAadBytes(metadata: ConnectedEnvelopeMetadata): Uint8Array {
  return utf8Encode(
    JSON.stringify([
      metadata.protocolVersion,
      metadata.envelopeId,
      metadata.idempotencyKey,
      metadata.workspaceId,
      metadata.shopId,
      metadata.memberId,
      metadata.deviceId,
      metadata.installationId,
      metadata.senderKind,
      metadata.senderId,
      metadata.recipientKind,
      metadata.recipientId,
      metadata.messageType,
      metadata.sequence,
      metadata.issuedAt,
      metadata.expiresAt,
      metadata.revocationEpoch,
      metadata.cipherAlgorithm,
      metadata.encryptionKeyId,
      metadata.signatureAlgorithm,
      metadata.signingKeyId,
    ]),
  );
}

export function connectedAadDigest(aadBytes: Uint8Array): string {
  return bytesToHex(sha256(aadBytes));
}

export function canonicalConnectedEnvelopeBytes(
  envelope: Omit<ConnectedEnvelope, "signature"> | ConnectedEnvelope,
): Uint8Array {
  return utf8Encode(
    JSON.stringify([
      envelope.protocolVersion,
      envelope.envelopeId,
      envelope.idempotencyKey,
      envelope.workspaceId,
      envelope.shopId,
      envelope.memberId,
      envelope.deviceId,
      envelope.installationId,
      envelope.senderKind,
      envelope.senderId,
      envelope.recipientKind,
      envelope.recipientId,
      envelope.messageType,
      envelope.sequence,
      envelope.issuedAt,
      envelope.expiresAt,
      envelope.revocationEpoch,
      envelope.cipherAlgorithm,
      envelope.encryptionKeyId,
      envelope.aadDigest,
      envelope.ciphertext,
      envelope.signatureAlgorithm,
      envelope.signingKeyId,
    ]),
  );
}

const V2_HKDF_INFO_BYTES = utf8Encode(CONNECTED_X25519_HKDF_INFO);

function deriveV2AesKey(sharedSecret: Uint8Array, aadDigestHex: string): Uint8Array {
  const salt = hexToBytes(aadDigestHex);
  return hkdf(sha256, sharedSecret, salt, V2_HKDF_INFO_BYTES, AES_KEY_BYTES);
}

export interface DeterministicV2Options {
  ephemeralPrivateKeyRaw: Uint8Array;
  iv: Uint8Array;
}

/**
 * Creates a canonical signed & encrypted ConnectedEnvelope using `x25519+aes-256-gcm-v2`.
 */
export function createConnectedEnvelopeV2(
  metadata: ConnectedEnvelopeMetadata,
  payload: unknown,
  recipientEncryptionPublicKeyJwk: string,
  senderSigningPrivateKeyRawOrB64: string | Uint8Array,
  deterministic?: DeterministicV2Options,
): ConnectedEnvelope {
  if (metadata.cipherAlgorithm !== CONNECTED_CIPHER_ALGORITHM_V2) {
    throw new Error(`Expected cipherAlgorithm ${CONNECTED_CIPHER_ALGORITHM_V2}`);
  }
  const aadBytes = canonicalConnectedAadBytes(metadata);
  const aadDigest = connectedAadDigest(aadBytes);
  const recipientPub = jwkToX25519PublicKey(recipientEncryptionPublicKeyJwk);

  const ephPriv = deterministic?.ephemeralPrivateKeyRaw ?? randomBytes(X25519_KEY_BYTES);
  const iv = deterministic?.iv ?? randomBytes(GCM_IV_BYTES);
  if (ephPriv.byteLength !== X25519_KEY_BYTES || iv.byteLength !== GCM_IV_BYTES) {
    throw new Error("Invalid ephemeral key or IV size");
  }
  const ephPub = x25519.getPublicKey(ephPriv);
  const sharedSecret = x25519.getSharedSecret(ephPriv, recipientPub);
  const aesKey = deriveV2AesKey(sharedSecret, aadDigest);

  const plaintext = utf8Encode(JSON.stringify(payload));
  const combined = gcm(aesKey, iv, aadBytes).encrypt(plaintext);
  const ct = combined.subarray(0, combined.byteLength - GCM_TAG_BYTES);
  const tag = combined.subarray(combined.byteLength - GCM_TAG_BYTES);

  const sealedInner = JSON.stringify({
    v: 2,
    ephemeralPublicKey: toBase64(ephPub),
    iv: toBase64(iv),
    ciphertext: toBase64(ct),
    tag: toBase64(tag),
  });
  const ciphertext = toBase64(utf8Encode(sealedInner));

  const unsigned: Omit<ConnectedEnvelope, "signature"> = {
    ...metadata,
    aadDigest,
    ciphertext,
  };
  const signingPriv =
    typeof senderSigningPrivateKeyRawOrB64 === "string"
      ? fromBase64(senderSigningPrivateKeyRawOrB64)
      : senderSigningPrivateKeyRawOrB64;
  const sig = ed25519.sign(canonicalConnectedEnvelopeBytes(unsigned), signingPriv);

  return {
    ...unsigned,
    signature: toBase64(sig),
  };
}

/**
 * Verifies Ed25519 signature, expiry, AAD digest, and decrypts a canonical v2 ConnectedEnvelope.
 */
export function openConnectedEnvelopeV2<T>(
  value: unknown,
  senderSigningPublicKeyB64: string,
  recipientEncryptionPrivateKeyRawOrB64: string | Uint8Array,
  now: Date = new Date(),
): Readonly<{ envelope: ConnectedEnvelope; payload: T }> {
  if (!isConnectedEnvelope(value)) {
    throw new Error("CONNECTED_ENVELOPE_INVALID");
  }
  const envelope = value;
  if (envelope.cipherAlgorithm !== CONNECTED_CIPHER_ALGORITHM_V2) {
    throw new Error("CONNECTED_CIPHER_UNSUPPORTED");
  }
  if (Date.parse(envelope.expiresAt) <= now.getTime()) {
    throw new Error("CONNECTED_ENVELOPE_EXPIRED");
  }
  const sigOk = verifySignature(
    canonicalConnectedEnvelopeBytes(envelope),
    envelope.signature,
    senderSigningPublicKeyB64,
  );
  if (!sigOk) {
    throw new Error("CONNECTED_ENVELOPE_SIGNATURE_INVALID");
  }

  const metadata: ConnectedEnvelopeMetadata = {
    protocolVersion: envelope.protocolVersion,
    envelopeId: envelope.envelopeId,
    idempotencyKey: envelope.idempotencyKey,
    workspaceId: envelope.workspaceId,
    shopId: envelope.shopId,
    memberId: envelope.memberId,
    deviceId: envelope.deviceId,
    installationId: envelope.installationId,
    senderKind: envelope.senderKind,
    senderId: envelope.senderId,
    recipientKind: envelope.recipientKind,
    recipientId: envelope.recipientId,
    messageType: envelope.messageType,
    sequence: envelope.sequence,
    issuedAt: envelope.issuedAt,
    expiresAt: envelope.expiresAt,
    revocationEpoch: envelope.revocationEpoch,
    cipherAlgorithm: envelope.cipherAlgorithm,
    encryptionKeyId: envelope.encryptionKeyId,
    signatureAlgorithm: envelope.signatureAlgorithm,
    signingKeyId: envelope.signingKeyId,
  };
  const aadBytes = canonicalConnectedAadBytes(metadata);
  const expectedDigest = connectedAadDigest(aadBytes);
  if (expectedDigest !== envelope.aadDigest) {
    throw new Error("CONNECTED_ENVELOPE_AAD_MISMATCH");
  }

  const inner = JSON.parse(utf8Decode(fromBase64(envelope.ciphertext))) as {
    v?: unknown;
    ephemeralPublicKey?: unknown;
    iv?: unknown;
    ciphertext?: unknown;
    tag?: unknown;
  };
  if (
    inner.v !== 2 ||
    typeof inner.ephemeralPublicKey !== "string" ||
    typeof inner.iv !== "string" ||
    typeof inner.ciphertext !== "string" ||
    typeof inner.tag !== "string"
  ) {
    throw new Error("CONNECTED_ENVELOPE_CIPHERTEXT_MALFORMED");
  }

  const ephPub = fromBase64(inner.ephemeralPublicKey);
  const iv = fromBase64(inner.iv);
  const ct = fromBase64(inner.ciphertext);
  const tag = fromBase64(inner.tag);
  if (
    ephPub.byteLength !== X25519_KEY_BYTES ||
    iv.byteLength !== GCM_IV_BYTES ||
    tag.byteLength !== GCM_TAG_BYTES
  ) {
    throw new Error("CONNECTED_ENVELOPE_KEY_MATERIAL_INVALID");
  }

  const privKey =
    typeof recipientEncryptionPrivateKeyRawOrB64 === "string"
      ? fromBase64(recipientEncryptionPrivateKeyRawOrB64)
      : recipientEncryptionPrivateKeyRawOrB64;
  const sharedSecret = x25519.getSharedSecret(privKey, ephPub);
  const aesKey = deriveV2AesKey(sharedSecret, envelope.aadDigest);
  const combined = concatBytes(ct, tag);
  const plaintext = gcm(aesKey, iv, aadBytes).decrypt(combined);
  return Object.freeze({
    envelope,
    payload: JSON.parse(utf8Decode(plaintext)) as T,
  });
}

// ---------------------------------------------------------------------------
// Desktop Key Proof Verification (Pairing Trust — mirrors desktop pairing-trust.ts)
// ---------------------------------------------------------------------------

function canonicalEncryptionJwkBytes(jwkString: string): Uint8Array | null {
  if (typeof jwkString !== "string" || jwkString.length < 32 || jwkString.length > MAX_JWK_CHARS) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jwkString);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  if (
    obj.kty === "RSA" &&
    typeof obj.n === "string" &&
    typeof obj.e === "string" &&
    BASE64URL.test(obj.n) &&
    BASE64URL.test(obj.e)
  ) {
    return utf8Encode(JSON.stringify({ e: obj.e, kty: obj.kty, n: obj.n }));
  }
  if (
    obj.kty === "OKP" &&
    obj.crv === "X25519" &&
    typeof obj.x === "string" &&
    BASE64URL.test(obj.x)
  ) {
    return utf8Encode(JSON.stringify({ crv: obj.crv, kty: obj.kty, x: obj.x }));
  }
  return null;
}

export type VerifyDesktopKeyProofResult =
  | Readonly<{ ok: true; signingFingerprint: string; context: string }>
  | Readonly<{
      ok: false;
      reason:
        | "proof_missing"
        | "malformed"
        | "wrong_context"
        | "key_mismatch_with_pin"
        | "bad_signature";
    }>;

export function verifyDesktopKeyProof(input: {
  desktopEncryptionPublicKey: string;
  desktopKeyProof: string | null | undefined;
  desktopSigningPublicKey: string;
  pinnedFingerprint: string;
}): VerifyDesktopKeyProofResult {
  const proof = input.desktopKeyProof;
  if (proof === null || proof === undefined || proof === "") {
    return { ok: false, reason: "proof_missing" };
  }
  if (typeof proof !== "string" || proof.length > 512 || !DESKTOP_KEY_PROOF.test(proof)) {
    return { ok: false, reason: "malformed" };
  }
  const dot = proof.indexOf(".");
  const signature = proof.slice(0, dot);
  const context = proof.slice(dot + 1);
  if (context !== DESKTOP_KEY_CONTEXT_RSA && context !== DESKTOP_KEY_CONTEXT_X25519) {
    return { ok: false, reason: "wrong_context" };
  }

  const canonical = canonicalEncryptionJwkBytes(input.desktopEncryptionPublicKey);
  const pin = input.pinnedFingerprint.toUpperCase();
  if (!canonical || !PIN_PATTERN.test(pin)) {
    return { ok: false, reason: "malformed" };
  }

  let actualFingerprint: string;
  try {
    const rawSignPub = fromBase64(input.desktopSigningPublicKey);
    if (rawSignPub.byteLength !== 32) return { ok: false, reason: "malformed" };
    actualFingerprint = computeKeyFingerprint(input.desktopSigningPublicKey);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (!timingSafeEqualBytes(utf8Encode(actualFingerprint), utf8Encode(pin))) {
    return { ok: false, reason: "key_mismatch_with_pin" };
  }

  const signedBytes = concatBytes(utf8Encode(context), new Uint8Array([0]), canonical);
  const sigOk = verifySignature(signedBytes, signature, input.desktopSigningPublicKey);
  if (!sigOk) {
    return { ok: false, reason: "bad_signature" };
  }
  return { ok: true, signingFingerprint: actualFingerprint, context };
}

/**
 * Builds the exact Ed25519 signature bytes expected by `POST /v1/devices/rotate-token`
 * (mirrors `src/lib/connected-platform/token-rotation-proof.ts`).
 */
export function buildTokenRotationProof(input: {
  workspaceId: string;
  deviceId: string;
  deviceToken: string;
  issuedAt: number;
  signingPrivateKeyB64: string;
}): string {
  const tokenSha256Hex = sha256Hex(input.deviceToken);
  const parts = [
    TOKEN_ROTATION_PROOF_DOMAIN,
    input.workspaceId,
    input.deviceId,
    tokenSha256Hex,
    String(input.issuedAt),
  ];
  if (parts.some((p) => p.includes("\n")) || !Number.isSafeInteger(input.issuedAt)) {
    throw new Error("Invalid token rotation proof input");
  }
  return signPayload(utf8Encode(parts.join("\n")), input.signingPrivateKeyB64);
}

// ---------------------------------------------------------------------------
// Local Device-At-Rest AES-256-GCM Encryption (Keystore 32-byte DEK -> SQLite)
// ---------------------------------------------------------------------------

export function sealLocalRecord(plaintextJson: string, dek: Uint8Array, aad: string): string {
  if (dek.byteLength !== AES_KEY_BYTES) {
    throw new Error("Local DEK must be 32 bytes");
  }
  const iv = randomBytes(GCM_IV_BYTES);
  const aadBytes = utf8Encode(aad);
  const sealed = gcm(dek, iv, aadBytes).encrypt(utf8Encode(plaintextJson));
  return JSON.stringify({
    v: 1,
    iv: toBase64(iv),
    ct: toBase64(sealed),
  });
}

export function openLocalRecord(envelopeJson: string, dek: Uint8Array, aad: string): string {
  if (dek.byteLength !== AES_KEY_BYTES) {
    throw new Error("Local DEK must be 32 bytes");
  }
  const parsed = JSON.parse(envelopeJson) as { v?: unknown; iv?: unknown; ct?: unknown };
  if (parsed.v !== 1 || typeof parsed.iv !== "string" || typeof parsed.ct !== "string") {
    throw new Error("Malformed local encrypted record");
  }
  const iv = fromBase64(parsed.iv);
  const ct = fromBase64(parsed.ct);
  const plain = gcm(dek, iv, utf8Encode(aad)).decrypt(ct);
  return utf8Decode(plain);
}

// ---------------------------------------------------------------------------
// Legacy / Direct SealedBox helpers (kept for direct storefront receipt decryption)
// ---------------------------------------------------------------------------

export interface SealedBox {
  v: 1;
  ephemeralPublicKey: string;
  nonce: string;
  ciphertext: string;
}

const BOX_INFO = utf8Encode("sahelflow-e2ee-box-v1");

export function sealJsonForPeer(data: unknown, recipientPublicKeyB64: string): SealedBox {
  const ephPriv = randomBytes(32);
  const ephPub = x25519.getPublicKey(ephPriv);
  const shared = x25519.getSharedSecret(ephPriv, fromBase64(recipientPublicKeyB64));
  const aesKey = hkdf(sha256, shared, ephPub, BOX_INFO, 32);
  const nonce = randomBytes(12);
  const plaintext = utf8Encode(JSON.stringify(data));
  const ciphertext = gcm(aesKey, nonce).encrypt(plaintext);
  return {
    v: 1,
    ephemeralPublicKey: toBase64(ephPub),
    nonce: toBase64(nonce),
    ciphertext: toBase64(ciphertext),
  };
}

export function openSealedJson<T>(box: SealedBox, recipientPrivateKeyB64: string): T {
  const ephPub = fromBase64(box.ephemeralPublicKey);
  const shared = x25519.getSharedSecret(fromBase64(recipientPrivateKeyB64), ephPub);
  const aesKey = hkdf(sha256, shared, ephPub, BOX_INFO, 32);
  const plaintext = gcm(aesKey, fromBase64(box.nonce)).decrypt(fromBase64(box.ciphertext));
  return JSON.parse(utf8Decode(plaintext)) as T;
}

// ---------------------------------------------------------------------------
// Pairing Input Parser & Hardened PIN PBKDF2-SHA256
// ---------------------------------------------------------------------------

export interface ParsedPairingCode {
  pairingId: string;
  pairingToken: string;
  desktopPin: string;
}

/**
 * Parses either a full QR URL ("https://app.sahelflow.com/#p=<id>.<token>.<16hex>" or
 * "sahelflow://pair#p=...") or a typed code ("xxxx xxxx / xxxx ... / xxxx xxxx").
 */
export function parsePairingInput(raw: string): ParsedPairingCode | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 600) return null;

  let body = "";
  const hashIdx = trimmed.indexOf("#p=");
  if (hashIdx >= 0) {
    body = trimmed.slice(hashIdx + 3).trim();
  } else if (trimmed.includes("/")) {
    body = trimmed
      .split("/")
      .map((part) => part.replace(/\s+/g, ""))
      .join(".");
  } else {
    body = trimmed;
  }

  const parts = body.split(".");
  if (parts.length !== 3) return null;
  const [pairingId, pairingToken, hexPin] = parts;
  if (!pairingId || !pairingToken || !hexPin || !/^[0-9A-Fa-f]{16}$/.test(hexPin)) {
    return null;
  }
  const upper = hexPin.toUpperCase();
  return {
    pairingId,
    pairingToken,
    desktopPin: `${upper.slice(0, 4)}-${upper.slice(4, 8)}-${upper.slice(8, 12)}-${upper.slice(12, 16)}`,
  };
}

export const PIN_PBKDF2_ITERATIONS = 100_000;

/**
 * Hardened PBKDF2-HMAC-SHA256 PIN derivation (Audit P0-9: >= 100,000 iterations).
 */
export function hashPinPbkdf2(
  pin: string,
  saltB64: string,
  iterations: number = PIN_PBKDF2_ITERATIONS,
): string {
  const derived = pbkdf2(
    sha256,
    utf8Encode(`sahelflow-mobile-pin-v2:${pin}`),
    fromBase64(saltB64),
    { c: Math.max(PIN_PBKDF2_ITERATIONS, iterations), dkLen: 32 },
  );
  return toBase64(derived);
}
