import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

import {
  executeBusinessCommand,
  type BusinessTransaction,
} from "@/lib/business-truth/command-kernel";
import { getBusinessEnvelopeKey } from "@/lib/business-truth/envelope-key";
import { openBusinessPayloadWithKey } from "@/lib/business-truth/payload-codec";
import type {
  BusinessCommandResult,
  FinancialMovementFact,
  InventoryMovementFact,
  InventoryReservationFact,
  OutboxIntentFact,
} from "@/lib/business-truth/contracts";
import {
  providerBusinessPrincipal,
  systemBusinessPrincipal,
  type BusinessPrincipalContext,
} from "@/lib/business-truth/principal";
import type { ServiceContext } from "@/lib/data/service-base";
import {
  assertNonDemoCourierIdentity,
  getDeliveryAdapter,
  loadDeliveryCredentials,
} from "@/lib/integrations/delivery";
import {
  DELIVERY_PROVIDERS,
  normalizeDeliveryProvider,
  type DeliveryCredentials,
  type DeliveryProvider,
  type DeliveryStatus,
  type ShipmentRequest,
  type ShipmentResult,
  type TrackingEvent,
  type TrackingInfo,
} from "@/lib/integrations/delivery/types";
import { isCanonicalOrderAuthority } from "@/lib/orders/manual-order-authority";
import { assertProviderCapability } from "@/lib/integrations/delivery/provider-capability";
import { executeCanonicalOrderRecovery } from "@/lib/orders/canonical-order-recovery";
import {
  resolveWilayaCodeByName,
  shouldTriggerCapiPurchase,
} from "@/lib/meta/capi-conversion";
import { fireCapiStageForOrder } from "@/lib/meta/capi-triggers";
import {
  ConflictError,
  NotFoundError,
  SahelFlowError,
  ValidationError,
} from "@/types/errors";

/**
 * Internal courier effect and tracking runtime.
 *
 * This module is not a seller/API entry point. Booking commands and manual
 * reconciliation are owned by the public canonical-courier facade and booking
 * authority. Only receipt-safe effect draining, position projection and
 * canonical tracking ingestion remain here.
 */
export const COURIER_BOOKING_EFFECT_TYPE = "courier.shipment.create.v1";
const MAX_BOOKING_ATTEMPTS = 5;
const LEASE_MS = 120_000;
const RETRY_DELAYS_MS = [15_000, 60_000, 300_000, 1_800_000] as const;

const providerSchema = z.enum(DELIVERY_PROVIDERS);
const storedBookingProviderSchema = z.union([
  providerSchema,
  z.literal("noest"),
]);
const bookingPayloadSchema = z.object({
  deliveryId: z.string().trim().min(1),
  orderId: z.string().trim().min(1),
  provider: storedBookingProviderSchema,
  request: z.object({
    orderId: z.string(),
    orderNumber: z.string(),
    customer: z.object({
      name: z.string(),
      phone: z.string(),
      wilaya: z.string(),
      commune: z.string(),
      address: z.string(),
    }),
    items: z.array(
      z.object({
        name: z.string(),
        quantity: z.number().int().positive(),
        unitPrice: z.number().int().nonnegative(),
      }),
    ),
    totalPrice: z.number().int().positive(),
    weight: z.number().positive(),
    notes: z.string().optional(),
    isExchange: z.boolean().optional(),
    deliveryFee: z.number().int().nonnegative().optional(),
    stopDeskId: z.string().trim().min(1).max(120).optional(),
    fromWilaya: z.string().trim().min(1).max(120).optional(),
  }),
});

type BookingPayload = Omit<
  z.infer<typeof bookingPayloadSchema>,
  "provider"
> & {
  /** Canonical adapter/capability identity used for every new provider effect. */
  provider: DeliveryProvider;
  /** Immutable identity that was persisted with the delivery/outbox request. */
  storedProvider: string;
};

const trackingEventSchema = z.object({
  deliveryId: z.string().trim().min(1),
  provider: providerSchema,
  providerEventId: z.string().trim().min(1).max(240),
  status: z.enum([
    "pending",
    "created",
    "picked_up",
    "in_transit",
    "at_hub",
    "out_for_delivery",
    "delivered",
  ]),
  occurredAt: z.coerce.date(),
  reasonCode: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9._-]*$/i)
    .transform((value) => value.toLowerCase()),
  expectedVersion: z.number().int().positive().safe(),
  idempotencyKey: z.string().trim().min(8).max(240),
  correlationId: z.string().trim().min(1).max(240).optional(),
});

interface ReservationRow {
  id: string;
  orderItemId: string | null;
  productId: string;
  productVariantId: string | null;
  quantity: number | bigint;
  state: string;
}

interface BookingOutboxRow {
  id: string;
  effectKey: string;
  commandId: string;
  effectType: string;
  payloadJson: string;
  status: string;
  attemptCount: number;
  nextAttemptAt: Date | null;
  lockedAt: Date | null;
  leaseToken: string | null;
  effectStartedAt: Date | null;
  lastErrorCode: string | null;
  outcomeState: string;
  receiptJson: string | null;
}

