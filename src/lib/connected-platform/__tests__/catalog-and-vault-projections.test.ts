import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  productCount: vi.fn(),
  productFindMany: vi.fn(),
  settingFindUnique: vi.fn(),
  loadDeliveryCredentials: vi.fn(),
  getSecret: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  shopContext: {
    workspaceId: "1".repeat(32),
    installationId: "2".repeat(32),
    shopId: "shop-test-a",
    shopIncarnationId: "3".repeat(32),
    registryRevision: 1,
    databaseFileId: "shop-a.db",
    migrationSetSha256: "4".repeat(64),
  },
  db: {
    product: {
      count: h.productCount,
      findMany: h.productFindMany,
    },
    setting: {
      findUnique: h.settingFindUnique,
    },
    $transaction: async (run: (tx: unknown) => Promise<unknown>) =>
      run({
        setting: {
          findUnique: async () => null,
          upsert: async () => ({}),
        },
      }),
  },
}));
vi.mock("@/lib/integrations/delivery", () => ({
  PROVIDERS: ["yalidine", "maystro", "zrexpress", "ecotrack"],
  loadDeliveryCredentials: h.loadDeliveryCredentials,
}));
vi.mock("@/lib/secrets", () => ({
  getSecret: h.getSecret,
}));

import type { Phase2Action } from "@/lib/identity/permissions";
import type { TrustedActorContext } from "@/lib/identity/trusted-actor";
import { publishRemoteAutonomousVaultProjection } from "../autonomous-vault-projection";
import { publishRemoteCatalogProjection, trimCatalogToBudget } from "../catalog-projection";
import { openConnectedEnvelope } from "../envelope";
import { generateConnectedX25519KeyPair } from "../payload-crypto";
import { CONNECTED_CIPHER_ALGORITHM_V2, type ConnectedEnvelope } from "../protocol";

const DEVICE_ID = "device_x25519_01";
const MEMBER_ID = "6".repeat(32);
const SHOP = Object.freeze({
  workspaceId: "1".repeat(32),
  installationId: "2".repeat(32),
  shopId: "shop-test-a",
  shopIncarnationId: "3".repeat(32),
  registryRevision: 1,
  databaseFileId: "shop-a.db",
  migrationSetSha256: "4".repeat(64),
});

function actor(
  role: "owner" | "operator",
  permissions?: readonly Phase2Action[],
): TrustedActorContext {
  return {
    version: 1,
    actor: {
      kind: "person",
      personId: "5".repeat(32),
      workspaceMemberId: MEMBER_ID,
      deviceId: DEVICE_ID,
      sessionId: "session-1",
      role,
      policyVersion: 1,
      revocationEpoch: 0,
      ...(permissions ? { permissions } : {}),
    },
    shop: SHOP,
  } as TrustedActorContext;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.productCount.mockResolvedValue(1);
  h.productFindMany.mockResolvedValue([
    {
      id: "prod_1",
      name: "Veste Saharienne",
      sku: "VST-01",
      price: 4500,
      stock: 12,
      lowStockThreshold: 3,
      isActive: true,
      productVariants: [{ id: "var_1", name: "L / Noir", sku: "VST-01-L", price: 4500, stock: 5 }],
    },
  ]);
  h.settingFindUnique.mockResolvedValue(null);
  h.loadDeliveryCredentials.mockImplementation(async (_ctx, provider: string) =>
    provider === "yalidine" ? { apiId: "yal-id", apiToken: "yal-secret" } : {},
  );
  h.getSecret.mockResolvedValue(null);
});

