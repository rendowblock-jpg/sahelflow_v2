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
      type AuthorityRow = {
        purpose: string;
        keyId: string;
        keyVersion: number;
        wrappedKey: string;
        wrapAlgorithm: string;
        wrapKeyVersion: number;
        createdAt: Date;
        updatedAt: Date;
      };
      const store = new Map<string, AuthorityRow>();
      const fakeDb = {
        protectedKeyAuthority: {
          findUnique: vi.fn(async ({ where }: { where: { purpose: string } }) => {
            return store.get(where.purpose) ?? null;
          }),
          create: vi.fn(async ({ data }: { data: Omit<AuthorityRow, "createdAt" | "updatedAt"> }) => {
            const now = new Date();
            const row: AuthorityRow = { ...data, createdAt: now, updatedAt: now };
            store.set(data.purpose, row);
            return row;
          }),
        },
      } as unknown as Parameters<typeof createProtectedPiiCodec>[0];

      const ctx: ShopContext = {
        workspaceId: "1".repeat(32),
        installationId: "2".repeat(32),
        shopId: "shop-cache-poison-test",
        shopIncarnationId: "3".repeat(32),
        registryRevision: 1,
        databaseFileId: "shop-cache-poison-test.db",
        migrationSetSha256: "4".repeat(64),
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
      const writtenPhoneHash = encrypted.phone as string;
      expect(typeof writtenPhoneHash).toBe("string");
      expect(writtenPhoneHash.length).toBe(64);

      // Second order lookup in the SAME process MUST see the promoted shop blind-index hash
      const beforeSecondOrder = await codec.customerPhoneIndexes("0551234567");
      expect(beforeSecondOrder).toContain(writtenPhoneHash);
    } finally {
      if (prevTestRoot === undefined) delete process.env.SF_TEST_ROOT;
      else process.env.SF_TEST_ROOT = prevTestRoot;
    }
  });
});