export interface CourierBookingResult {
  readonly [key: string]: unknown;
  orderId: string;
  orderNumber: string;
  orderVersion: number;
  deliveryId: string;
  provider: DeliveryProvider;
  bookingState: string;
  effectKey: string;
}

export interface CourierPosition {
  orderId: string;
  orderVersion: number;
  orderStatus: string;
  fulfillmentState: string | null;
  deliveryState: string | null;
  inventoryState: string | null;
  codState: string | null;
  delivery: null | {
    id: string;
    provider: string;
    trackingNumber: string | null;
    labelUrl: string | null;
    cost: number | null;
    status: string;
    estimatedDelivery: string | null;
  };
  effect: null | {
    effectKey: string;
    state: string;
    attemptCount: number;
    nextAttemptAt: string | null;
    errorCode: string | null;
    requiresReconciliation: boolean;
  };
  availableActions: Array<
    "book" | "sync" | "reconcile_created" | "reconcile_not_created"
  >;
}

function safeInteger(value: number | bigint, field: string): number {
  const output = Number(value);
  if (!Number.isSafeInteger(output)) {
    throw new ConflictError(`${field} is outside the supported integer range`);
  }
  return output;
}

function retryAt(attemptCount: number, now = new Date()): Date {
  const delay =
    RETRY_DELAYS_MS[Math.min(attemptCount - 1, RETRY_DELAYS_MS.length - 1)] ??
    1_800_000;
  return new Date(now.getTime() + delay);
}

function stableEventId(
  provider: string,
  trackingNumber: string,
  event: Pick<TrackingEvent, "status" | "timestamp" | "location" | "details">,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        provider,
        trackingNumber,
        status: event.status,
        timestamp: event.timestamp,
        location: event.location ?? null,
        details: event.details,
      }),
    )
    .digest("hex");
}

function canonicalDeliveryState(status: DeliveryStatus): string {
  switch (status) {
    case "pending":
    case "created":
      return "pending";
    case "picked_up":
      return "picked_up";
    case "out_for_delivery":
      return "out_for_delivery";
    case "delivered":
      return "delivered";
    case "failed":
      return "failed";
    case "refused":
      return "refused";
    case "returned":
      return "return_in_transit";
    case "at_hub":
    case "in_transit":
      return "in_transit";
  }
}

const DELIVERY_RANK: Readonly<Record<string, number>> = {
  booking_queued: -2,
  booking_retrying: -2,
  reconciliation_required: -1,
  pending: 0,
  created: 0,
  picked_up: 1,
  in_transit: 2,
  at_hub: 2,
  out_for_delivery: 3,
  delivered: 4,
};

async function reservationRows(
  tx: BusinessTransaction,
  orderId: string,
  state: "active" | "consumed",
): Promise<ReservationRow[]> {
  return tx.$queryRaw<ReservationRow[]>`
    SELECT "id", "orderItemId", "productId", "productVariantId", "quantity", "state"
    FROM "InventoryReservation"
    WHERE "orderId" = ${orderId}
      AND "state" = ${state}
    ORDER BY "orderItemId" ASC, "id" ASC
  `;
}

function assertReservations(
  rows: readonly ReservationRow[],
  items: readonly {
    id: string;
    productId: string | null;
    productVariantId: string | null;
    quantity: number;
  }[],
  expectedState: "active" | "consumed",
): void {
  if (rows.length !== items.length) {
    throw new ConflictError(
      `Courier inventory authority requires ${items.length} ${expectedState} reservations, found ${rows.length}`,
    );
  }
  const byItem = new Map(rows.map((row) => [row.orderItemId, row]));
  if (byItem.size !== rows.length) {
    throw new ConflictError(
      "Courier inventory authority contains duplicate reservations",
    );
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
      safeInteger(reservation.quantity, "reservation quantity") !==
        item.quantity ||
      reservation.state !== expectedState
    ) {
      throw new ConflictError(
        `Reservation authority does not match order item '${item.id}'`,
      );
    }
  }
}

function movement(
  commandId: string,
  orderId: string,
  reservation: ReservationRow,
  occurredAt: Date,
): InventoryMovementFact {
  return {
    movementKey: `${commandId}:courier-pickup:${reservation.id}`,
    movementType: "courier_pickup_dispatched",
    orderId,
    orderItemId: reservation.orderItemId ?? undefined,
    reservationId: reservation.id,
    productId: reservation.productId,
    productVariantId: reservation.productVariantId ?? undefined,
    quantity: safeInteger(reservation.quantity, "reservation quantity"),
    fromPosition: "reserved",
    toPosition: "outbound",
    reason: `Courier pickup moved canonical order ${orderId} to outbound inventory`,
    occurredAt,
  };
}

async function latestBookingOutbox(
  context: ServiceContext,
  deliveryId: string,
): Promise<BookingOutboxRow | null> {
  const request = await context.prisma.canonicalDeliveryEvent.findFirst({
    where: { deliveryId, eventType: "courier_booking_requested" },
    orderBy: { createdAt: "desc" },
    select: { createdByCommandId: true },
  });
  if (!request) return null;
  const row = await context.prisma.outboxIntent.findFirst({
    where: {
      commandId: request.createdByCommandId,
      effectType: COURIER_BOOKING_EFFECT_TYPE,
    },
  });
  return row as BookingOutboxRow | null;
}

