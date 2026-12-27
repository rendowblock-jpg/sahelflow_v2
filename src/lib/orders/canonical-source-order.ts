import { emitNotificationEvent } from "@/lib/notifications/emit";
import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";

import { executeBusinessCommand } from "@/lib/business-truth/command-kernel";
import type { BusinessCommandResult } from "@/lib/business-truth/contracts";
import type { BusinessPrincipalContext } from "@/lib/business-truth/principal";
import { recordOrderChangeInTx } from "@/lib/data/order-change-service";
import { nextOrderNumber } from "@/lib/data/service-base";
import { normalizePhone } from "@/lib/import/fields";
import {
  CANONICAL_ORDER_SOURCES,
  canonicalSourceOrderSourceMetadata,
  type CanonicalOrderSource,
} from "@/lib/orders/manual-order-authority";
import {
  assertDiscountWithinItems,
  assertOrderTotalWithinLimit,
  orderMoneySchema,
} from "@/lib/orders/money-limits";
import { lineTotalOf, orderTotalOf } from "@/lib/orders/order-total";
import type { Order } from "@/types/domain";
import type { DbClient } from "@/lib/db";
import { stockHeldAgainstOnHand } from "@/lib/orders/stock-availability";
import { loadActiveStockHolds, stockHoldKey } from "@/lib/orders/stock-holds";
import { NotFoundError, SahelFlowError, ValidationError } from "@/types/errors";

const sourceSchema = z.enum(CANONICAL_ORDER_SOURCES);

const sourceOrderItemSchema = z.object({
  productId: z.string().min(1),
  productVariantId: z.string().min(1).nullable().optional(),
  quantity: z.number().int().positive().max(999),
  unitPrice: orderMoneySchema.optional(),
});

const newCustomerSchema = z.object({
  name: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(1).max(40),
  wilaya: z.string().trim().min(1).max(120),
  commune: z.string().trim().max(120).optional(),
  address: z.string().trim().max(500).optional(),
});

export const canonicalSourceOrderSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(200),
    correlationId: z.string().trim().min(1).max(200).optional(),
    source: sourceSchema,
    sourceIdentity: z.string().trim().min(1).max(200),
    sourceOrderId: z.string().trim().min(1).max(200),
    sourceRevision: z.string().trim().min(1).max(240).optional(),
    sourceDetails: z.record(z.string(), z.unknown()).optional(),
    initialStatus: z.enum(["pending", "draft"]).default("pending"),
    customerId: z.string().min(1).optional(),
    newCustomer: newCustomerSchema.optional(),
    items: z.array(sourceOrderItemSchema).min(1).max(200),
    wilaya: z.string().trim().min(1).max(120),
    commune: z.string().trim().min(1).max(120),
    address: z.string().trim().min(1).max(500),
    phone: z.string().trim().min(1).max(40),
    deliveryCost: orderMoneySchema.default(0),
    // Item 2: one order-level discount in whole dinars, from a hosted bundle receipt. The lines stay at the plain unit price.
    discount: orderMoneySchema.default(0),
    notes: z.string().trim().max(2000).nullable().optional(),
    enforceSellableStock: z.boolean().optional(),
  })
  .superRefine((value, context) => {
    if (Boolean(value.customerId) === Boolean(value.newCustomer)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["customerId"],
        message: "Provide exactly one of customerId or newCustomer",
      });
    }
    if (value.initialStatus === "draft" && value.source !== "ai_chat") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["initialStatus"],
        message: "Only AI-created canonical source orders may enter as draft",
      });
    }
    if (value.discount > 0 && value.source !== "storefront") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discount"],
        message: "Only an authoritative storefront receipt may carry an order discount",
      });
    }
    const commercePriced = ["shopify", "woocommerce", "youcan"].includes(value.source);
    if (commercePriced && value.items.some((item) => item.unitPrice === undefined)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items"],
        message: "Commerce lines must keep the provider unit price",
      });
    }
    if (
      value.source !== "storefront" &&
      !commercePriced &&
      value.items.some((item) => item.unitPrice !== undefined)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items"],
        message: "Only an authoritative storefront receipt may supply historical line pricing",
      });
    }
  });

