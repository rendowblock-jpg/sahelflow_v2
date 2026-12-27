import fs from "node:fs";
import path from "node:path";
import { concatBytes, hexToBytes } from "@noble/hashes/utils";
import { beforeEach, describe, expect, it } from "vitest";

import { buildCode128BSvg } from "@/autonomous/bordereau";
import { dispatchParcelDirect, validateCarrierBaseUrl } from "@/autonomous/couriers";
import { extractOrderFromDarijaText } from "@/autonomous/darija-ai";
import {
  CONNECTED_CIPHER_ALGORITHM_V2,
  CONNECTED_PROTOCOL_VERSION,
  CONNECTED_SIGNATURE_ALGORITHM,
  DESKTOP_KEY_CONTEXT_X25519,
  canonicalConnectedAadBytes,
  computeKeyFingerprint,
  connectedAadDigest,
  createConnectedEnvelopeV2,
  generateDeviceKeyBundle,
  openConnectedEnvelopeV2,
  pkcs8ToRaw32,
  sha256Hex,
  signPayload,
  utf8Decode,
  utf8Encode,
  verifyDesktopKeyProof,
} from "@/crypto/e2ee";
import { clearMemoryKeystore, writeSecure } from "@/crypto/keystore";
import {
  clearLockConfig,
  getLockConfig,
  savePinLock,
  updateBiometricPreference,
  verifyPinCode,
} from "@/services/biometrics";
import {
  checkForApkUpdate,
  downloadAndVerifyApk,
  isPinnedApkUrl,
} from "@/services/updater";
import { computePulse } from "@/state/pulse";
import {
  loadEncryptedVault,
  loadLocalSnapshot,
  saveEncryptedVault,
  saveLocalSnapshot,
  wipeLocalDatabase,
} from "@/storage/db";
import { DEMO_ORDERS, DEMO_PRODUCTS, DEMO_VAULT } from "@/storage/demo-seed";
import type { CarrierCredential } from "@/storage/types";
import { RelayClient } from "@/sync/relay-client";

/**
 * Exact Desktop cross-plane golden vector from
 * `src/lib/connected-platform/__tests__/protocol-v2-golden-vectors.test.ts`.
 */
const DESKTOP_GOLDEN_V2_VECTOR = {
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
};

beforeEach(async () => {
  clearMemoryKeystore();
  await wipeLocalDatabase();
});

describe("Cross-Plane Connected Protocol v2 Golden Vector Parity (P0-7, P0-8, P2-5)", () => {
  it("matches Desktop GOLDEN_V2_VECTOR byte-for-byte on AAD digest, ciphertext, signature, and decryption", () => {
    const aad = canonicalConnectedAadBytes(DESKTOP_GOLDEN_V2_VECTOR.metadata);
    expect(connectedAadDigest(aad)).toBe(DESKTOP_GOLDEN_V2_VECTOR.expectedAadDigest);

    const env = createConnectedEnvelopeV2(
      DESKTOP_GOLDEN_V2_VECTOR.metadata,
      DESKTOP_GOLDEN_V2_VECTOR.payload,
      DESKTOP_GOLDEN_V2_VECTOR.recipientEncryptionPublicKeyJwk,
      pkcs8ToRaw32(DESKTOP_GOLDEN_V2_VECTOR.senderSigningPrivateKeyPkcs8),
      {
        ephemeralPrivateKeyRaw: pkcs8ToRaw32(DESKTOP_GOLDEN_V2_VECTOR.ephemeralPrivateKeyPkcs8),
        iv: hexToBytes(DESKTOP_GOLDEN_V2_VECTOR.ivHex),
      },
    );

    expect(env.aadDigest).toBe(DESKTOP_GOLDEN_V2_VECTOR.expectedAadDigest);
    expect(env.ciphertext).toBe(DESKTOP_GOLDEN_V2_VECTOR.expectedCiphertext);
    expect(env.signature).toBe(DESKTOP_GOLDEN_V2_VECTOR.expectedSignature);

    const opened = openConnectedEnvelopeV2<typeof DESKTOP_GOLDEN_V2_VECTOR.payload>(
      env,
      DESKTOP_GOLDEN_V2_VECTOR.senderSigningPublicKey,
      pkcs8ToRaw32(DESKTOP_GOLDEN_V2_VECTOR.recipientEncryptionPrivateKeyPkcs8),
      new Date("2026-12-27T12:05:00.000Z"),
    );
    expect(opened.payload).toEqual(DESKTOP_GOLDEN_V2_VECTOR.payload);
  });

  it("rejects tampered signatures, expired envelopes, and invalid AAD", () => {
    const valid = createConnectedEnvelopeV2(
      DESKTOP_GOLDEN_V2_VECTOR.metadata,
      DESKTOP_GOLDEN_V2_VECTOR.payload,
      DESKTOP_GOLDEN_V2_VECTOR.recipientEncryptionPublicKeyJwk,
      pkcs8ToRaw32(DESKTOP_GOLDEN_V2_VECTOR.senderSigningPrivateKeyPkcs8),
    );
    expect(() =>
      openConnectedEnvelopeV2(
        { ...valid, sequence: 99 },
        DESKTOP_GOLDEN_V2_VECTOR.senderSigningPublicKey,
        pkcs8ToRaw32(DESKTOP_GOLDEN_V2_VECTOR.recipientEncryptionPrivateKeyPkcs8),
        new Date("2026-12-27T12:05:00.000Z"),
      ),
    ).toThrow(/SIGNATURE_INVALID/);

    expect(() =>
      openConnectedEnvelopeV2(
        valid,
        DESKTOP_GOLDEN_V2_VECTOR.senderSigningPublicKey,
        pkcs8ToRaw32(DESKTOP_GOLDEN_V2_VECTOR.recipientEncryptionPrivateKeyPkcs8),
        new Date("2026-12-27T12:20:00.000Z"),
      ),
    ).toThrow(/EXPIRED/);
  });

  it("round-trips Arabic/Darija/emoji UTF-8 without TextDecoder and contains zero Math.random in e2ee.ts", () => {
    const sample = "مرحباً بكم في وهران 🇩🇿 — سيروم 24K";
    expect(utf8Decode(utf8Encode(sample))).toBe(sample);
    const e2eeSource = fs.readFileSync(path.resolve(__dirname, "../crypto/e2ee.ts"), "utf8");
    expect(e2eeSource).not.toContain("Math.random");
    expect(e2eeSource).not.toContain("new TextDecoder");
  });
});