async function openBookingPayload(
  context: ServiceContext,
  row: BookingOutboxRow,
): Promise<BookingPayload> {
  const envelopeKey = await getBusinessEnvelopeKey(context);
  const payload = bookingPayloadSchema.parse(
    openBusinessPayloadWithKey(
      row.payloadJson,
      {
        kind: "outbox-intent",
        recordKey: row.effectKey,
        recordType: row.effectType,
        commandId: row.commandId,
      },
      envelopeKey,
    ),
  );
  const provider = normalizeDeliveryProvider(payload.provider);
  if (!provider) {
    throw new ValidationError(
      "Queued courier provider is no longer supported",
      "provider",
    );
  }
  return {
    ...payload,
    provider,
    storedProvider: payload.provider,
  };
}

async function recoverExpiredBookingLeases(
  context: ServiceContext,
): Promise<void> {
  const cutoff = new Date(Date.now() - LEASE_MS);
  const expired = (await context.prisma.outboxIntent.findMany({
    where: {
      effectType: COURIER_BOOKING_EFFECT_TYPE,
      status: "processing",
      lockedAt: { lte: cutoff },
    },
    take: 20,
  })) as BookingOutboxRow[];

  for (const row of expired) {
    if (!row.effectStartedAt) {
      await context.prisma.$transaction(async (tx) => {
        const recovered = await tx.outboxIntent.updateMany({
          where: {
            id: row.id,
            status: "processing",
            leaseToken: row.leaseToken,
            effectStartedAt: null,
          },
          data: {
            status: "retrying",
            attemptCount: { decrement: 1 },
            nextAttemptAt: new Date(),
            lockedAt: null,
            leaseToken: null,
            lastErrorCode: "COURIER_LEASE_RECOVERED_BEFORE_EFFECT",
            outcomeState: "none",
          },
        });
        if (recovered.count !== 1) return;
        await tx.auditLog.create({
          data: {
            action: "courier.booking.lease_recovered_before_effect",
            entity: "outbox-intent",
            entityId: row.id,
            actor: "system:courier-booking",
            metadata: JSON.stringify({ effectKey: row.effectKey }),
          },
        });
      });
      continue;
    }

    const payload = await openBookingPayload(context, row).catch(() => null);
    await context.prisma.$transaction(async (tx) => {
      const marked = await tx.outboxIntent.updateMany({
        where: {
          id: row.id,
          status: "processing",
          leaseToken: row.leaseToken,
        },
        data: {
          status: "failed",
          outcomeState: "ambiguous",
          lastErrorCode: "COURIER_EFFECT_LEASE_EXPIRED_AFTER_START",
          nextAttemptAt: null,
          lockedAt: null,
          leaseToken: null,
        },
      });
      if (marked.count !== 1) return;
      if (payload) {
        await tx.delivery.updateMany({
          where: {
            id: payload.deliveryId,
            trackingNumber: null,
            deletedAt: null,
          },
          data: { status: "reconciliation_required" },
        });
      }
      await tx.auditLog.create({
        data: {
          action: "courier.booking.outcome_ambiguous",
          entity: "outbox-intent",
          entityId: row.id,
          actor: "system:courier-booking",
          metadata: JSON.stringify({ effectKey: row.effectKey }),
        },
      });
    });
  }
}

async function claimBookingEffect(
  context: ServiceContext,
): Promise<BookingOutboxRow | null> {
  await recoverExpiredBookingLeases(context);
  const now = new Date();
  const candidate = (await context.prisma.outboxIntent.findFirst({
    where: {
      effectType: COURIER_BOOKING_EFFECT_TYPE,
      status: { in: ["queued", "retrying"] },
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
    },
    orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }],
  })) as BookingOutboxRow | null;
  if (!candidate) return null;

  const leaseToken = randomUUID();
  const claimed = await context.prisma.outboxIntent.updateMany({
    where: {
      id: candidate.id,
      status: { in: ["queued", "retrying"] },
      attemptCount: candidate.attemptCount,
    },
    data: {
      status: "processing",
      attemptCount: { increment: 1 },
      lockedAt: now,
      leaseToken,
      effectStartedAt: null,
      lastErrorCode: null,
      outcomeState: "none",
    },
  });
  if (claimed.count !== 1) return null;
  return (await context.prisma.outboxIntent.findUnique({
    where: { id: candidate.id },
  })) as BookingOutboxRow | null;
}

async function knownBookingFailure(
  context: ServiceContext,
  row: BookingOutboxRow,
  payload: BookingPayload,
  errorCode: string,
): Promise<void> {
  const exhausted = row.attemptCount >= MAX_BOOKING_ATTEMPTS;
  await context.prisma.$transaction(async (tx) => {
    const updated = await tx.outboxIntent.updateMany({
      where: {
        id: row.id,
        status: "processing",
        leaseToken: row.leaseToken,
      },
      data: exhausted
        ? {
            status: "dead_letter",
            outcomeState: "known_failure",
            lastErrorCode: errorCode,
            nextAttemptAt: null,
            lockedAt: null,
            leaseToken: null,
            deadLetteredAt: new Date(),
          }
        : {
            status: "retrying",
            outcomeState: "known_failure",
            lastErrorCode: errorCode,
            nextAttemptAt: retryAt(row.attemptCount),
            lockedAt: null,
            leaseToken: null,
            effectStartedAt: null,
          },
    });
    if (updated.count !== 1) return;
    await tx.delivery.updateMany({
      where: { id: payload.deliveryId, trackingNumber: null, deletedAt: null },
      data: { status: exhausted ? "booking_failed" : "booking_retrying" },
    });
  });
}

