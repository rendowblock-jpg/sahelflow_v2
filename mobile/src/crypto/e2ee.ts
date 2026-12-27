import { gcm } from "@noble/ciphers/aes";
import { ed25519, x25519 } from "@noble/curves/ed25519";
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha256";

const UTF8_ENC = new TextEncoder();
const UTF8_DEC = new TextDecoder();

export function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

export function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  // Fallback deterministic-free PRNG only if native crypto unavailable
  for (let i = 0; i < length; i += 1) {
    out[i] = Math.floor(Math.random() * 256);
  }
  return out;
}

export interface DeviceKeyBundle {
  signingPrivateKey: string;
  signingPublicKey: string;
  encryptionPrivateKey: string;
  encryptionPublicKey: string;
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
  return {
    signingPrivateKey: toBase64(signPriv),
    signingPublicKey: toBase64(signPub),
    encryptionPrivateKey: toBase64(encPriv),
    encryptionPublicKey: toBase64(encPub),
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
  const msg = typeof payload === "string" ? UTF8_ENC.encode(payload) : payload;
  const sig = ed25519.sign(msg, fromBase64(signingPrivateKeyB64));
  return toBase64(sig);
}

export function verifySignature(
  payload: Uint8Array | string,
  signatureB64: string,
  signingPublicKeyB64: string,
): boolean {
  try {
    const msg = typeof payload === "string" ? UTF8_ENC.encode(payload) : payload;
    return ed25519.verify(fromBase64(signatureB64), msg, fromBase64(signingPublicKeyB64));
  } catch {
    return false;
  }
}

export interface SealedBox {
  v: 1;
  ephemeralPublicKey: string;
  nonce: string;
  ciphertext: string;
}

const BOX_INFO = UTF8_ENC.encode("sahelflow-e2ee-box-v1");

/**
 * Seals arbitrary JSON to a recipient's X25519 public key using ephemeral ECDH + HKDF-SHA256 + AES-256-GCM.
 */
export function sealJsonForPeer(data: unknown, recipientPublicKeyB64: string): SealedBox {
  const ephPriv = randomBytes(32);
  const ephPub = x25519.getPublicKey(ephPriv);
  const shared = x25519.getSharedSecret(ephPriv, fromBase64(recipientPublicKeyB64));
  const aesKey = hkdf(sha256, shared, ephPub, BOX_INFO, 32);
  const nonce = randomBytes(12);
  const plaintext = UTF8_ENC.encode(JSON.stringify(data));
  const ciphertext = gcm(aesKey, nonce).encrypt(plaintext);
  return {
    v: 1,
    ephemeralPublicKey: toBase64(ephPub),
    nonce: toBase64(nonce),
    ciphertext: toBase64(ciphertext),
  };
}

/**
 * Opens an AES-256-GCM SealedBox using the recipient's X25519 private key.
 */
export function openSealedJson<T>(box: SealedBox, recipientPrivateKeyB64: string): T {
  const ephPub = fromBase64(box.ephemeralPublicKey);
  const shared = x25519.getSharedSecret(fromBase64(recipientPrivateKeyB64), ephPub);
  const aesKey = hkdf(sha256, shared, ephPub, BOX_INFO, 32);
  const plaintext = gcm(aesKey, fromBase64(box.nonce)).decrypt(fromBase64(box.ciphertext));
  return JSON.parse(UTF8_DEC.decode(plaintext)) as T;
}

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

export function hashPinSalted(pin: string, saltB64: string): string {
  const input = UTF8_ENC.encode(`sahelflow-mobile-pin-v1:${saltB64}:${pin}`);
  return toBase64(sha256(input));
}
