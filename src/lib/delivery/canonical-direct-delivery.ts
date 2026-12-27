import "server-only";

import { z } from "zod";
import {
  executeBusinessCommand,
  type BusinessTransaction,
} from "@/lib/business-truth/command-kernel";
import type {
  FinancialMovementFact,
  InventoryMovementFact,
  InventoryReservationFact,
} from "@/lib/business-truth/contracts";
import { businessPrincipalFromTrustedActor } from "@/lib/business-truth/principal";
import type { ServiceContext } from "@/lib/data/service-base";
import { assertTrustedAction } from "@/lib/identity/authorization";
import type { TrustedActorContext } from "@/lib/identity/trusted-actor";
import { assertNonDemoCourierIdentity } from "@/lib/integrations/delivery";
import {
  DELIVERY_PROVIDERS,
  type DeliveryProvider,
} from "@/lib/integrations/delivery/types";
import type { ShopContext } from "@/lib/shops/context";
import {
  ConflictError,
  NotFoundError,
  SahelFlowError,
  ValidationError,
} from "@/types/errors";

type DirectDeliveryContext = ServiceContext & { shop: ShopContext };

const HTTPS_URL = z
  .string()
  .trim()
  .url()
  .max(2000)
  .refine((value) => {
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  }, "labelUrl must use https");