async function ambiguousBookingFailure(
  context: ServiceContext,
  row: BookingOutboxRow,
  payload: BookingPayload,
  errorCode: string,
): Promise<void> {
  await context.prisma.$transaction(async (tx) => {
    const updated = await tx.outboxIntent.updateMany({
      where: {
        id: row.id,
        status: "processing",
        leaseToken: row.leaseToken,
      },
      data: {
        status: "failed",
        outcomeState: "ambiguous",
        lastErrorCode: errorCode,
        nextAttemptAt: null,
        lockedAt: null,
        leaseToken: null,
      },
    });
    if (updated.count !== 1) return;
    await tx.delivery.updateMany({
      where: { id: payload.deliveryId, trackingNumber: null, deletedAt: null },
      data: { status: "reconciliation_required" },
    });
  });
}

async function commitBookingReceipt(
  context: ServiceContext,
  row: BookingOutboxRow,
  payload: BookingPayload,
  receipt: ShipmentResult,
): Promise<void> {
  const trackingNumber = receipt.trackingId.trim();
  if (!trackingNumber) {
    await knownBookingFailure(
      context,
      row,
      payload,
      "COURIER_MISSING_TRACKING_RECEIPT",
    );
    return;
  }
  const principalContext: BusinessPrincipalContext = {
    ...context,
    businessPrincipal: systemBusinessPrincipal("reconciliation"),
  };
  await executeBusinessCommand(
    principalContext,
    {
      idempotencyKey: `courier-receipt:${row.effectKey}`,
      commandType: "courier.booking.receipt.v1",
      aggregate: {
        type: "courier-booking-receipt",
        id: payload.deliveryId,
        expectedVersion: 0,
      },
      actor: "system",
      correlationId: row.effectKey,
      payload: {
        effectKey: row.effectKey,
        deliveryId: payload.deliveryId,
        provider: payload.provider,
        trackingNumber,
      },
    },
    async ({ tx, commandId, principal }) => {
      const delivery = await tx.delivery.findFirst({
        where: {
          id: payload.deliveryId,
          orderId: payload.orderId,
          deletedAt: null,
        },
      });
      if (!delivery) throw new NotFoundError("Delivery", payload.deliveryId);
      if (
        delivery.trackingNumber &&
        delivery.trackingNumber !== trackingNumber
      ) {
        throw new ConflictError(
          "Provider receipt conflicts with the stored tracking identity",
        );
      }

      const deliveryUpdated = await tx.delivery.updateMany({
        where: {
          id: delivery.id,
          provider: payload.storedProvider,
          trackingNumber: delivery.trackingNumber,
          deletedAt: null,
        },
        data: {
          trackingNumber,
          labelUrl: receipt.labelUrl ?? null,
          cost: receipt.cost,
          estimatedDelivery: receipt.estimatedDelivery
            ? new Date(receipt.estimatedDelivery)
            : null,
          status: "created",
        },
      });
      if (deliveryUpdated.count !== 1)
        throw new ConflictError("Delivery changed before receipt commit");

      const outboxUpdated = await tx.outboxIntent.updateMany({
        where: {
          id: row.id,
          effectKey: row.effectKey,
          status: "processing",
          leaseToken: row.leaseToken,
        },
        data: {
          status: "succeeded",
          outcomeState: "known_success",
          receiptJson: JSON.stringify({
            trackingNumber,
            provider: payload.provider,
            labelRecorded: Boolean(receipt.labelUrl),
            cost: receipt.cost,
          }),
          succeededAt: new Date(),
          nextAttemptAt: null,
          lockedAt: null,
          leaseToken: null,
          lastErrorCode: null,
        },
      });
      if (outboxUpdated.count !== 1)
        throw new ConflictError(
          "Courier outbox lease changed before receipt commit",
        );

      await tx.canonicalDeliveryEvent.create({
        data: {
          id: randomUUID(),
          eventKey: `${commandId}:booking-receipt`,
          orderId: payload.orderId,
          deliveryId: payload.deliveryId,
          eventType: "courier_booking_created",
          provider: payload.provider,
          providerEventId: `booking:${trackingNumber}`,
          reasonCode: "provider_booking_receipt",
          occurredAt: new Date(),
          createdByCommandId: commandId,
        },
      });

      const result = {
        deliveryId: payload.deliveryId,
        orderId: payload.orderId,
        provider: payload.provider,
        trackingNumber,
        bookingState: "created",
      };
      return {
        result,
        audit: {
          action: "courier.booking.receipt.v1",
          entity: "delivery",
          entityId: payload.deliveryId,
          before: {
            status: delivery.status,
            trackingNumber: delivery.trackingNumber,
          },
          after: result,
          metadata: { principal: principal.auditActor },
        },
        events: [
          {
            key: `${commandId}:event`,
            type: "courier.booking.receipt.v1",
            payload: result,
          },
        ],
        projectionInvalidations: [
          "deliveries:list",
          `deliveries:${payload.deliveryId}`,
          `orders:${payload.orderId}`,
        ],
      };
    },
  );
}

