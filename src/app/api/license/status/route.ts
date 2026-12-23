import { NextResponse } from "next/server";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { requireTrustedActor } from "@/lib/identity/trusted-actor";
import { getLicenseAuthorityProjection } from "@/lib/license/license-authority";
import { SahelFlowError } from "@/types/errors";

export const dynamic = "force-dynamic";

/**
 * GET /api/license/status — licensing projection for client feature gates.
 *
 * Guard parity with the trusted-actor mesh (audit 7-a F2): the proxy HMAC
 * cookie alone must not satisfy this route. Any authenticated durable member
 * may read the licensing projection (operator/viewer roles rely on it for
 * feature gating), so this asserts the DB-backed session without a Phase 2
 * action ceiling.
 */
export const GET = withErrorHandler(async () => {
  await requireTrustedActor();
  const onlineTrialAvailable = Boolean(process.env.SF_LICENSE_SERVICE_URL?.trim());
  try {
    const projection = await getLicenseAuthorityProjection();
    return NextResponse.json(
      {
        ...projection,
        onlineTrialAvailable: onlineTrialAvailable,
      },
      {
        headers: { "Cache-Control": "no-store, private" },
      },
    );
  } catch (error) {
    // When the native commercial anchor is missing (for example after moving an
    // existing installation to a new PC), stay fail-closed with zero features
    // while still returning a structured projection so the lockout screen can
    // offer online reconciliation and the licence request code.
    if (error instanceof SahelFlowError && error.code === "LICENSE_AUTHORITY_UNAVAILABLE") {
      return NextResponse.json(
        {
          status: "unavailable",
          message: error.message,
          licenseId: null,
          type: null,
          expiresAt: null,
          supportEndsAt: null,
          shopSlots: 0,
          memberLimit: 0,
          deviceLimit: 0,
          features: [],
          minimumPermanentRecoveryEpoch: null,
          onlineTrialAvailable,
        },
        {
          headers: { "Cache-Control": "no-store, private" },
        },
      );
    }
    throw error;
  }
}, "GET /api/license/status");
