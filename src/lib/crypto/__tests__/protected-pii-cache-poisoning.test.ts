import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { createProtectedPiiCodec } from "@/lib/crypto/protected-pii";
import type { ShopContext } from "@/lib/shops/context";

describe("protected-pii cache poisoning regression (P0-4)", () => {
  it("does not permanently memoize null blind-index authority across read-then-write on a brand-new shop", async () => {
    const prevTestRoot = process.env.SF_TEST_ROOT;
    process.env.SF_TEST_ROOT = createHash("sha256")
      .update("protected-pii-cache-poisoning-test-root")
      .digest("hex");

    try {
      const store = new Map<string, { key: string; value: string }>();
      const fakeDb = {
        setting: {
          findUnique: vi.fn(async ({ where }: { where: { key: string } }) => {
            return store.get(where.key) ?? null;
          }),
          upsert: vi.fn(
            async ({
              where,
              create,
              update,
            }: {
              where: { key: string };
              create: { key: string; value: string };
              update: { value: string };
            }) => {
              const existing = store.get(where.key);
              const next = existing
                ? { key: where.key, value: update.value }
                : create;
              store.set(where.key, next);
              return next;
            },
          ),
        },
      } as unknown as Parameters<typeof createProtectedPiiCodec>[0];

      const ctx: ShopContext = {
        workspaceId: "ws-cache-poison-test",
        shopId: "shop-cache-poison-test",
        shopIncarnationId: "inc-cache-poison-test",
      };

      const codec = createProtectedPiiCodec(fakeDb, ctx);

      // First read on a brand-new shop sees no blind-index key yet -> legacy-only hash
      const beforeFirstOrder = await codec.customerPhoneIndexes("0551234567");
      expect(beforeFirstOrder.length).toBe(1);

      // Creating first customer generates & persists the shop blind-index key
      const encrypted = await codec.encryptCustomerData(
        { name: "Amine", phone: "0551234567" },
        "cust-1",
      );
      const writtenPhoneHash = encrypted.phoneHash as string;
      expect(typeof writtenPhoneHash).toBe("string");
      expect(writtenPhoneHash.length).toBeGreaterThan(16);

      // Second order lookup in the SAME process MUST see the promoted shop blind-index hash
      const beforeSecondOrder = await codec.customerPhoneIndexes("0551234567");
      expect(beforeSecondOrder).toContain(writtenPhoneHash);
    } finally {
      if (prevTestRoot === undefined) delete process.env.SF_TEST_ROOT;
      else process.env.SF_TEST_ROOT = prevTestRoot;
    }
  });
});
