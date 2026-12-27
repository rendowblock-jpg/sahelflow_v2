import { z } from "zod";
import { recordDirectDeliveryForActor } from "@/lib/delivery/canonical-direct-delivery";
import { DELIVERY_PROVIDERS } from "@/lib/integrations/delivery/types";
import { authorizeRemoteCommand } from "./common";
import type { CommandHandler } from "./types";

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

export const recordDirectDeliveryPayload = z
  .object({
    orderId: z.string().trim().min(1).max(128),
    expectedVersion: z.number().int().positive().safe(),
    provider: z.enum(DELIVERY_PROVIDERS),
    trackingNumber: z.string().trim().min(1).max(240),
    labelUrl: HTTPS_URL.nullable().optional(),
    cost: z.number().int().nonnegative().safe().optional(),
    dispatchedAt: z.string().datetime({ offset: true }).optional(),
    markDelivered: z.boolean().optional(),
  })
  .strict();

export const recordDirectDeliveryHandler: CommandHandler = async (input) => {
  const { context, envelope } = input;
  const actorContext = await authorizeRemoteCommand(
    "command.deliveries.record_direct",
    input,
  );
  const data = recordDirectDeliveryPayload.parse(input.payload);
  const outcome = await recordDirectDeliveryForActor(context, actorContext, {
    ...data,
    idempotencyKey: `connected:${envelope.idempotencyKey}`,
    correlationId: envelope.envelopeId,
  });
  return {
    orderId: outcome.orderId,
    deliveryId: outcome.deliveryId,
    provider: outcome.provider,
    trackingNumber: outcome.trackingNumber,
    status: outcome.status,
    version: outcome.version,
    replayed: outcome.replayed,
  };
};
