import "server-only";

import {
  constants,
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
  sign,
  verify,
  type JsonWebKey as NodeJsonWebKey,
  type KeyObject,
} from "node:crypto";
import {
  CONNECTED_CIPHER_ALGORITHM,
  CONNECTED_CIPHER_ALGORITHM_V2,
  type ConnectedCipherAlgorithm,
} from "./protocol";

const PAYLOAD_FORMAT_V1 = 1 as const;
const PAYLOAD_FORMAT_V2 = 2 as const;
const AES_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;
const X25519_KEY_BYTES = 32;
const MAX_PLAINTEXT_BYTES = 256 * 1024;
const X25519_SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");
const X25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");

export const CONNECTED_X25519_HKDF_INFO = "sahelflow-connected-x25519-aes256gcm-v2" as const;
const DESKTOP_X25519_SUBKEY_SALT = Buffer.from("sahelflow-desktop-x25519-subkey-salt-v2", "utf8");
const DESKTOP_X25519_SUBKEY_INFO = "sahelflow-desktop-x25519-subkey-v2" as const;

export type ConnectedKeyPair = Readonly<{
  signingPublicKey: string;
  signingPrivateKeyPkcs8: string;
  encryptionPublicKeyJwk: string;
  encryptionPrivateKeyPkcs8: string;
}>;

export type ConnectedX25519SubKeyPair = Readonly<{
  publicKeyJwk: string;
  privateKeyPkcs8: string;
}>;

export type EncryptConnectedPayloadOptions = Readonly<{
  expectedCipherAlgorithm?: ConnectedCipherAlgorithm;
  /** Deterministic ephemeral key + IV for cross-plane golden vector verification only. */
  deterministicV2?: Readonly<{
    ephemeralPrivateKeyPkcs8: string;
    iv: Uint8Array;
  }>;
}>;

type SealedPayloadV1 = Readonly<{
  v: typeof PAYLOAD_FORMAT_V1;
  wrappedKey: string;
  iv: string;
  ciphertext: string;
  tag: string;
}>;

type SealedPayloadV2 = Readonly<{
  v: typeof PAYLOAD_FORMAT_V2;
  ephemeralPublicKey: string;
  iv: string;
  ciphertext: string;
  tag: string;
}>;

type SealedPayload = SealedPayloadV1 | SealedPayloadV2;

function base64UrlToBase64(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
}

function base64UrlToBuffer(value: string): Buffer {
  return Buffer.from(base64UrlToBase64(value), "base64");
}

function exactJson(value: unknown): string {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new TypeError("Connected payload is not JSON serializable");
  return serialized;
}

function parseRecipientJwk(recipientPublicKeyJwk: string): NodeJsonWebKey {
  let parsedJwk: NodeJsonWebKey;
  try {
    parsedJwk = JSON.parse(recipientPublicKeyJwk) as NodeJsonWebKey;
  } catch {
    throw new TypeError("Recipient encryption key is not valid JSON");
  }
  if (!parsedJwk || typeof parsedJwk !== "object" || Array.isArray(parsedJwk)) {
    throw new TypeError("Recipient encryption key is not valid JSON");
  }
  return parsedJwk;
}

export function detectConnectedCipherAlgorithm(
  recipientPublicKeyJwk: string,
): ConnectedCipherAlgorithm {
  const parsedJwk = parseRecipientJwk(recipientPublicKeyJwk);
  if (parsedJwk.kty === "RSA" && typeof parsedJwk.n === "string" && typeof parsedJwk.e === "string") {
    return CONNECTED_CIPHER_ALGORITHM;
  }
  if (
    parsedJwk.kty === "OKP" &&
    parsedJwk.crv === "X25519" &&
    typeof parsedJwk.x === "string" &&
    /^[A-Za-z0-9_-]{42,44}$/.test(parsedJwk.x) &&
    base64UrlToBuffer(parsedJwk.x).byteLength === X25519_KEY_BYTES
  ) {
    return CONNECTED_CIPHER_ALGORITHM_V2;
  }
  throw new TypeError("Recipient encryption key is neither RSA nor X25519");
}

