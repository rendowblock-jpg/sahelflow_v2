import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  executeBusinessCommand: vi.fn(),
  assertTrustedAction: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/business-truth/command-kernel", () => ({
  executeBusinessCommand: h.executeBusinessCommand,
}));
vi.mock("@/lib/business-truth/principal", () => ({
  businessPrincipalFromTrustedActor: () => ({
    kind: "person",
    auditActor: "member:owner-1",
  }),
}));
vi.mock("@/lib/identity/authorization", () => ({
  assertTrustedAction: h.assertTrustedAction,
}));

import type { TrustedActorContext } from "@/lib/identity/trusted-actor";
import { recordDirectDeliveryForActor } from "../canonical-direct-delivery";

const SHOP = Object.freeze({
  workspaceId: "1".repeat(32),
  installationId: "2".repeat(32),
  shopId: "shop-direct-1",
  shopIncarnationId: "3".repeat(32),
  registryRevision: 1,
  databaseFileId: "shop-direct-1.db",
  migrationSetSha256: "4".repeat(64),
});

const ACTOR = {
  version: 1,
  actor: {
    kind: "person",
    personId: "5".repeat(32),
    workspaceMemberId: "6".repeat(32),
    deviceId: "device_12345678",
    sessionId: "sess-1",
    role: "owner",
    policyVersion: 1,
    revocationEpoch: 0,
  },
  shop: SHOP,
} as TrustedActorContext;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("recordDirectDeliveryForActor (Package G1)", () => {
  it("consumes active reservations, creates Delivery, writes cod_receivable_created, and bumps Order.version atomically", async () => {
    const orderUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const deliveryCreate = vi.fn().mockResolvedValue({ id: "del_direct_1" });
    const orderChangeCreate = vi.fn().mockResolvedValue({ id: "chg_1" });
    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue({
          id: "ord_100",
          customerId: "cust_1",
          status: "confirmed",
          version: 2,
          totalPrice: 4500,
          deliveryState: "not_created",
          inventoryState: "reserved",
          codState: "not_expected",
          deliveredAt: null,
          delivery: null,
          items: [
            { id: "item_1", productId: "prod_1", productVariantId: null, quantity: 2 },
          ],
        }),
        updateMany: orderUpdateMany,
      },
      delivery: { create: deliveryCreate },
      orderChange: { create: orderChangeCreate },
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: "res_1",
          orderItemId: "item_1",
          productId: "prod_1",
          productVariantId: null,
          quantity: 2,
          state: "active",
        },
      ]),
    };

    let capturedOutcome: Record<string, unknown> | null = null;
    h.executeBusinessCommand.mockImplementation(
      async (_ctx: unknown, _env: unknown, run: (exec: unknown) => Promise<Record<string, unknown>>) => {
        capturedOutcome = await run({
          tx,
          commandId: "cmd_direct_1",
          aggregateVersion: 1,
          principal: { auditActor: "member:owner-1" },
        });
        return {
          commandId: "cmd_direct_1",
          aggregateVersion: 1,
          replayed: false,
          result: capturedOutcome.result,
        };
      },
    );

    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([]),
    };

    const outcome = await recordDirectDeliveryForActor(
      { prisma: prisma as never, shop: SHOP },
      ACTOR,
      {
        orderId: "ord_100",
        expectedVersion: 2,
        provider: "yalidine",
        trackingNumber: "YAL-DZ-8842",
        cost: 600,
        idempotencyKey: "connected:idem_direct_001",
      },
    );

    expect(h.assertTrustedAction).toHaveBeenCalledWith(ACTOR, "deliveries.manage", {
      shopId: SHOP.shopId,
    });
    expect(h.assertTrustedAction).toHaveBeenCalledWith(ACTOR, "orders.update", {
      shopId: SHOP.shopId,
    });
    expect(outcome).toEqual({
      orderId: "ord_100",
      deliveryId: "del_direct_1",
      provider: "yalidine",
      trackingNumber: "YAL-DZ-8842",
      status: "shipped",
      version: 3,
      replayed: false,
    });
    expect(deliveryCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orderId: "ord_100",
        provider: "yalidine",
        trackingNumber: "YAL-DZ-8842",
        status: "in_transit",
        cost: 600,
      }),
    });
    expect(orderUpdateMany).toHaveBeenCalledWith({
      where: { id: "ord_100", version: 2, status: "confirmed", deletedAt: null },
      data: expect.objectContaining({
        status: "shipped",
        version: 3,
        deliveryState: "in_transit",
        inventoryState: "outbound",
        codState: "receivable",
      }),
    });
    expect(capturedOutcome).not.toBeNull();
    expect(capturedOutcome!.reservations).toEqual([{ operation: "consume", id: "res_1" }]);
    expect(capturedOutcome!.financialMovements).toEqual([
      expect.objectContaining({
        movementType: "cod_receivable_created",
        orderId: "ord_100",
        amount: 4500,
        currency: "DZD",
        counterparty: "yalidine",
        reference: "YAL-DZ-8842",
      }),
    ]);
  });

  it("blocks demo-tagged orders and rejects non-HTTPS labelUrl", async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([]) };
    await expect(
      recordDirectDeliveryForActor({ prisma: prisma as never, shop: SHOP }, ACTOR, {
        orderId: "demo-order-1",
        expectedVersion: 1,
        provider: "yalidine",
        trackingNumber: "YAL-1",
        idempotencyKey: "connected:idem_demo_001",
      }),
    ).rejects.toThrow(/demo-tagged/i);

    await expect(
      recordDirectDeliveryForActor({ prisma: prisma as never, shop: SHOP }, ACTOR, {
        orderId: "ord_101",
        expectedVersion: 1,
        provider: "yalidine",
        trackingNumber: "YAL-1",
        labelUrl: "http://insecure.example/label.pdf",
        idempotencyKey: "connected:idem_http_001",
      }),
    ).rejects.toThrow();
  });
});