export type CourierBookingSender = (
  provider: DeliveryProvider,
  request: ShipmentRequest,
) => Promise<ShipmentResult>;

async function defaultBookingSender(
  context: ServiceContext,
  provider: DeliveryProvider,
  request: ShipmentRequest,
): Promise<ShipmentResult> {
  await assertProviderCapability(context, provider, "booking");
  const adapter = getDeliveryAdapter(provider);
  const credentials = await loadDeliveryCredentials(context, provider);
  return adapter.createShipment(request, credentials);
}

export async function drainDueCourierBookings(
  context: ServiceContext,
  limit = 10,
  sender?: CourierBookingSender,
): Promise<number> {
  let processed = 0;
  while (processed < limit) {
    const row = await claimBookingEffect(context);
    if (!row) break;
    const payload = await openBookingPayload(context, row);

    const started = await context.prisma.outboxIntent.updateMany({
      where: {
        id: row.id,
        status: "processing",
        leaseToken: row.leaseToken,
        effectStartedAt: null,
      },
      data: { effectStartedAt: new Date() },
    });
    if (started.count !== 1) continue;

    try {
      const receipt = sender
        ? await sender(payload.provider, payload.request)
        : await defaultBookingSender(
            context,
            payload.provider,
            payload.request,
          );
      if (!receipt.success) {
        await knownBookingFailure(
          context,
          row,
          payload,
          "COURIER_PROVIDER_REJECTED_BOOKING",
        );
      } else {
        await commitBookingReceipt(context, row, payload, receipt);
      }
    } catch (error) {
      await ambiguousBookingFailure(
        context,
        row,
        payload,
        error instanceof SahelFlowError
          ? error.code
          : "COURIER_PROVIDER_OUTCOME_AMBIGUOUS",
      );
    }
    processed += 1;
  }
  return processed;
}

export async function getCanonicalCourierPosition(
  context: ServiceContext,
  orderId: string,
): Promise<CourierPosition> {
  const order = await context.prisma.order.findFirst({
    where: { id: orderId, deletedAt: null },
    include: { delivery: true },
  });
  if (!order) throw new NotFoundError("Order", orderId);
  if (!isCanonicalOrderAuthority(order.source, order.sourceMetadata)) {
    throw new ValidationError(
      "Courier position requires canonical order authority",
      "order.authority",
    );
  }
  const delivery = order.delivery;
  const outbox = delivery
    ? await latestBookingOutbox(context, delivery.id)
    : null;
  const requiresReconciliation =
    delivery?.status === "reconciliation_required" ||
    outbox?.outcomeState === "ambiguous";
  const availableActions: CourierPosition["availableActions"] = [];
  if (
    order.status === "confirmed" &&
    order.fulfillmentState === "ready" &&
    order.inventoryState === "reserved" &&
    order.deliveryState === "not_created" &&
    (!delivery || ["booking_failed", "not_created"].includes(delivery.status))
  ) {
    availableActions.push("book");
  }
  if (
    delivery?.trackingNumber &&
    [
      "created",
      "picked_up",
      "in_transit",
      "at_hub",
      "out_for_delivery",
    ].includes(delivery.status)
  ) {
    availableActions.push("sync");
  }
  if (requiresReconciliation) {
    availableActions.push("reconcile_created", "reconcile_not_created");
  }

  return {
    orderId: order.id,
    orderVersion: order.version,
    orderStatus: order.status,
    fulfillmentState: order.fulfillmentState,
    deliveryState: order.deliveryState,
    inventoryState: order.inventoryState,
    codState: order.codState,
    delivery: delivery
      ? {
          id: delivery.id,
          provider: delivery.provider,
          trackingNumber: delivery.trackingNumber,
          labelUrl: delivery.labelUrl,
          cost: delivery.cost,
          status: delivery.status,
          estimatedDelivery: delivery.estimatedDelivery?.toISOString() ?? null,
        }
      : null,
    effect: outbox
      ? {
          effectKey: outbox.effectKey,
          state:
            outbox.status === "failed" && outbox.outcomeState === "ambiguous"
              ? "ambiguous"
              : outbox.status,
          attemptCount: outbox.attemptCount,
          nextAttemptAt: outbox.nextAttemptAt?.toISOString() ?? null,
          errorCode: outbox.lastErrorCode,
          requiresReconciliation,
        }
      : null,
    availableActions,
  };
}