describe("catalog and owner-scoped autonomous_vault projections", () => {
  it("seals catalog projection with v2 X25519 for X25519 mobile devices", async () => {
    const desktop = generateConnectedX25519KeyPair();
    const phone = generateConnectedX25519KeyPair();
    let sent: ConnectedEnvelope | null = null;
    const client = {
      listDevices: async () => ({
        devices: [
          {
            device_id: DEVICE_ID,
            member_id: MEMBER_ID,
            encryption_public_key: phone.encryptionPublicKeyJwk,
            revocation_epoch: 0,
          },
        ],
      }),
      putProjection: async (envelope: ConnectedEnvelope) => {
        sent = envelope;
        return { status: "stored", sequence: envelope.sequence };
      },
    };

    const result = await publishRemoteCatalogProjection({
      client: client as never,
      desktopKeys: desktop,
      actorContext: actor("owner"),
      deviceId: DEVICE_ID,
      now: new Date("2026-12-27T12:00:00.000Z"),
    });

    expect(result.sequence).toBe(1);
    expect(sent).not.toBeNull();
    expect(sent!.cipherAlgorithm).toBe(CONNECTED_CIPHER_ALGORITHM_V2);
    expect(sent!.messageType).toBe("projection.catalog");

    const opened = openConnectedEnvelope<{ products: Array<{ id: string; price: number }> }>(
      sent,
      desktop.signingPublicKey,
      phone.encryptionPrivateKeyPkcs8,
      new Date("2026-12-27T12:05:00.000Z"),
    );
    expect(opened.payload.products).toHaveLength(1);
    expect(opened.payload.products[0]).toMatchObject({ id: "prod_1", price: 4500 });
  });

  it("trims oversized catalog projections deterministically", () => {
    const trimmed = trimCatalogToBudget(
      {
        products: Array.from({ length: 10 }, (_, i) => ({
          id: `prod_${i}`,
          name: "X".repeat(120),
          price: 1000,
          stock: 5,
          lowStockThreshold: 2,
          isActive: true,
          variants: [],
        })),
        window: { shown: 10, total: 10, truncated: false },
      },
      500,
    );
    expect(trimmed.window.truncated).toBe(true);
    expect(trimmed.products.length).toBeLessThan(10);
  });

  it("refuses autonomous_vault for non-owner roles without touching any secret", async () => {
    const desktop = generateConnectedX25519KeyPair();
    const client = { listDevices: vi.fn(), putProjection: vi.fn() };
    const result = await publishRemoteAutonomousVaultProjection({
      client: client as never,
      desktopKeys: desktop,
      actorContext: actor("operator"),
      deviceId: DEVICE_ID,
    });
    expect(result).toEqual({ sequence: null, skipped: true });
    expect(client.listDevices).not.toHaveBeenCalled();
    expect(client.putProjection).not.toHaveBeenCalled();
    expect(h.loadDeliveryCredentials).not.toHaveBeenCalled();
    expect(h.getSecret).not.toHaveBeenCalled();
  });

  it("seals encrypted autonomous_vault for owner devices only", async () => {
    const desktop = generateConnectedX25519KeyPair();
    const phone = generateConnectedX25519KeyPair();
    const captured: { envelope: ConnectedEnvelope | null } = { envelope: null };
    const client = {
      listDevices: async () => ({
        devices: [
          {
            device_id: DEVICE_ID,
            member_id: MEMBER_ID,
            encryption_public_key: phone.encryptionPublicKeyJwk,
            revocation_epoch: 0,
          },
        ],
      }),
      putProjection: async (envelope: ConnectedEnvelope) => {
        captured.envelope = envelope;
        return { status: "stored", sequence: envelope.sequence };
      },
    };

    const result = await publishRemoteAutonomousVaultProjection({
      client: client as never,
      desktopKeys: desktop,
      actorContext: actor("owner"),
      deviceId: DEVICE_ID,
      now: new Date("2026-12-27T12:00:00.000Z"),
    });

    expect(result).toEqual({ sequence: 1, skipped: false });
    expect(captured.envelope?.messageType).toBe("projection.autonomous_vault");
    // Ciphertext must never expose courier credentials in plaintext on the relay.
    expect(JSON.stringify(captured.envelope)).not.toContain("yal-secret");

    const opened = openConnectedEnvelope<{
      couriers: Array<{ provider: string; credentials: Record<string, string> }>;
    }>(
      captured.envelope,
      desktop.signingPublicKey,
      phone.encryptionPrivateKeyPkcs8,
      new Date("2026-12-27T12:05:00.000Z"),
    );
    expect(opened.payload.couriers).toEqual([
      { provider: "yalidine", credentials: { apiId: "yal-id", apiToken: "yal-secret" } },
    ]);
  });
});
