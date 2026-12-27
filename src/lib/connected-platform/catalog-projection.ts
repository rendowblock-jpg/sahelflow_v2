import "server-only";

import { db } from "@/lib/db";
import {
  getPhase2PresetPermissions,
  hasPhase2Permission,
} from "@/lib/identity/permissions";
import type { TrustedActorContext } from "@/lib/identity/trusted-actor";
import type { ConnectedPlatformClient } from "./client";
import {
  CATALOG_MAX_PRODUCTS,
  CATALOG_PLAINTEXT_BUDGET,
  type CatalogProductProjectionRow,
  type CatalogProjection,
} from "./contracts";
import {
  PROJECTION_TTL_MS,
  assertSealable,
  nextProjectionSequence,
  resolveRemoteDevice,
  sealAndPutProjection,
} from "./desktop-projection";
import type { ConnectedKeyPair } from "./payload-crypto";

const bytesOf = (value: unknown): number =>
  Buffer.byteLength(JSON.stringify(value), "utf8");

const EMPTY_CATALOG: CatalogProjection = {
  products: [],
  window: { shown: 0, total: 0, truncated: false },
};

/** Drops products from the end until the payload fits within the plaintext budget. */
export function trimCatalogToBudget(
  projection: CatalogProjection,
  budget: number,
): CatalogProjection {
  if (bytesOf(projection) <= budget) return projection;
  const build = (n: number): CatalogProjection => ({
    products: projection.products.slice(0, n),
    window: { shown: n, total: projection.window.total, truncated: true },
  });
  for (let n = projection.products.length - 1; n > 0; n -= 1) {
    const candidate = build(n);
    if (bytesOf(candidate) <= budget) return candidate;
  }
  return build(0);
}

async function buildCatalogProjection(): Promise<CatalogProjection> {
  const [total, rows] = await Promise.all([
    db.product.count({ where: { deletedAt: null, isActive: true } }),
    db.product.findMany({
      where: { deletedAt: null, isActive: true },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: CATALOG_MAX_PRODUCTS,
      select: {
        id: true,
        name: true,
        sku: true,
        price: true,
        stock: true,
        lowStockThreshold: true,
        isActive: true,
        productVariants: {
          orderBy: { id: "asc" },
          select: {
            id: true,
            name: true,
            sku: true,
            price: true,
            stock: true,
          },
        },
      },
    }),
  ]);

  const products: CatalogProductProjectionRow[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    ...(row.sku ? { sku: row.sku } : {}),
    price: row.price,
    stock: row.stock,
    lowStockThreshold: row.lowStockThreshold,
    isActive: row.isActive,
    variants: row.productVariants.map((variant) => ({
      id: variant.id,
      name: variant.name,
      ...(variant.sku ? { sku: variant.sku } : {}),
      ...(typeof variant.price === "number" ? { price: variant.price } : {}),
      stock: variant.stock,
    })),
  }));

  return {
    products,
    window: {
      shown: products.length,
      total,
      truncated: total > products.length,
    },
  };
}

export async function publishRemoteCatalogProjection(
  input: Readonly<{
    client: ConnectedPlatformClient;
    desktopKeys: ConnectedKeyPair;
    actorContext: TrustedActorContext;
    deviceId: string;
    now?: Date;
  }>,
): Promise<Readonly<{ sequence: number }>> {
  const device = await resolveRemoteDevice(
    input.client,
    input.actorContext,
    input.deviceId,
  );
  const actor = input.actorContext.actor;
  const permissions =
    actor.kind === "person"
      ? (actor.permissions ?? getPhase2PresetPermissions(actor.role))
      : [];
  const canReadProducts = hasPhase2Permission(permissions, "products.read");
  const issuedAt = input.now ?? new Date();
  const built = canReadProducts ? await buildCatalogProjection() : EMPTY_CATALOG;
  const payload = trimCatalogToBudget(built, CATALOG_PLAINTEXT_BUDGET);
  assertSealable(payload);
  const sequence = await nextProjectionSequence("catalog", device.deviceId);
  await sealAndPutProjection({
    client: input.client,
    desktopKeys: input.desktopKeys,
    actorContext: input.actorContext,
    device,
    kind: "catalog",
    payload,
    sequence,
    issuedAt,
    expiresAt: new Date(issuedAt.getTime() + PROJECTION_TTL_MS),
  });
  return Object.freeze({ sequence });
}