describe("Hardened App Lock & PBKDF2-SHA256 + Exponential Lockout (P0-9)", () => {
  it("rejects short/weak PINs, verifies via PBKDF2-SHA256, locks out after 5 failures, and clears lock cleanly", async () => {
    await expect(savePinLock("1234", false)).rejects.toThrow(/INVALID_PIN_FORMAT/);
    expect(await updateBiometricPreference(true)).toBe(false);

    await savePinLock("849201", false);
    const cfg = await getLockConfig();
    expect(cfg?.v).toBe(2);
    expect(cfg?.iterations).toBeGreaterThanOrEqual(100_000);
    expect(cfg?.biometricEnabled).toBe(false);

    const now = 1_700_000_000_000;
    for (let i = 0; i < 4; i += 1) {
      const r = await verifyPinCode("000000", now + i * 100);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe("WRONG_PIN");
    }
    const fifth = await verifyPinCode("000000", now + 500);
    expect(fifth.ok).toBe(false);
    if (!fifth.ok) {
      expect(fifth.reason).toBe("LOCKED_OUT");
      if (fifth.reason === "LOCKED_OUT") {
        expect(fifth.retryAfterSeconds).toBe(30);
      }
    }

    // Even the right PIN is blocked during lockout
    const blocked = await verifyPinCode("849201", now + 5_000);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.reason).toBe("LOCKED_OUT");

    // Succeeds after lockout expires
    const ok = await verifyPinCode("849201", now + 35_000);
    expect(ok).toEqual({ ok: true });

    await clearLockConfig();
    expect(await getLockConfig()).toBeNull();
  });
});

