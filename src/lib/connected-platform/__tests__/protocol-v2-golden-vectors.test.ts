import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  canonicalConnectedAadBytes,
  createConnectedEnvelope,
  openConnectedEnvelope,
} from "../envelope";
import {
  connectedAadDigest,
  deriveDesktopX25519KeyPair,
  generateConnectedKeyPair,
  generateConnectedX25519KeyPair,
} from "../payload-crypto";
import {
  CONNECTED_CIPHER_ALGORITHM,
  CONNECTED_CIPHER_ALGORITHM_V2,
  CONNECTED_PROTOCOL_VERSION,
  CONNECTED_SIGNATURE_ALGORITHM,
  isConnectedEnvelope,
} from "../protocol";

/**
 * Committed cross-plane golden test vector for `x25519+aes-256-gcm-v2`.
 * Mobile Wave 2 (`@noble/curves` + `@noble/hashes` + `@noble/ciphers`) verifies
 * bit-for-bit parity against these exact inputs and outputs.
 */
export const GOLDEN_V2_VECTOR = Object.freeze({
  senderSigningPublicKey: "0EqyMnQrtKs6E2i9RhXk5tAiSrcaAWuvhSCjMsl3hzc=",
  senderSigningPrivateKeyPkcs8:
    "MC4CAQAwBQYDK2VwBCIEIBERERERERERERERERERERERERERERERERERERERERER",
  recipientEncryptionPublicKeyJwk:
    '{"kty":"OKP","crv":"X25519","x":"D6poTtKIZ7l_Smot7l34zpdOdrcBjj8iocTPJnhXDyA"}',
  recipientEncryptionPrivateKeyPkcs8:
    "MC4CAQAwBQYDK2VuBCIEICIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIi",
  ephemeralPrivateKeyPkcs8:
    "MC4CAQAwBQYDK2VuBCIEIDMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMz",
  ivHex: "00112233445566778899aabb",
  metadata: {
    protocolVersion: CONNECTED_PROTOCOL_VERSION,
    envelopeId: "env_golden_v2_0001",
    idempotencyKey: "idem_golden_v2_0001",
    workspaceId: "0123456789abcdef0123456789abcdef",
    shopId: "shop_golden_01",
    memberId: "abcdef0123456789abcdef0123456789",
    deviceId: "device_android_01",
    installationId: "fedcba9876543210fedcba9876543210",
    senderKind: "desktop" as const,
    senderId: "fedcba9876543210fedcba9876543210",
    recipientKind: "device" as const,
    recipientId: "device_android_01",
    messageType: "projection.dashboard",
    sequence: 42,
    issuedAt: "2026-12-27T12:00:00.000Z",
    expiresAt: "2026-12-27T12:15:00.000Z",
    revocationEpoch: 1,
    cipherAlgorithm: CONNECTED_CIPHER_ALGORITHM_V2,
    encryptionKeyId: "device-x25519-v2",
    signatureAlgorithm: CONNECTED_SIGNATURE_ALGORITHM,
    signingKeyId: "desktop-ed25519-v1",
  },
  payload: {
    ordersWaiting: 7,
    codToCollectDzd: 45000,
    wilaya: "16",
  },
  expectedAadDigest:
    "40522788258ab6ed54fbc00196c0961d8f65617f30e4992522104d467148044d",
  expectedCiphertext:
    "eyJ2IjoyLCJlcGhlbWVyYWxQdWJsaWNLZXkiOiJldzFIMlRRbitERVJZSGdjZkhNLzJKK0lsd3J2U1EyS29PNFpwTXVLR3hRPSIsIml2IjoiQUJFaU0wUlZabmVJbWFxNyIsImNpcGhlcnRleHQiOiI2cHcxNjQxdWUzN2s1dnl2dC9NWG1jai96d2gwUlRDTzBNK0E4TXJuVklvdDhtQW1xVDVsRlUxTXF4bzZKZXlxaklpaUFISU9ZVTQ4IiwidGFnIjoiTjZ5eU45cS9qRTFIN01xb1FNbEQxZz09In0=",
  expectedSignature:
    "JnIk9noN0h7t093kp6XOb444eAmkKXCr4MIMErcQJ7bfqgYeqy3UUDrK9gFmpoyxYcxkLlUBa4+X9uRWS6mUAg==",
});

