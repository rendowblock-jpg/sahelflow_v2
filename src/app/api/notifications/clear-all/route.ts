import { NextResponse } from "next/server";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { requireTrustedAction } from "@/lib/identity/authorization";
import { archiveAllNotifications } from "@/lib/notifications/notification-center";

export const dynamic = "force-dynamic";

/** Atomically archive every active durable notification for the signed-in member. */
export const POST = withErrorHandler(async () => {
  const actorContext = await requireTrustedAction("conversations.read");
  return NextResponse.json(await archiveAllNotifications(actorContext));
}, "POST /api/notifications/clear-all");