async function ingestCanonicalCourierTrackingEventForStoredProvider(
  context: BusinessPrincipalContext,
  input: unknown,
  storedProvider?: string,
): Promise<BusinessCommandResult<Record<string, unknown>>> {
  const data = trackingEventSchema.parse(input);
  const deliveryProvider = storedProvider ?? data.provider;
  if (normalizeDeliveryProvider(deliveryProvider) !== data.provider) {
    throw new ValidationError(
      "Stored delivery provider does not match canonical tracking authority",
      "delivery.provider",
    );
  }
  const correlationId = data.correlationId ?? randomUUID();

  return executeBusinessCommand(
    context,
    {
      idempotencyKey: data.idempotencyKey,
      commandType: "courier.tracking.ingest.v1",
      aggregate: {
        type: "courier-provider-event",
        id: `${data.provider}:${data.providerEventId}`,
        expectedVersion: 0,
      },
      actor: "provider",
      correlationId,
      payload: data,
    },
    async ({ tx, commandId, principal }) => {
      const delivery = await tx.delivery.findFirst({
        where: {
          id: data.deliveryId,
          provider: deliveryProvider,
          deletedAt: null,
        },
        include: { order: { include: { items: true } } },
      });
      if (!delivery) throw new NotFoundError("Delivery", data.deliveryId);
      const order = delivery.order;
      if (!isCanonicalOrderAuthority(order.source, order.sourceMetadata)) {
        throw new ValidationError(
          "Courier tracking requires canonical order authority",
          "order.authority",
        );
      }
      if (order.version !== data.expectedVersion) {
        throw new ConflictError(
          `Order ${order.id} version conflict: expected ${data.expectedVersion}, current ${order.version}`,
        );
      }

      const incomingRank = DELIVERY_RANK[data.status] ?? 0;
      const currentRank = DELIVERY_RANK[delivery.status] ?? -1;
      const outOfOrder = incomingRank < currentRank;
      const reservations: InventoryReservationFact[] = [];
      const inventoryMovements: InventoryMovementFact[] = [];
      const financialMovements: FinancialMovementFact[] = [];
      let nextVersion = order.version;
      const fromStatus = order.status;
      let orderStatus = order.status;
      let fulfillmentState = order.fulfillmentState;
      let deliveryState = order.deliveryState;
      let inventoryState = order.inventoryState;
      let codState = order.codState;
      let shippedAt = order.shippedAt;
      let deliveredAt = order.deliveredAt;
      let orderChanged = false;

      if (!outOfOrder && incomingRank >= 1) {
        if (
          order.status === "confirmed" &&
          order.fulfillmentState === "ready" &&
          order.inventoryState === "reserved" &&
          order.deliveryState === "pending"
        ) {
          const active = await reservationRows(tx, order.id, "active");
          assertReservations(active, order.items, "active");
          reservations.push(
            ...active.map((reservation) => ({
              operation: "consume" as const,
              id: reservation.id,
            })),
          );
          inventoryMovements.push(
            ...active.map((reservation) =>
              movement(commandId, order.id, reservation, data.occurredAt),
            ),
          );
          orderStatus = "shipped";
          fulfillmentState = "shipped";
          inventoryState = "outbound";
          codState = "not_expected";
          shippedAt = data.occurredAt;
          orderChanged = true;
        } else if (order.status !== "shipped" && order.status !== "delivered") {
          throw new ConflictError(
            `Courier pickup cannot safely advance order from ${order.status}/${order.fulfillmentState}/${order.inventoryState}/${order.deliveryState}`,
          );
        }
        deliveryState = canonicalDeliveryState(data.status);
        if (deliveryState !== order.deliveryState) orderChanged = true;
      }

      if (!outOfOrder && data.status === "delivered") {
        if (orderStatus !== "shipped" || inventoryState !== "outbound") {
          throw new ConflictError(
            "Courier delivery requires shipped outbound inventory authority",
          );
        }
        const active = await reservationRows(tx, order.id, "active");
        if (active.length > 0)
          throw new ConflictError(
            "Delivered courier order retains active reservations",
          );
        const consumed = await reservationRows(tx, order.id, "consumed");
        assertReservations(consumed, order.items, "consumed");
        if (!Number.isSafeInteger(order.totalPrice) || order.totalPrice <= 0) {
          throw new ValidationError(
            "Delivered courier order requires positive integer DZD COD",
            "order.totalPrice",
          );
        }
        const customerUpdated = await tx.customer.updateMany({
          where: { id: order.customerId, deletedAt: null },
          data: {
            orderCount: { increment: 1 },
            totalSpent: { increment: order.totalPrice },
          },
        });
        if (customerUpdated.count !== 1)
          throw new ConflictError(
            "Customer authority is missing for courier delivery",
          );
        orderStatus = "delivered";
        fulfillmentState = "closed";
        deliveryState = "delivered";
        inventoryState = "settled";
        codState = "receivable";
        deliveredAt = data.occurredAt;
        orderChanged = true;
        financialMovements.push({
          movementKey: `${commandId}:cod-receivable`,
          movementType: "cod_receivable_created",
          orderId: order.id,
          amount: order.totalPrice,
          currency: "DZD",
          counterparty: data.provider,
          reference: delivery.trackingNumber ?? undefined,
          reason: `Courier delivery created COD receivable for canonical order ${order.id}`,
          occurredAt: data.occurredAt,
        });
      }

      if (!outOfOrder) {
        const deliveryUpdated = await tx.delivery.updateMany({
          where: {
            id: delivery.id,
            provider: deliveryProvider,
            status: delivery.status,
            deletedAt: null,
          },
          data: { status: data.status },
        });
        if (deliveryUpdated.count !== 1)
          throw new ConflictError("Delivery changed during tracking ingestion");
      }

      if (orderChanged) {
        nextVersion += 1;
        const orderUpdated = await tx.order.updateMany({
          where: {
            id: order.id,
            version: order.version,
            status: order.status,
            deletedAt: null,
          },
          data: {
            version: nextVersion,
            status: orderStatus,
            fulfillmentState,
            deliveryState,
            inventoryState,
            codState,
            shippedAt,
            deliveredAt,
            ...(data.status === "delivered"
              ? {
                  codCollected: false,
                  codCollectedAt: null,
                  codRemitted: false,
                  codRemittedAt: null,
                  codRemittanceRef: null,
                }
              : {}),
          },
        });
        if (orderUpdated.count !== 1)
          throw new ConflictError("Order changed during tracking ingestion");
      }

      await tx.canonicalDeliveryEvent.create({
        data: {
          id: randomUUID(),
          eventKey: `${commandId}:tracking-event`,
          orderId: order.id,
          deliveryId: delivery.id,
          eventType: outOfOrder
            ? "courier_tracking_ignored_out_of_order"
            : `courier_tracking_${data.status}`,
          provider: data.provider,
          providerEventId: data.providerEventId,
          reasonCode: data.reasonCode,
          occurredAt: data.occurredAt,
          createdByCommandId: commandId,
        },
      });

      const result = {
        orderId: order.id,
        orderVersion: nextVersion,
        deliveryId: delivery.id,
        provider: data.provider,
        providerEventId: data.providerEventId,
        providerStatus: data.status,
        orderStatus,
        deliveryState,
        outOfOrder,
      };
      // Canonical lifecycle markers: the automation bridge (7-b P1) consumes
      // these durable kernel events so courier shipped/delivered moments fire
      // seller automations exactly like the manual fulfillment path.
      const lifecycleOutbox: OutboxIntentFact[] = [];
      if (orderChanged && !outOfOrder) {
        if (fromStatus === "confirmed" && orderStatus === "shipped") {
          lifecycleOutbox.push({
            effectKey: `${commandId}:lifecycle`,
            effectType: "order.fulfillment.shipped.v1",
            payload: {
              orderId: order.id,
              orderNumber: order.orderNumber,
              status: orderStatus,
              orderVersion: nextVersion,
              deliveryId: delivery.id,
              provider: data.provider,
              providerStatus: data.status,
            },
          });
        } else if (fromStatus === "shipped" && orderStatus === "delivered") {
          lifecycleOutbox.push({
            effectKey: `${commandId}:lifecycle`,
            effectType: "order.delivery.delivered.v1",
            payload: {
              orderId: order.id,
              orderNumber: order.orderNumber,
              status: orderStatus,
              orderVersion: nextVersion,
              deliveryId: delivery.id,
              provider: data.provider,
              providerStatus: data.status,
            },
          });
        }
      }

      return {
        result,
        outbox: lifecycleOutbox,
        audit: {
          action: "courier.tracking.ingest.v1",
          entity: "delivery",
          entityId: delivery.id,
          before: {
            orderVersion: order.version,
            orderStatus: order.status,
            deliveryStatus: delivery.status,
          },
          after: result,
          metadata: { principal: principal.auditActor },
        },
        events: [
          {
            key: `${commandId}:event`,
            type: "courier.tracking.ingested.v1",
            payload: result,
          },
        ],
        reservations,
        inventoryMovements,
        financialMovements,
        projectionInvalidations: [
          "orders:list",
          `orders:${order.id}`,
          "deliveries:list",
          `deliveries:${delivery.id}`,
          "dashboard:orders",
          "accounting:cod",
        ],
      };
    },
  );
}

