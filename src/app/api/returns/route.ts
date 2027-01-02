import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { readReplayRequestId, withReplayGuard } from "@/lib/api/replay-guard";
import { withErrorHandler } from "@/lib/api/with-error-handler";
import { db, shopContext } from "@/lib/db";
import {
  assertTrustedAction,
  requireTrustedAction,
} from "@/lib/identity/authorization";
import { assertLegacyOrderFollowupAllowed } from "@/lib/orders/manual-order-authority";
import { getReturnWorkbenchPage } from "@/lib/returns/return-workbench";
import { NotFoundError, SahelFlowError } from "@/types/errors";

export const dynamic = "force-dynamic";

const createReturnSchema = z.object({
  orderId: z.string().min(1, "Order ID is required"),
  reason: z.string().min(1, "Reason is required").max(2000),
  type: z.enum(["return", "exchange"]).optional(),
  itemCount: z.number().int().min(1).optional(),
  notes: z.string().max(2000).optional(),
});

/** GET /api/returns — canonical permission-aware returns workbench. */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const actorContext = await requireTrustedAction("orders.read");
  const searchParams = req.nextUrl.searchParams;
  return NextResponse.json(
    await getReturnWorkbenchPage(actorContext, {
      page: Number.parseInt(searchParams.get("page") ?? "1", 10),
      pageSize: Number.parseInt(searchParams.get("pageSize") ?? "25", 10),
      q: searchParams.get("q") ?? undefined,
      status: searchParams.get("status") ?? undefined,
      type: searchParams.get("type") ?? undefined,
    }),
  );
}, "GET /api/returns");

/** POST /api/returns — create a return / exchange request for an order.
 *
 * Replay protection (audit 7-a F5): with an `x-request-id` header, the first
 * response is remembered and retries receive the stored response instead of a
 * duplicate return row.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  const actorContext = await requireTrustedAction("orders.update");
  assertTrustedAction(actorContext, "customers.contact.read");
  const requestId = readReplayRequestId(req);

  const execute = async (): Promise<NextResponse> => {
    const input = createReturnSchema.parse(await req.json());
    const order = await db.order.findUnique({
      where: { id: input.orderId },
      select: {
        source: true,
        sourceMetadata: true,
      },
    });
    if (!order) throw new NotFoundError("Order", input.orderId);
    assertLegacyOrderFollowupAllowed(order.source, order.sourceMetadata);
    // A requested row does not move stock or COD. Legacy and canonical orders
    // both stay on the governed return flow (refund settlement or the
    // canonical customer-return command).
    throw new SahelFlowError(
      "Use the governed return flow. This endpoint does not move stock or COD and will not record a return.",
      "GOVERNED_RETURN_REQUIRED",
      409,
    );
  };

  return withReplayGuard(shopContext.shopId, requestId, execute);
}, "POST /api/returns");