function deriveX25519ContentKey(sharedSecret: Buffer, aadDigestHex: string): Buffer {
  const salt = Buffer.from(aadDigestHex, "hex");
  const derived = hkdfSync(
    "sha256",
    sharedSecret,
    salt,
    Buffer.from(CONNECTED_X25519_HKDF_INFO, "utf8"),
    AES_KEY_BYTES,
  );
  return Buffer.from(derived);
}

function rawX25519PublicKeyBase64(publicKey: KeyObject): string {
  const jwk = publicKey.export({ format: "jwk" });
  if (jwk.kty !== "OKP" || jwk.crv !== "X25519" || typeof jwk.x !== "string") {
    throw new Error("X25519 public key export is invalid");
  }
  const raw = base64UrlToBuffer(jwk.x);
  if (raw.byteLength !== X25519_KEY_BYTES) {
    throw new Error("X25519 public key length is invalid");
  }
  return raw.toString("base64");
}

export function generateConnectedKeyPair(): ConnectedKeyPair {
  const signing = generateKeyPairSync("ed25519");
  const signingJwk = signing.publicKey.export({ format: "jwk" });
  if (signingJwk.kty !== "OKP" || signingJwk.crv !== "Ed25519" || !signingJwk.x) {
    throw new Error("Generated Ed25519 public key is invalid");
  }
  const encryption = generateKeyPairSync("rsa", {
    modulusLength: 3072,
    publicExponent: 0x10001,
  });
  return Object.freeze({
    signingPublicKey: base64UrlToBase64(signingJwk.x),
    signingPrivateKeyPkcs8: signing.privateKey
      .export({ format: "der", type: "pkcs8" })
      .toString("base64"),
    encryptionPublicKeyJwk: JSON.stringify(
      encryption.publicKey.export({ format: "jwk" }),
    ),
    encryptionPrivateKeyPkcs8: encryption.privateKey
      .export({ format: "der", type: "pkcs8" })
      .toString("base64"),
  });
}

export function generateConnectedX25519KeyPair(): ConnectedKeyPair {
  const signing = generateKeyPairSync("ed25519");
  const signingJwk = signing.publicKey.export({ format: "jwk" });
  if (signingJwk.kty !== "OKP" || signingJwk.crv !== "Ed25519" || !signingJwk.x) {
    throw new Error("Generated Ed25519 public key is invalid");
  }
  const encryption = generateKeyPairSync("x25519");
  const encJwk = encryption.publicKey.export({ format: "jwk" });
  if (encJwk.kty !== "OKP" || encJwk.crv !== "X25519" || !encJwk.x) {
    throw new Error("Generated X25519 public key is invalid");
  }
  return Object.freeze({
    signingPublicKey: base64UrlToBase64(signingJwk.x),
    signingPrivateKeyPkcs8: signing.privateKey
      .export({ format: "der", type: "pkcs8" })
      .toString("base64"),
    encryptionPublicKeyJwk: JSON.stringify({
      kty: "OKP",
      crv: "X25519",
      x: encJwk.x,
    }),
    encryptionPrivateKeyPkcs8: encryption.privateKey
      .export({ format: "der", type: "pkcs8" })
      .toString("base64"),
  });
}

/**
 * Deterministically derives a domain-separated X25519 encryption keypair from
 * the desktop's Ed25519 signing private key via HKDF-SHA256. Allows an existing
 * RSA-bootstrapped desktop to also accept v2 X25519 commands from native mobile
 * devices without breaking existing installation authority storage or v1 RSA
 * clients. Never reuses the Ed25519 scalar directly.
 */