describe("connected protocol cipher v2 (x25519+aes-256-gcm-v2) golden vectors", () => {
  it("reproduces the exact deterministic golden vector byte-for-byte", () => {
    const aad = canonicalConnectedAadBytes(GOLDEN_V2_VECTOR.metadata);
    expect(connectedAadDigest(aad)).toBe(GOLDEN_V2_VECTOR.expectedAadDigest);

    const envelope = createConnectedEnvelope(
      GOLDEN_V2_VECTOR.metadata,
      GOLDEN_V2_VECTOR.payload,
      GOLDEN_V2_VECTOR.recipientEncryptionPublicKeyJwk,
      GOLDEN_V2_VECTOR.senderSigningPrivateKeyPkcs8,
      {
        deterministicV2: {
          ephemeralPrivateKeyPkcs8: GOLDEN_V2_VECTOR.ephemeralPrivateKeyPkcs8,
          iv: Buffer.from(GOLDEN_V2_VECTOR.ivHex, "hex"),
        },
      },
    );

    expect(isConnectedEnvelope(envelope)).toBe(true);
    expect(envelope.aadDigest).toBe(GOLDEN_V2_VECTOR.expectedAadDigest);
    expect(envelope.ciphertext).toBe(GOLDEN_V2_VECTOR.expectedCiphertext);
    expect(envelope.signature).toBe(GOLDEN_V2_VECTOR.expectedSignature);

    const opened = openConnectedEnvelope<typeof GOLDEN_V2_VECTOR.payload>(
      envelope,
      GOLDEN_V2_VECTOR.senderSigningPublicKey,
      GOLDEN_V2_VECTOR.recipientEncryptionPrivateKeyPkcs8,
      new Date("2026-12-27T12:05:00.000Z"),
    );
    expect(opened.payload).toEqual(GOLDEN_V2_VECTOR.payload);
  });

  it("rejects algorithm downgrade, wrong recipient key, and AAD tampering", () => {
    const sender = generateConnectedX25519KeyPair();
    const recipient = generateConnectedX25519KeyPair();
    const wrongRecipient = generateConnectedX25519KeyPair();

    // Refuse sealing a v2 key with a v1 header.
    expect(() =>
      createConnectedEnvelope(
        { ...GOLDEN_V2_VECTOR.metadata, cipherAlgorithm: CONNECTED_CIPHER_ALGORITHM },
        GOLDEN_V2_VECTOR.payload,
        recipient.encryptionPublicKeyJwk,
        sender.signingPrivateKeyPkcs8,
      ),
    ).toThrow(/does not match/i);

    const envelope = createConnectedEnvelope(
      GOLDEN_V2_VECTOR.metadata,
      GOLDEN_V2_VECTOR.payload,
      recipient.encryptionPublicKeyJwk,
      sender.signingPrivateKeyPkcs8,
    );

    expect(() =>
      openConnectedEnvelope(
        envelope,
        sender.signingPublicKey,
        wrongRecipient.encryptionPrivateKeyPkcs8,
        new Date("2026-12-27T12:05:00.000Z"),
      ),
    ).toThrow();

    expect(() =>
      openConnectedEnvelope(
        { ...envelope, sequence: 999 },
        sender.signingPublicKey,
        recipient.encryptionPrivateKeyPkcs8,
        new Date("2026-12-27T12:05:00.000Z"),
      ),
    ).toThrow(/signature/i);
  });

  it("lets an RSA-bootstrapped desktop decrypt v2 X25519 commands via its derived X25519 subkey", () => {
    const rsaDesktop = generateConnectedKeyPair();
    const derivedDesktopX25519 = deriveDesktopX25519KeyPair(
      rsaDesktop.signingPrivateKeyPkcs8,
    );
    const phone = generateConnectedX25519KeyPair();

    const commandEnvelope = createConnectedEnvelope(
      {
        ...GOLDEN_V2_VECTOR.metadata,
        senderKind: "device",
        senderId: "device_android_01",
        recipientKind: "desktop",
        recipientId: "fedcba9876543210fedcba9876543210",
        messageType: "command.deliveries.record_direct",
        encryptionKeyId: "desktop-x25519-v2",
        signingKeyId: "device-ed25519-v1",
      },
      { orderId: "ord_1234", expectedVersion: 2, provider: "yalidine", trackingNumber: "YAL-991" },
      derivedDesktopX25519.publicKeyJwk,
      phone.signingPrivateKeyPkcs8,
    );

    const opened = openConnectedEnvelope<{ orderId: string; trackingNumber: string }>(
      commandEnvelope,
      phone.signingPublicKey,
      rsaDesktop.encryptionPrivateKeyPkcs8,
      new Date("2026-12-27T12:05:00.000Z"),
      derivedDesktopX25519.privateKeyPkcs8,
    );
    expect(opened.payload).toMatchObject({
      orderId: "ord_1234",
      trackingNumber: "YAL-991",
    });
  });
});