export const recordDirectDeliverySchema = z
  .object({
    orderId: z.string().trim().min(1).max(128),
    expectedVersion: z.number().int().positive().safe(),
    provider: z.enum(DELIVERY_PROVIDERS),
    trackingNumber: z.string().trim().min(1).max(240),
    labelUrl: HTTPS_URL.nullable().optional(),
    cost: z.number().int().nonnegative().safe().optional(),
    dispatchedAt: z.string().datetime({ offset: true }).optional(),
    markDelivered: z.boolean().optional(),
    idempotencyKey: z.string().trim().min(8).max(200),
    correlationId: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export type RecordDirectDeliveryInput = z.input<typeof recordDirectDeliverySchema>;

export type RecordDirectDeliveryOutcome = Readonly<{
  orderId: string;
  deliveryId: string;
  provider: DeliveryProvider;
  trackingNumber: string;
  status: "shipped" | "delivered";
  version: number;
  replayed: boolean;
}>;

interface ReservationRow {
  id: string;
  orderItemId: string | null;
  productId: string;
  productVariantId: string | null;
  quantity: number | bigint;
  state: string;
}

interface StoredDirectDeliveryCommandRow {
  commandType: string;
  aggregateType: string;
  aggregateId: string;
  expectedVersion: number | bigint;
}

function safeInteger(value: number | bigint, field: string): number {
  const output = Number(value);
  if (!Number.isSafeInteger(output)) {
    throw new ConflictError(`${field} is outside the supported integer range`);
  }
  return output;
}

async function readActiveReservations(
  tx: BusinessTransaction,
  orderId: string,
): Promise<ReservationRow[]> {
  return tx.$queryRaw<ReservationRow[]>`
    SELECT "id", "orderItemId", "productId", "productVariantId", "quantity", "state"
    FROM "InventoryReservation"
    WHERE "orderId" = ${orderId}
      AND "state" = 'active'
    ORDER BY "orderItemId" ASC, "id" ASC
  `;
}

function assertReservationsMatchItems(
  rows: readonly ReservationRow[],
  items: readonly {
    id: string;
    productId: string | null;
    productVariantId: string | null;
    quantity: number;
  }[],
): void {
  if (rows.length !== items.length) {
    throw new ConflictError(
      `Direct delivery inventory authority requires ${items.length} active reservations, found ${rows.length}`,
    );
  }
  const byItem = new Map(rows.map((row) => [row.orderItemId, row]));
  if (byItem.size !== rows.length) {
    throw new ConflictError("Direct delivery inventory authority contains duplicate reservations");
  }
  for (const item of items) {
    if (!item.productId) {
      throw new ValidationError(
        `Order item '${item.id}' has no product identity`,
        "items.productId",
      );
    }
    const reservation = byItem.get(item.id);
    if (
      !reservation ||
      reservation.productId !== item.productId ||
      reservation.productVariantId !== item.productVariantId ||
      safeInteger(reservation.quantity, "reservation quantity") !== item.quantity ||
      reservation.state !== "active"
    ) {
      throw new ConflictError(
        `Reservation authority does not match order item '${item.id}'`,
      );
    }
  }
}

async function directDeliveryAggregate(
  context: DirectDeliveryContext,
  data: z.infer<typeof recordDirectDeliverySchema>,
): Promise<{ id: string; expectedVersion: number }> {
  const generationId = `${data.orderId}:${data.expectedVersion}`;
  const stored = await context.prisma.$queryRaw<StoredDirectDeliveryCommandRow[]>`
    SELECT "commandType", "aggregateType", "aggregateId", "expectedVersion"
    FROM "BusinessCommand"
    WHERE "idempotencyKey" = ${data.idempotencyKey}
    LIMIT 1
  `;
  const replay = stored[0];
  if (
    replay?.commandType === "delivery.record_direct.v1" &&
    replay.aggregateType === "canonical-direct-delivery" &&
    (replay.aggregateId === data.orderId || replay.aggregateId === generationId)
  ) {
    return {
      id: replay.aggregateId,
      expectedVersion: safeInteger(
        replay.expectedVersion,
        "stored direct delivery aggregate version",
      ),
    };
  }
  return { id: generationId, expectedVersion: 0 };
}

/**
 * Canonical single-step reconciliation for a shipment already booked directly
 * with a carrier (e.g., from an owner phone operating in Autonomous Mode while
 * the PC was offline). Atomically records the Delivery, consumes active stock
 * reservations (or decrements on-hand stock for legacy unreserved orders),
 * writes the `cod_receivable_created` FinancialMovement, increments Order.version
 * under optimistic locking, and protects retries with durable idempotency.
 */
export async function recordDirectDeliveryForActor(
  context: DirectDeliveryContext,
  actorContext: TrustedActorContext,
  input: RecordDirectDeliveryInput,
): Promise<RecordDirectDeliveryOutcome> {
  assertTrustedAction(actorContext, "deliveries.manage", {
    shopId: context.shop.shopId,
  });
  assertTrustedAction(actorContext, "orders.update", {
    shopId: context.shop.shopId,
  });
  const data = recordDirectDeliverySchema.parse(input);
  assertNonDemoCourierIdentity("order", data.orderId);

  const aggregate = await directDeliveryAggregate(context, data);
  const principalContext = {
    ...context,
    businessPrincipal: businessPrincipalFromTrustedActor(actorContext),
  };

  const command = await executeBusinessCommand(
    principalContext,
    {
      idempotencyKey: data.idempotencyKey,
      commandType: "delivery.record_direct.v1",
      aggregate: {
        type: "canonical-direct-delivery",
        id: aggregate.id,
        expectedVersion: aggregate.expectedVersion,
      },
      actor: principalContext.businessPrincipal.auditActor,
      correlationId: data.correlationId ?? data.idempotencyKey,
      payload: {
        orderId: data.orderId,
        expectedVersion: data.expectedVersion,
        provider: data.provider,
        trackingNumber: data.trackingNumber,
        labelUrl: data.labelUrl ?? null,
        cost: data.cost ?? null,
        dispatchedAt: data.dispatchedAt ?? null,
        markDelivered: Boolean(data.markDelivered),
      },
    },
    async ({ tx, commandId, principal }) => {
      const order = await tx.order.findFirst({
        where: { id: data.orderId, deletedAt: null },
        include: {
          items: {
            select: {
              id: true,
              productId: true,
              productVariantId: true,
              quantity: true,
            },
          },
          delivery: true,
        },
      });
      if (!order) {
        throw new NotFoundError("Order", data.orderId);
      }
      if (order.version !== data.expectedVersion) {
        throw new SahelFlowError(
          "Order changed on this computer",
          "ORDER_CHANGED",
          409,
        );
      }
      if (order.delivery && !order.delivery.deletedAt) {
        throw new ConflictError(
          "Order already has a delivery record; reconcile it instead of creating a duplicate",
        );
      }
      if (order.status !== "confirmed") {
        throw new ConflictError(
          `Direct delivery reconciliation requires a confirmed order; current status is ${order.status}`,
        );
      }
      if (
        order.deliveryState !== null &&
        order.deliveryState !== "not_created"
      ) {
        throw new ConflictError(
          `Direct delivery reconciliation requires deliveryState 'not_created'; current state is ${order.deliveryState}`,
        );
      }

      const occurredAt = data.dispatchedAt ? new Date(data.dispatchedAt) : new Date();
      if (!Number.isFinite(occurredAt.getTime())) {
        throw new ValidationError("dispatchedAt is invalid", "dispatchedAt");
      }

      const activeReservations = await readActiveReservations(tx, order.id);
      const reservations: InventoryReservationFact[] = [];
      const inventoryMovements: InventoryMovementFact[] = [];

      if (activeReservations.length > 0) {
        assertReservationsMatchItems(activeReservations, order.items);
        for (const reservation of activeReservations) {
          reservations.push({ operation: "consume", id: reservation.id });
          inventoryMovements.push({
            movementKey: `${commandId}:direct-dispatch:${reservation.id}`,
            movementType: "shipment_dispatched",
            orderId: order.id,
            orderItemId: reservation.orderItemId ?? undefined,
            reservationId: reservation.id,
            productId: reservation.productId,
            productVariantId: reservation.productVariantId ?? undefined,
            quantity: safeInteger(reservation.quantity, "reservation quantity"),
            fromPosition: "reserved",
            toPosition: "outbound",
            reason: `Direct courier dispatch (${data.provider} ${data.trackingNumber}) consumed reservation for order ${order.id}`,
            occurredAt,
          });
        }
      } else {
        // Legacy/unreserved confirmed order: decrement on-hand stock atomically.
        for (const item of order.items) {
          if (!item.productId) continue;
          const prodUpdated = await tx.product.updateMany({
            where: {
              id: item.productId,
              deletedAt: null,
              stock: { gte: item.quantity },
            },
            data: { stock: { decrement: item.quantity } },
          });
          if (prodUpdated.count !== 1) {
            throw new ConflictError(
              `Insufficient stock for product '${item.productId}' during direct delivery reconciliation`,
            );
          }
          if (item.productVariantId) {
            const varUpdated = await tx.productVariant.updateMany({
              where: {
                id: item.productVariantId,
                stock: { gte: item.quantity },
              },
              data: { stock: { decrement: item.quantity } },
            });
            if (varUpdated.count !== 1) {
              throw new ConflictError(
                `Insufficient variant stock for '${item.productVariantId}' during direct delivery reconciliation`,
              );
            }
          }
          inventoryMovements.push({
            movementKey: `${commandId}:direct-dispatch:item:${item.id}`,
            movementType: "shipment_dispatched",
            orderId: order.id,
            orderItemId: item.id,
            productId: item.productId,
            productVariantId: item.productVariantId ?? undefined,
            quantity: item.quantity,
            fromPosition: "available",
            toPosition: "outbound",
            reason: `Direct courier dispatch (${data.provider} ${data.trackingNumber}) consumed on-hand stock for order ${order.id}`,
            occurredAt,
          });
        }
      }

      const markDelivered = Boolean(data.markDelivered);
      const nextStatus: "shipped" | "delivered" = markDelivered
        ? "delivered"
        : "shipped";
      const deliveryStatus = markDelivered ? "delivered" : "in_transit";
      const fulfillmentState = markDelivered ? "closed" : "shipped";
      const deliveryState = markDelivered ? "delivered" : "in_transit";
      const inventoryState = markDelivered ? "settled" : "outbound";

      if (markDelivered && (!Number.isSafeInteger(order.totalPrice) || order.totalPrice <= 0)) {
        throw new ValidationError(
          "Delivered COD order requires a positive integer DZD receivable",
          "order.totalPrice",
        );
      }

      const delivery = await tx.delivery.create({
        data: {
          orderId: order.id,
          provider: data.provider,
          trackingNumber: data.trackingNumber,
          labelUrl: data.labelUrl ?? null,
          cost: data.cost ?? null,
          status: deliveryStatus,
        },
      });

      const financialMovements: FinancialMovementFact[] = [];
      let codState: "receivable" | "not_expected" = "not_expected";
      if (Number.isSafeInteger(order.totalPrice) && order.totalPrice > 0) {
        codState = "receivable";
        financialMovements.push({
          movementKey: `${commandId}:cod-receivable`,
          movementType: "cod_receivable_created",
          orderId: order.id,
          amount: order.totalPrice,
          currency: "DZD",
          counterparty: data.provider,
          reference: data.trackingNumber,
          reason: `Direct carrier dispatch (${data.provider} ${data.trackingNumber}) recorded COD receivable for order ${order.id}`,
          occurredAt,
        });
      }

      if (markDelivered) {
        const customerUpdated = await tx.customer.updateMany({
          where: { id: order.customerId, deletedAt: null },
          data: {
            orderCount: { increment: 1 },
            totalSpent: { increment: order.totalPrice },
          },
        });
        if (customerUpdated.count !== 1) {
          throw new ConflictError("Customer authority is missing for delivered order");
        }
      }

      const nextVersion = order.version + 1;
      const updated = await tx.order.updateMany({
        where: {
          id: order.id,
          version: data.expectedVersion,
          status: "confirmed",
          deletedAt: null,
        },
        data: {
          status: nextStatus,
          version: nextVersion,
          fulfillmentState,
          deliveryState,
          inventoryState,
          codState,
          shippedAt: occurredAt,
          ...(markDelivered ? { deliveredAt: occurredAt } : {}),
          codCollected: false,
          codCollectedAt: null,
          codRemitted: false,
          codRemittedAt: null,
          codRemittanceRef: null,
        },
      });
      if (updated.count !== 1) {
        throw new SahelFlowError(
          "Order changed on this computer",
          "ORDER_CHANGED",
          409,
        );
      }

      await tx.orderChange.create({
        data: {
          orderId: order.id,
          status: nextStatus,
          actionType: markDelivered ? "deliver" : "ship",
          actor: principal.auditActor,
          payload: JSON.stringify({
            action: "record_direct",
            provider: data.provider,
            trackingNumber: data.trackingNumber,
            deliveryId: delivery.id,
            fromStatus: order.status,
            toStatus: nextStatus,
            fulfillmentState,
            deliveryState,
            inventoryState,
            codState,
            orderVersion: nextVersion,
            commandId,
            authority: "canonical-direct-delivery-v1",
          }),
        },
      });

      return {
        result: {
          orderId: order.id,
          deliveryId: delivery.id,
          provider: data.provider,
          trackingNumber: data.trackingNumber,
          status: nextStatus,
          version: nextVersion,
        },
        audit: {
          action: "delivery.record_direct",
          entity: "order",
          entityId: order.id,
          before: {
            status: order.status,
            version: order.version,
            deliveryState: order.deliveryState,
            inventoryState: order.inventoryState,
            codState: order.codState,
          },
          after: {
            status: nextStatus,
            version: nextVersion,
            deliveryId: delivery.id,
            provider: data.provider,
            trackingNumber: data.trackingNumber,
            deliveryState,
            inventoryState,
            codState,
          },
        },
        events: [
          {
            key: `${commandId}:direct-delivery-recorded`,
            type: "delivery.direct_recorded",
            payload: {
              orderId: order.id,
              deliveryId: delivery.id,
              provider: data.provider,
              trackingNumber: data.trackingNumber,
              status: nextStatus,
              version: nextVersion,
            },
            occurredAt,
          },
        ],
        reservations,
        inventoryMovements,
        financialMovements,
        projectionInvalidations: ["dashboard", "orders", "deliveries"],
      };
    },
  );

  return Object.freeze({
    ...command.result,
    replayed: command.replayed,
  });
}