export async function ingestCanonicalCourierTrackingEvent(
  context: BusinessPrincipalContext,
  input: unknown,
): Promise<BusinessCommandResult<Record<string, unknown>>> {
  return ingestCanonicalCourierTrackingEventForStoredProvider(context, input);
}

export async function synchronizeCanonicalCourierTracking(
  context: ServiceContext,
  orderId: string,
  fetcher?: CourierTrackingFetcher,
): Promise<{
  position: CourierPosition;
  events: Array<Record<string, unknown>>;
}> {
  // FD-052 option A (coexist): demo-tagged orders never query a real courier.
  assertNonDemoCourierIdentity("order", orderId);
  const position = await getCanonicalCourierPosition(context, orderId);
  const delivery = position.delivery;
  if (!delivery?.trackingNumber) {
    throw new ValidationError(
      "Courier tracking identity is missing",
      "delivery.trackingNumber",
    );
  }
  const storedProvider = delivery.provider;
  const provider = normalizeDeliveryProvider(storedProvider);
  if (!provider) {
    throw new ValidationError(
      "Delivery provider is not supported",
      "delivery.provider",
    );
  }
  await assertProviderCapability(context, storedProvider, "tracking");
  const credentials = await loadDeliveryCredentials(context, storedProvider);
  const tracking = fetcher
    ? await fetcher(provider, delivery.trackingNumber, credentials)
    : await getDeliveryAdapter(provider).syncTracking(
        delivery.trackingNumber,
        credentials,
      );
  const events =
    tracking.events.length > 0
      ? [...tracking.events].sort(
          (left, right) =>
            new Date(left.timestamp).getTime() -
            new Date(right.timestamp).getTime(),
        )
      : tracking.status !== delivery.status
        ? [
          {
            status: tracking.status,
            timestamp: new Date().toISOString(),
            details: `Provider snapshot: ${tracking.status}`,
          } satisfies TrackingEvent,
        ]
        : [];

  let expectedVersion = position.orderVersion;
  let deliveryState = position.deliveryState;
  const outcomes: Array<Record<string, unknown>> = [];
  for (const event of events) {
    const eventId = stableEventId(provider, delivery.trackingNumber, event);
    const legacyEventId =
      storedProvider === provider
        ? null
        : stableEventId(storedProvider, delivery.trackingNumber, event);
    const existingEvent = await context.prisma.canonicalDeliveryEvent.findFirst({
      where: {
        OR: [
          { provider, providerEventId: eventId },
          ...(legacyEventId
            ? [{ provider: storedProvider, providerEventId: legacyEventId }]
            : []),
        ],
      },
      select: { orderId: true, deliveryId: true },
    });
    if (existingEvent) {
      if (
        existingEvent.orderId !== orderId ||
        existingEvent.deliveryId !== delivery.id
      ) {
        throw new ConflictError(
          "Courier provider event identity belongs to a different delivery",
        );
      }
      continue;
    }
    if (event.status === "failed" || event.status === "refused") {
      const recovery = await executeCanonicalOrderRecovery(
        {
          ...context,
          businessPrincipal: providerBusinessPrincipal(provider),
        },
        {
          orderId,
          action:
            event.status === "failed" ? "delivery_failed" : "delivery_refused",
          expectedVersion,
          reasonCode: `provider-${provider}-${event.status}`,
          providerEventId: eventId,
          occurredAt: event.timestamp,
          idempotencyKey: `courier-recovery:${provider}:${eventId}`,
          correlationId: `courier:${provider}:${delivery.id}`,
        },
      );
      expectedVersion = recovery.result.version;
      outcomes.push(recovery.result as unknown as Record<string, unknown>);
      continue;
    }
    if (event.status === "returned") {
      const opensException = ["picked_up", "in_transit", "out_for_delivery"].includes(
        deliveryState ?? "",
      );
      const continuesException = ["failed", "refused"].includes(deliveryState ?? "");
      if (opensException || continuesException) {
        const recovery = await executeCanonicalOrderRecovery(
          {
            ...context,
            businessPrincipal: providerBusinessPrincipal(provider),
          },
          {
            orderId,
            action: "return_in_transit",
            expectedVersion,
            reasonCode: `provider-${provider}-return`,
            providerEventId: eventId,
            occurredAt: event.timestamp,
            idempotencyKey: `courier-return:${provider}:${eventId}`,
            correlationId: `courier:${provider}:${delivery.id}`,
          },
        );
        expectedVersion = recovery.result.version;
        deliveryState = recovery.result.deliveryState;
        outcomes.push(recovery.result as unknown as Record<string, unknown>);
        continue;
      }
      // The exception is already open. Record the carrier event without a
      // second stock movement.
    }
    const ingested = await ingestCanonicalCourierTrackingEventForStoredProvider(
      {
        ...context,
        businessPrincipal: providerBusinessPrincipal(provider),
      },
      {
        deliveryId: delivery.id,
        provider,
        providerEventId: eventId,
        status: event.status,
        occurredAt: event.timestamp,
        reasonCode: `provider-${provider}-${event.status}`,
        expectedVersion,
        idempotencyKey: `courier-event:${provider}:${eventId}`,
        correlationId: `courier:${provider}:${delivery.id}`,
      },
      storedProvider,
    );
    expectedVersion = Number(ingested.result.orderVersion);
    outcomes.push(ingested.result);

    // FD-061 EX-3: fire-and-forget CAPI delivery-stage trigger on the
    // carrier-truth transition — delivered always qualifies, and the
    // long-haul wilaya set pre-fires at out_for_delivery to stay inside
    // Meta's 7-day attribution window. The ledger claim dedups against the
    // manual fulfillment path, and a CAPI failure can never block tracking
    // ingestion (the trigger swallows its own errors).
    const ingestedResult = ingested.result as {
      orderId: string;
      providerStatus: string;
      outOfOrder: boolean;
      deliveryState?: string;
    };
    if (typeof ingestedResult.deliveryState === "string") {
      deliveryState = ingestedResult.deliveryState;
    }
    if (
      !ingestedResult.outOfOrder &&
      (ingestedResult.providerStatus === "delivered" ||
        ingestedResult.providerStatus === "out_for_delivery")
    ) {
      const orderRow = await context.prisma.order.findUnique({
        where: { id: orderId },
        select: { wilaya: true },
      });
      const wilayaCode = resolveWilayaCodeByName(orderRow?.wilaya);
      if (shouldTriggerCapiPurchase(ingestedResult.providerStatus, wilayaCode)) {
        void fireCapiStageForOrder(orderId, "delivered", new Date(event.timestamp));
      }
    }
  }

  return {
    position: await getCanonicalCourierPosition(context, orderId),
    events: outcomes,
  };
}

export type CourierTrackingFetcher = (
  provider: DeliveryProvider,
  trackingNumber: string,
  credentials: DeliveryCredentials,
) => Promise<TrackingInfo>;