describe("Canonical RelayClient Pairing, Monotonic Projections & HTTP 409 Conflict Handling (P0-7, P1-27, P2-3)", () => {
  it("verifies desktopKeyProof on /v1/pairings/exchange, enforces monotonic sequences, and flags HTTP 409 as conflict", async () => {
    const desktop = generateDeviceKeyBundle();
    const desktopPin = computeKeyFingerprint(desktop.signingPublicKey);
    const jwkObj = JSON.parse(desktop.encryptionPublicKeyJwk) as { kty: string; crv: string; x: string };
    const canonical = utf8Encode(JSON.stringify({ crv: jwkObj.crv, kty: jwkObj.kty, x: jwkObj.x }));
    const proofSig = signPayload(
      concatBytes(utf8Encode(DESKTOP_KEY_CONTEXT_X25519), new Uint8Array([0]), canonical),
      desktop.signingPrivateKey,
    );
    const desktopKeyProof = `${proofSig}.${DESKTOP_KEY_CONTEXT_X25519}`;

    expect(
      verifyDesktopKeyProof({
        desktopEncryptionPublicKey: desktop.encryptionPublicKeyJwk,
        desktopKeyProof,
        desktopSigningPublicKey: desktop.signingPublicKey,
        pinnedFingerprint: desktopPin,
      }).ok,
    ).toBe(true);

    expect(
      verifyDesktopKeyProof({
        desktopEncryptionPublicKey: desktop.encryptionPublicKeyJwk,
        desktopKeyProof: null,
        desktopSigningPublicKey: desktop.signingPublicKey,
        pinnedFingerprint: desktopPin,
      }),
    ).toEqual({ ok: false, reason: "proof_missing" });

    let phoneEncJwk = "";
    let lastCommandStatus = 202;
    const projectionSeq = 3;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/pairings/exchange")) {
        const req = JSON.parse(String(init?.body ?? "{}")) as { encryptionPublicKey: string };
        phoneEncJwk = req.encryptionPublicKey;
        return new Response(
          JSON.stringify({
            workspaceId: "0123456789abcdef0123456789abcdef",
            memberId: "abcdef0123456789abcdef0123456789",
            deviceId: "device_android_01",
            deviceToken: "tok_live_device_abc123456789",
            desktopSigningPublicKey: desktop.signingPublicKey,
            desktopEncryptionPublicKey: desktop.encryptionPublicKeyJwk,
            desktopKeyProof,
            revocationEpoch: 1,
          }),
          { status: 201 },
        );
      }
      if (url.includes("/v1/projections?") && url.includes("type=orders")) {
        const nowIso = "2026-12-27T12:00:00.000Z";
        const expIso = "2026-12-27T12:15:00.000Z";
        const env = createConnectedEnvelopeV2(
          {
            protocolVersion: CONNECTED_PROTOCOL_VERSION,
            envelopeId: `env_orders_000${projectionSeq}`,
            idempotencyKey: `idem_orders_000${projectionSeq}`,
            workspaceId: "0123456789abcdef0123456789abcdef",
            shopId: "shop_alpha_01",
            memberId: "abcdef0123456789abcdef0123456789",
            deviceId: "device_android_01",
            installationId: "fedcba9876543210fedcba9876543210",
            senderKind: "desktop",
            senderId: "fedcba9876543210fedcba9876543210",
            recipientKind: "device",
            recipientId: "device_android_01",
            messageType: "projection.orders",
            sequence: projectionSeq,
            issuedAt: nowIso,
            expiresAt: expIso,
            revocationEpoch: 1,
            cipherAlgorithm: CONNECTED_CIPHER_ALGORITHM_V2,
            encryptionKeyId: "device-x25519-v2",
            signatureAlgorithm: CONNECTED_SIGNATURE_ALGORITHM,
            signingKeyId: "desktop-ed25519-v1",
          },
          {
            orders: [
              {
                id: "ord_live_1",
                orderNumber: "SF-5001",
                status: "pending",
                version: 4,
                createdAt: nowIso,
                wilaya: "16",
                items: [{ name: "Serum", qty: 1 }],
                moreCount: 0,
                source: "storefront",
                totalPrice: 4500,
                customerName: "Amine",
                phone: "0551234567",
                address: "Hydra",
                noteCount: 0,
                noteVersion: 2,
              },
            ],
            window: { shown: 1, pendingTotal: 1, truncated: false },
          },
          phoneEncJwk,
          desktop.signingPrivateKey,
        );
        return new Response(JSON.stringify(env), { status: 200 });
      }
      if (url.includes("/v1/projections?")) {
        return new Response(JSON.stringify({ error: "projection_unavailable" }), { status: 404 });
      }
      if (url.endsWith("/v1/commands")) {
        return new Response(JSON.stringify({ error: "idempotency_conflict" }), {
          status: lastCommandStatus,
        });
      }
      return new Response(null, { status: 404 });
    };

    const client = new RelayClient("https://connect.sahelflow.com", mockFetch);
    const paired = await client.pairWithDesktop({
      pairingId: "pair_00112233",
      pairingToken: "tok_99887766",
      desktopPin,
    });
    expect(paired.ok).toBe(true);

    const pull1 = await client.pullProjections(new Date("2026-12-27T12:01:00.000Z"));
    expect(pull1.orders).toHaveLength(1);
    expect(pull1.orders?.[0]?.version).toBe(4);
    expect(pull1.pcOnline).toBe(true);

    // Replaying same sequence 3 must be rejected
    const pullReplay = await client.pullProjections(new Date("2026-12-27T12:02:00.000Z"));
    expect(pullReplay.orders).toBeUndefined();

    // HTTP 409 on /v1/commands must be recorded in conflictIds, NEVER sentIds
    lastCommandStatus = 409;
    const flush = await client.flushOutbox(
      [
        {
          id: "cmd_conflict_001",
          idempotencyKey: "idem_conflict_001",
          kind: "command.orders.confirm",
          payload: { orderId: "ord_live_1", expectedVersion: 4 },
          state: "queued",
          createdAt: "2026-12-27T12:02:00.000Z",
        },
      ],
      new Date("2026-12-27T12:02:00.000Z"),
    );
    expect(flush.sentIds).toEqual([]);
    expect(flush.conflictIds).toEqual(["cmd_conflict_001"]);
  });

  it("encrypts AutonomousVault & orders in SQLite via Keystore 32-byte DEK and refuses >1800B direct Keystore writes", async () => {
    await expect(writeSecure("oversized.key", "x".repeat(2500))).rejects.toThrow(
      /SECURE_STORE_PAYLOAD_TOO_LARGE/,
    );
    await saveEncryptedVault(DEMO_VAULT);
    const loaded = await loadEncryptedVault();
    expect(loaded?.storefrontSlug).toBe(DEMO_VAULT.storefrontSlug);

    await saveLocalSnapshot({
      orders: DEMO_ORDERS,
      products: DEMO_PRODUCTS,
      conversations: [],
      outbox: [],
      storefrontActive: true,
      lastPcSyncAt: "2026-12-27T12:00:00.000Z",
    });
    const snap = await loadLocalSnapshot();
    expect(snap?.orders).toHaveLength(DEMO_ORDERS.length);
  });
});