export function deriveDesktopX25519KeyPair(
  signingPrivateKeyPkcs8: string,
): ConnectedX25519SubKeyPair {
  const signingKey = createPrivateKey({
    key: Buffer.from(signingPrivateKeyPkcs8, "base64"),
    format: "der",
    type: "pkcs8",
  });
  const jwk = signingKey.export({ format: "jwk" });
  if (jwk.kty !== "OKP" || jwk.crv !== "Ed25519" || typeof jwk.d !== "string") {
    throw new TypeError("Desktop signing key is not Ed25519");
  }
  const seed = base64UrlToBuffer(jwk.d);
  const derivedScalar = Buffer.from(
    hkdfSync(
      "sha256",
      seed,
      DESKTOP_X25519_SUBKEY_SALT,
      Buffer.from(DESKTOP_X25519_SUBKEY_INFO, "utf8"),
      X25519_KEY_BYTES,
    ),
  );
  try {
    const pkcs8Der = Buffer.concat([X25519_PKCS8_PREFIX, derivedScalar]);
    const x25519Private = createPrivateKey({
      key: pkcs8Der,
      format: "der",
      type: "pkcs8",
    });
    const x25519Public = createPublicKey(x25519Private);
    const pubJwk = x25519Public.export({ format: "jwk" });
    if (pubJwk.kty !== "OKP" || pubJwk.crv !== "X25519" || typeof pubJwk.x !== "string") {
      throw new Error("Derived X25519 public key is invalid");
    }
    const result = Object.freeze({
      publicKeyJwk: JSON.stringify({ kty: "OKP", crv: "X25519", x: pubJwk.x }),
      privateKeyPkcs8: pkcs8Der.toString("base64"),
    });
    pkcs8Der.fill(0);
    return result;
  } finally {
    seed.fill(0);
    derivedScalar.fill(0);
  }
}

export function connectedAadDigest(aad: Uint8Array): string {
  return createHash("sha256").update(aad).digest("hex");
}

export function encryptConnectedPayload(
  payload: unknown,
  recipientPublicKeyJwk: string,
  aad: Uint8Array,
  options?: EncryptConnectedPayloadOptions,
): Readonly<{ ciphertext: string; aadDigest: string }> {
  const plaintext = Buffer.from(exactJson(payload), "utf8");
  if (plaintext.byteLength > MAX_PLAINTEXT_BYTES) {
    plaintext.fill(0);
    throw new RangeError("Connected payload exceeds the encrypted payload limit");
  }
  const algorithm = detectConnectedCipherAlgorithm(recipientPublicKeyJwk);
  if (options?.expectedCipherAlgorithm && options.expectedCipherAlgorithm !== algorithm) {
    plaintext.fill(0);
    throw new TypeError(
      `Recipient encryption key algorithm (${algorithm}) does not match envelope cipherAlgorithm (${options.expectedCipherAlgorithm})`,
    );
  }
  const parsedJwk = parseRecipientJwk(recipientPublicKeyJwk);
  const recipient = createPublicKey({ key: parsedJwk, format: "jwk" });
  const aadDigest = connectedAadDigest(aad);

  if (algorithm === CONNECTED_CIPHER_ALGORITHM_V2) {
    const iv = options?.deterministicV2
      ? Buffer.from(options.deterministicV2.iv)
      : randomBytes(GCM_IV_BYTES);
    if (iv.byteLength !== GCM_IV_BYTES) {
      plaintext.fill(0);
      throw new RangeError("Connected v2 IV must be 12 bytes");
    }
    const ephemeralPrivate = options?.deterministicV2
      ? createPrivateKey({
          key: Buffer.from(options.deterministicV2.ephemeralPrivateKeyPkcs8, "base64"),
          format: "der",
          type: "pkcs8",
        })
      : generateKeyPairSync("x25519").privateKey;
    const ephemeralPublic = createPublicKey(ephemeralPrivate);
    const sharedSecret = diffieHellman({
      privateKey: ephemeralPrivate,
      publicKey: recipient,
    });
    const contentKey = deriveX25519ContentKey(sharedSecret, aadDigest);
    try {
      const cipher = createCipheriv("aes-256-gcm", contentKey, iv, {
        authTagLength: GCM_TAG_BYTES,
      });
      cipher.setAAD(Buffer.from(aad));
      const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      const tag = cipher.getAuthTag();
      const sealed: SealedPayloadV2 = {
        v: PAYLOAD_FORMAT_V2,
        ephemeralPublicKey: rawX25519PublicKeyBase64(ephemeralPublic),
        iv: iv.toString("base64"),
        ciphertext: encrypted.toString("base64"),
        tag: tag.toString("base64"),
      };
      return Object.freeze({
        ciphertext: Buffer.from(JSON.stringify(sealed), "utf8").toString("base64"),
        aadDigest,
      });
    } finally {
      sharedSecret.fill(0);
      contentKey.fill(0);
      plaintext.fill(0);
    }
  }

  const contentKey = randomBytes(AES_KEY_BYTES);
  const iv = randomBytes(GCM_IV_BYTES);
  try {
    const cipher = createCipheriv("aes-256-gcm", contentKey, iv, {
      authTagLength: GCM_TAG_BYTES,
    });
    cipher.setAAD(Buffer.from(aad));
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    const wrappedKey = publicEncrypt(
      {
        key: recipient,
        padding: constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: "sha256",
      },
      contentKey,
    );
    const sealed: SealedPayloadV1 = {
      v: PAYLOAD_FORMAT_V1,
      wrappedKey: wrappedKey.toString("base64"),
      iv: iv.toString("base64"),
      ciphertext: encrypted.toString("base64"),
      tag: tag.toString("base64"),
    };
    return Object.freeze({
      ciphertext: Buffer.from(JSON.stringify(sealed), "utf8").toString("base64"),
      aadDigest,
    });
  } finally {
    contentKey.fill(0);
    plaintext.fill(0);
  }
}