export type CanonicalSourceOrderInput = z.infer<typeof canonicalSourceOrderSchema>;

export interface CanonicalSourceOrderResult {
  order: Order;
  customerCreated: boolean;
  source: CanonicalOrderSource;
  sourceOrderId: string;
  automation: {
    orderId: string;
    orderNumber: string;
    customerId: string;
    customerName: string;
    customerPhone: string;
    totalPrice: number;
    wilaya: string;
  };
}

const COMMERCE_PRICED_SOURCES = new Set(["shopify", "woocommerce", "youcan"]);

function codUnitPrice(
  source: CanonicalOrderSource,
  supplied: number | undefined,
  catalogPrice: number,
): number {
  if (COMMERCE_PRICED_SOURCES.has(source)) {
    if (supplied === undefined) {
      throw new ValidationError(
        "Commerce lines must keep the provider unit price",
        "items.unitPrice",
      );
    }
    return supplied;
  }
  if (source === "storefront" && supplied !== undefined) return supplied;
  return catalogPrice;
}

function canonicalAlgerianPhone(value: string, field: string): string {
  const normalized = normalizePhone(value);
  if (!/^0[5-7]\d{8}$/.test(normalized)) {
    throw new ValidationError(
      "Invalid Algerian phone (must be 0[5-7]XXXXXXXX)",
      field,
    );
  }
  return normalized;
}

/**
 * The command payload that is hashed for idempotency. It has exactly the keys it had before the discount existed, in the same
 * order, and gains `discount` only when the discount is above 0: an order without one hashes byte for byte as it always did, so
 * a retry of an old command is still recognised.
 */
export function sourceOrderCommandPayload(
  data: CanonicalSourceOrderInput,
  orderPhone: string,
  newCustomer: z.infer<typeof newCustomerSchema> | undefined,
): Record<string, unknown> {
  return {
    source: data.source,
    sourceIdentity: data.sourceIdentity,
    sourceOrderId: data.sourceOrderId,
    sourceRevision: data.sourceRevision ?? null,
    sourceDetails: data.sourceDetails ?? null,
    initialStatus: data.initialStatus,
    customerId: data.customerId ?? null,
    newCustomer: newCustomer ?? null,
    items: data.items,
    wilaya: data.wilaya,
    commune: data.commune,
    address: data.address,
    phone: orderPhone,
    deliveryCost: data.deliveryCost,
    notes: data.notes ?? null,
    ...(data.discount > 0 ? { discount: data.discount } : {}),
  };
}