describe("Verified APK Updater, Live Carrier Contracts, Code128B, Gemini & Real KPIs (P1-24, P1-26, P2-2, P2-4)", () => {
  it("pins APK origin/path and verifies exact SHA-256 before allowing install (P1-24)", async () => {
    expect(
      isPinnedApkUrl(
        "https://github.com/rendowblock-jpg/sahelflow_v2/releases/download/sahelflow-mobile-v1.2.0/SahelFlow-Mobile-1.2.0.apk",
      ),
    ).toBe(true);
    expect(isPinnedApkUrl("https://evil.example/SahelFlow-Mobile-1.2.0.apk")).toBe(false);

    const apkBytes = utf8Encode("fake-signed-apk-binary-payload-v1.2.0");
    const goodSha = sha256Hex(apkBytes);

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("api.github.com")) {
        return new Response(
          JSON.stringify([
            {
              tag_name: "sahelflow-mobile-v1.2.0",
              draft: false,
              prerelease: false,
              assets: [
                {
                  name: "latest-android.json",
                  browser_download_url:
                    "https://github.com/rendowblock-jpg/sahelflow_v2/releases/download/sahelflow-mobile-v1.2.0/latest-android.json",
                },
              ],
            },
          ]),
          { status: 200 },
        );
      }
      if (url.endsWith("latest-android.json")) {
        return new Response(
          JSON.stringify({
            version: "1.2.0",
            versionCode: 3,
            apkUrl:
              "https://github.com/rendowblock-jpg/sahelflow_v2/releases/download/sahelflow-mobile-v1.2.0/SahelFlow-Mobile-1.2.0.apk",
            sha256: goodSha,
          }),
          { status: 200 },
        );
      }
      return new Response(apkBytes, { status: 200 });
    };

    const check = await checkForApkUpdate({
      manifestUrl: "https://api.github.com/repos/rendowblock-jpg/sahelflow_v2/releases?per_page=20",
      currentVersion: "1.1.0",
      currentVersionCode: 2,
      fetchImpl: mockFetch,
    });
    expect(check.available).toBe(true);
    expect(check.release?.version).toBe("1.2.0");

    const okDownload = await downloadAndVerifyApk({
      release: check.release!,
      fetchImpl: mockFetch,
    });
    expect(okDownload.ok).toBe(true);

    const badDownload = await downloadAndVerifyApk({
      release: { ...check.release!, sha256: "0".repeat(64) },
      fetchImpl: mockFetch,
    });
    expect(badDownload).toEqual({ ok: false, error: "SHA256_MISMATCH" });
  });

  it("enforces HTTPS carrier URLs, EcoTrack v1 query params, NOEST form-urlencoded, and rejects missing tracking (P1-26)", async () => {
    expect(validateCarrierBaseUrl("http://api.yalidine.app/v1")).toBeNull();
    expect(validateCarrierBaseUrl("https://127.0.0.1/api")).toBeNull();
    expect(validateCarrierBaseUrl("https://api.ecotrack.dz/api/v1/create/order")).not.toBeNull();

    let ecoUrl = "";
    const ecoCarrier: CarrierCredential = {
      carrierId: "ecotrack",
      label: "EcoTrack",
      enabled: true,
      apiUrl: "https://api.ecotrack.dz/api/v1/create/order",
      apiToken: "live_eco_token_123",
      defaultHomeFeeDzd: 600,
      defaultDeskFeeDzd: 400,
    };
    const ecoRes = await dispatchParcelDirect({
      order: DEMO_ORDERS[0]!,
      carrier: ecoCarrier,
      deliveryMode: "stopdesk",
      shippingFeeDzd: 400,
      shopName: "Atlas",
      fetchImpl: async (input) => {
        ecoUrl = String(input);
        return new Response(JSON.stringify({ success: true, tracking: "ECO-DZ-991122" }), {
          status: 200,
        });
      },
    });
    expect(ecoRes.ok).toBe(true);
    expect(ecoUrl).toContain("nom_client=");
    expect(ecoUrl).toContain("stop_desk=1");

    // Must fail closed when EcoTrack returns success: false (never fall back to orderNumber)
    const ecoFail = await dispatchParcelDirect({
      order: DEMO_ORDERS[0]!,
      carrier: ecoCarrier,
      deliveryMode: "home",
      shippingFeeDzd: 600,
      shopName: "Atlas",
      fetchImpl: async () =>
        new Response(JSON.stringify({ success: false, message: "Invalid commune" }), {
          status: 200,
        }),
    });
    expect(ecoFail.ok).toBe(false);

    // NOEST must use application/x-www-form-urlencoded with api_token & user_guid
    let noestContentType = "";
    let noestBody = "";
    const noestRes = await dispatchParcelDirect({
      order: DEMO_ORDERS[0]!,
      carrier: {
        carrierId: "noest",
        label: "NOEST",
        enabled: true,
        apiUrl: "https://app.noest-dz.com/api/public/create/order",
        apiId: "guid-noest-1",
        apiToken: "live_noest_token",
        defaultHomeFeeDzd: 600,
        defaultDeskFeeDzd: 400,
      },
      deliveryMode: "home",
      shippingFeeDzd: 600,
      shopName: "Atlas",
      fetchImpl: async (_input, init) => {
        const headers = init?.headers as Record<string, string>;
        noestContentType = headers["Content-Type"] ?? "";
        noestBody = String(init?.body ?? "");
        return new Response(JSON.stringify({ success: true, tracking: "NST-774411" }), {
          status: 200,
        });
      },
    });
    expect(noestRes.ok).toBe(true);
    expect(noestContentType).toBe("application/x-www-form-urlencoded");
    expect(noestBody).toContain("api_token=live_noest_token");
    expect(noestBody).toContain("user_guid=guid-noest-1");
  });

  it("renders ISO/IEC 15417 Code128B barcodes, supports Gemini extraction, and never fabricates KPIs (P2-2, P2-4)", async () => {
    const svg = buildCode128BSvg("YAL-16-998877");
    expect(svg).toContain('aria-label="YAL-16-998877"');
    expect(svg).toContain("<rect ");

    const geminiResult = await extractOrderFromDarijaText({
      text: "سلام ابعثلي 2 سيروم لقسنطينة",
      products: DEMO_PRODUCTS,
      vault: {
        ...DEMO_VAULT,
        aiProvider: { provider: "gemini", apiKey: "live_gemini_key", model: "gemini-2.0-flash" },
      },
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        customerName: "نور الدين",
                        customerPhone: "0771223344",
                        wilayaCode: "25",
                        commune: "قسنطينة",
                        productId: DEMO_PRODUCTS[0]!.id,
                        quantity: 2,
                        deliveryMode: "stopdesk",
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        ),
    });
    expect(geminiResult.source).toBe("cloud_ai");
    expect(geminiResult.wilayaCode).toBe("25");
    expect(geminiResult.customerPhone).toBe("0771223344");

    // Real KPIs: no fabricated cpdoDzd (540/580) or deliveryRatePct (86) when unavailable
    const emptyPulse = computePulse([], null, null);
    expect(emptyPulse.netProfitDzd).toBeNull();
    expect(emptyPulse.cpdoDzd).toBeNull();
    expect(emptyPulse.deliveryRatePct).toBeNull();
    expect(emptyPulse.weekTrend.every((pt) => pt.orders === 0)).toBe(true);
  });
});