export function decryptConnectedPayload<T>(
  ciphertext: string,
  recipientPrivateKeyPkcs8: string,
  aad: Uint8Array,
  expectedAadDigest: string,
  expectedCipherAlgorithm?: ConnectedCipherAlgorithm,
): T {
  if (connectedAadDigest(aad) !== expectedAadDigest) {
    throw new Error("Connected payload associated-data digest does not match");
  }
  let sealed: SealedPayload;
  try {
    sealed = JSON.parse(Buffer.from(ciphertext, "base64").toString("utf8")) as SealedPayload;
  } catch {
    throw new Error("Connected ciphertext envelope is invalid");
  }
  if (
    !sealed ||
    typeof sealed !== "object" ||
    typeof sealed.iv !== "string" ||
    typeof sealed.ciphertext !== "string" ||
    typeof sealed.tag !== "string"
  ) {
    throw new Error("Connected ciphertext envelope is invalid");
  }

  const privateKey = createPrivateKey({
    key: Buffer.from(recipientPrivateKeyPkcs8, "base64"),
    format: "der",
    type: "pkcs8",
  });

  if (sealed.v === PAYLOAD_FORMAT_V2) {
    if (
      expectedCipherAlgorithm &&
      expectedCipherAlgorithm !== CONNECTED_CIPHER_ALGORITHM_V2
    ) {
      throw new Error("Connected ciphertext version does not match cipherAlgorithm");
    }
    if (typeof sealed.ephemeralPublicKey !== "string") {
      throw new Error("Connected ciphertext envelope is invalid");
    }
    if (privateKey.asymmetricKeyType !== "x25519") {
      throw new Error("Connected v2 payload requires an X25519 recipient private key");
    }
    const rawEphemeral = Buffer.from(sealed.ephemeralPublicKey, "base64");
    if (rawEphemeral.byteLength !== X25519_KEY_BYTES) {
      throw new Error("Connected v2 ephemeral public key is invalid");
    }
    const ephemeralPublicKey = createPublicKey({
      key: Buffer.concat([X25519_SPKI_PREFIX, rawEphemeral]),
      format: "der",
      type: "spki",
    });
    const sharedSecret = diffieHellman({
      privateKey,
      publicKey: ephemeralPublicKey,
    });
    const contentKey = deriveX25519ContentKey(sharedSecret, expectedAadDigest);
    try {
      const iv = Buffer.from(sealed.iv, "base64");
      const tag = Buffer.from(sealed.tag, "base64");
      if (iv.byteLength !== GCM_IV_BYTES || tag.byteLength !== GCM_TAG_BYTES) {
        throw new Error("Connected ciphertext parameters are invalid");
      }
      const decipher = createDecipheriv("aes-256-gcm", contentKey, iv, {
        authTagLength: GCM_TAG_BYTES,
      });
      decipher.setAAD(Buffer.from(aad));
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([
        decipher.update(Buffer.from(sealed.ciphertext, "base64")),
        decipher.final(),
      ]);
      try {
        return JSON.parse(plaintext.toString("utf8")) as T;
      } finally {
        plaintext.fill(0);
      }
    } finally {
      sharedSecret.fill(0);
      contentKey.fill(0);
    }
  }

  if (sealed.v !== PAYLOAD_FORMAT_V1 || typeof sealed.wrappedKey !== "string") {
    throw new Error("Connected ciphertext envelope is invalid");
  }
  if (
    expectedCipherAlgorithm &&
    expectedCipherAlgorithm !== CONNECTED_CIPHER_ALGORITHM
  ) {
    throw new Error("Connected ciphertext version does not match cipherAlgorithm");
  }
  const contentKey = privateDecrypt(
    {
      key: privateKey,
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    Buffer.from(sealed.wrappedKey, "base64"),
  );
  try {
    if (contentKey.byteLength !== AES_KEY_BYTES) {
      throw new Error("Connected content key is invalid");
    }
    const iv = Buffer.from(sealed.iv, "base64");
    const tag = Buffer.from(sealed.tag, "base64");
    if (iv.byteLength !== GCM_IV_BYTES || tag.byteLength !== GCM_TAG_BYTES) {
      throw new Error("Connected ciphertext parameters are invalid");
    }
    const decipher = createDecipheriv("aes-256-gcm", contentKey, iv, {
      authTagLength: GCM_TAG_BYTES,
    });
    decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(sealed.ciphertext, "base64")),
      decipher.final(),
    ]);
    try {
      return JSON.parse(plaintext.toString("utf8")) as T;
    } finally {
      plaintext.fill(0);
    }
  } finally {
    contentKey.fill(0);
  }
}

export function isX25519PrivateKeyPkcs8(privateKeyPkcs8: string): boolean {
  try {
    const key = createPrivateKey({
      key: Buffer.from(privateKeyPkcs8, "base64"),
      format: "der",
      type: "pkcs8",
    });
    return key.asymmetricKeyType === "x25519";
  } catch {
    return false;
  }
}

export function signConnectedBytes(
  privateKeyPkcs8: string,
  message: Uint8Array,
): string {
  const privateKey = createPrivateKey({
    key: Buffer.from(privateKeyPkcs8, "base64"),
    format: "der",
    type: "pkcs8",
  });
  return sign(null, Buffer.from(message), privateKey).toString("base64");
}

export function verifyConnectedBytes(
  publicKeyRawBase64: string,
  signature: string,
  message: Uint8Array,
): boolean {
  const raw = Buffer.from(publicKeyRawBase64, "base64");
  if (raw.byteLength !== 32) return false;
  const spkiPrefix = Buffer.from("302a300506032b6570032100", "hex");
  const publicKey = createPublicKey({
    key: Buffer.concat([spkiPrefix, raw]),
    format: "der",
    type: "spki",
  });
  return verify(null, Buffer.from(message), publicKey, Buffer.from(signature, "base64"));
}