export async function createCanonicalSourceOrder(
  context: BusinessPrincipalContext,
  input: unknown,
): Promise<BusinessCommandResult<CanonicalSourceOrderResult>> {
  const data = canonicalSourceOrderSchema.parse(input);
  const correlationId = data.correlationId ?? randomUUID();
  const aggregateId = `${data.source}:${data.sourceIdentity}:${data.sourceOrderId}`;
  const orderPhone = canonicalAlgerianPhone(data.phone, "phone");
  const normalizedNewCustomer = data.newCustomer
    ? {
        ...data.newCustomer,
        phone: canonicalAlgerianPhone(
          data.newCustomer.phone,
          "newCustomer.phone",
        ),
      }
    : undefined;

  return executeBusinessCommand(
    context,
    {
      idempotencyKey: data.idempotencyKey,
      commandType: "order.source.create.v1",
      aggregate: {
        type: "source-order-intake",
        id: aggregateId,
        expectedVersion: 0,
      },
      actor: "source",
      correlationId,
      payload: sourceOrderCommandPayload(data, orderPhone, normalizedNewCustomer),
    },
    async ({ tx, commandId, principal }) => {
      let customerCreated = false;
      let customer;

      if (data.customerId) {
        customer = await tx.customer.findFirst({
          where: { id: data.customerId, deletedAt: null },
        });
        if (!customer) throw new NotFoundError("Customer", data.customerId);
      } else {
        const requested = normalizedNewCustomer;
        if (!requested) {
          throw new ValidationError("New customer authority is missing", "newCustomer");
        }
        customer = await tx.customer.findUnique({ where: { phone: requested.phone } });
        if (customer) {
          customer = await tx.customer.update({
            where: { id: customer.id },
            data: {
              deletedAt: null,
              name: requested.name,
              wilaya: requested.wilaya,
              commune: requested.commune ?? null,
              address: requested.address ?? null,
            },
          });
        } else {
          customer = await tx.customer.create({
            data: {
              name: requested.name,
              phone: requested.phone,
              wilaya: requested.wilaya,
              commune: requested.commune ?? null,
              address: requested.address ?? null,
            },
          });
          customerCreated = true;
        }
      }

      const productIds = [...new Set(data.items.map((item) => item.productId))];
      const products = await tx.product.findMany({
        where: { id: { in: productIds }, isActive: true, deletedAt: null },
        include: {
          productVariants: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
        },
      });
      const productById = new Map(products.map((product) => [product.id, product]));

      const canonicalItems = data.items.map((item) => {
        const product = productById.get(item.productId);
        if (!product) throw new NotFoundError("Product", item.productId);

        const allVariants = product.productVariants;
        const activeVariants = allVariants.filter((variant) => variant.isActive);
        if (allVariants.length > 0 && activeVariants.length === 0) {
          throw new ValidationError(
            `Product '${product.name}' has variants but none are active`,
            "items.productVariantId",
          );
        }

        if (activeVariants.length > 0) {
          const variant = item.productVariantId
            ? activeVariants.find((candidate) => candidate.id === item.productVariantId)
            : undefined;
          if (!variant) {
            throw new ValidationError(
              `Product '${product.name}' requires one exact active variant`,
              "items.productVariantId",
            );
          }
          return {
            productId: product.id,
            productVariantId: variant.id,
            productName: product.name,
            productVariantName: variant.name,
            quantity: item.quantity,
            unitPrice: codUnitPrice(data.source, item.unitPrice, variant.price ?? product.price),
          };
        }

        if (item.productVariantId) {
          throw new ValidationError(
            `Product '${product.name}' has no variants`,
            "items.productVariantId",
          );
        }
        return {
          productId: product.id,
          productVariantId: null,
          productName: product.name,
          productVariantName: null,
          quantity: item.quantity,
          unitPrice: codUnitPrice(data.source, item.unitPrice, product.price),
        };
      });

      if (data.enforceSellableStock) {
        const demand = new Map<string, { productId: string; productVariantId: string | null; quantity: number }>();
        for (const item of canonicalItems) {
          const key = stockHoldKey(item.productId, item.productVariantId);
          const qty = (demand.get(key)?.quantity ?? 0) + item.quantity;
          if (!Number.isSafeInteger(qty) || qty < 1) {
            throw new SahelFlowError("Not enough stock to place this order", "STOREFRONT_STOCK_UNAVAILABLE", 409);
          }
          demand.set(key, {
            productId: item.productId,
            productVariantId: item.productVariantId,
            quantity: qty,
          });
        }
        const holdsByKey = await loadActiveStockHolds(
          tx as unknown as Pick<DbClient, "$queryRaw">,
          productIds,
        );
        for (const item of demand.values()) {
          const product = productById.get(item.productId);
          if (!product) {
            throw new SahelFlowError("Not enough stock to place this order", "STOREFRONT_STOCK_UNAVAILABLE", 409);
          }
          const stock = item.productVariantId
            ? product.productVariants.find((v) => v.id === item.productVariantId && v.isActive)?.stock
            : product.stock;
          let reserved = 0;
          try {
            reserved = stockHeldAgainstOnHand(
              holdsByKey.get(stockHoldKey(item.productId, item.productVariantId)) ?? [],
            );
          } catch {
            throw new SahelFlowError("Not enough stock to place this order", "STOREFRONT_STOCK_UNAVAILABLE", 409);
          }
          if (typeof stock !== "number" || !Number.isSafeInteger(stock) || stock - reserved < item.quantity) {
            throw new SahelFlowError("Not enough stock to place this order", "STOREFRONT_STOCK_UNAVAILABLE", 409);
          }
        }
      }
      const { itemsTotal, totalPrice } = orderTotalOf(canonicalItems, data.deliveryCost, data.discount);
      assertDiscountWithinItems(data.discount, itemsTotal, "discount");
      // D3: a discounted order still has something to collect. A total of 0 can never be delivered (the cash-on-delivery receivable
      // must be positive), so the kernel refuses it itself and does not rely on the receipt rule that runs before it.
      if (data.discount > 0 && totalPrice === 0) {
        throw new ValidationError("A discounted order must still have something to collect", "discount");
      }
      assertOrderTotalWithinLimit(totalPrice, "items");
      const orderNumber = await nextOrderNumber(
        tx as unknown as BusinessPrincipalContext["prisma"],
        "ORD",
      );
      const sourceMetadata = canonicalSourceOrderSourceMetadata({
        source: data.source,
        sourceIdentity: data.sourceIdentity,
        sourceOrderId: data.sourceOrderId,
        sourceRevision: data.sourceRevision,
        sourceDetails: data.sourceDetails,
      });

      const order = await tx.order.create({
        data: {
          orderNumber,
          status: data.initialStatus,
          version: 1,
          fulfillmentState: "unfulfilled",
          deliveryState: "not_created",
          inventoryState: "unreserved",
          codState: "not_expected",
          customerId: customer.id,
          totalPrice,
          deliveryCost: data.deliveryCost,
          discountDzd: data.discount,
          wilaya: data.wilaya,
          commune: data.commune,
          address: data.address,
          phone: orderPhone,
          source: data.source,
          sourceOrderId: data.sourceOrderId,
          sourceMetadata,
          notes: data.notes ?? null,
          items: {
            create: canonicalItems.map((item) => ({
              ...item,
              total: lineTotalOf(item.unitPrice, item.quantity),
            })),
          },
        },
        include: { items: true },
      });
      await emitNotificationEvent(tx, { kind: "order.new" });

      await recordOrderChangeInTx(tx, {
        orderId: order.id,
        actionType: "created",
        payload: {
          orderNumber,
          status: data.initialStatus,
          itemCount: canonicalItems.length,
          totalPrice,
          ...(data.discount > 0 ? { discountDzd: data.discount } : {}),
          commandId,
          authority: "canonical-source-v1",
          source: data.source,
          sourceIdentity: data.sourceIdentity,
          sourceOrderId: data.sourceOrderId,
          sourceRevision: data.sourceRevision ?? null,
        },
      });

      const result: CanonicalSourceOrderResult = {
        order: order as unknown as Order,
        customerCreated,
        source: data.source,
        sourceOrderId: data.sourceOrderId,
        automation: {
          orderId: order.id,
          orderNumber: order.orderNumber,
          customerId: order.customerId,
          customerName: customer.name,
          customerPhone: order.phone,
          totalPrice: order.totalPrice,
          wilaya: order.wilaya,
        },
      };
      const eventPayload = {
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        status: order.status,
        version: order.version,
        totalPrice: order.totalPrice,
        source: data.source,
        sourceIdentity: data.sourceIdentity,
        sourceOrderId: data.sourceOrderId,
        sourceRevision: data.sourceRevision ?? null,
      };

      return {
        result,
        audit: {
          action: "order.source.created.v1",
          entity: "order",
          entityId: order.id,
          before: null,
          after: {
            orderNumber: order.orderNumber,
            status: order.status,
            version: order.version,
            customerId: order.customerId,
            totalPrice: order.totalPrice,
            ...(data.discount > 0 ? { discountDzd: data.discount } : {}),
            itemCount: order.items.length,
            source: data.source,
          },
          metadata: {
            authority: "canonical-source-v1",
            customerCreated,
            sourceIdentity: data.sourceIdentity,
            sourceOrderId: data.sourceOrderId,
            sourceRevision: data.sourceRevision ?? null,
            principal: principal.auditActor,
          },
        },
        events: [
          {
            key: `${commandId}:event`,
            type: "order.source.created.v1",
            payload: eventPayload,
          },
        ],
        outbox: [
          {
            effectKey: `${commandId}:order-created`,
            effectType: "order.source.created.v1",
            payload: eventPayload,
          },
        ],
        projectionInvalidations: [
          "orders:list",
          `orders:${order.id}`,
          "dashboard:orders",
          "customers:list",
          `customers:${customer.id}`,
        ],
      };
    },
  );
}
