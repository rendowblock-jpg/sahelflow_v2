import { NextResponse } from "next/server";

import { withErrorHandler } from "@/lib/api/with-error-handler";
import { db } from "@/lib/db";
import { requireTrustedActor } from "@/lib/identity/trusted-actor";
import { listTeamMembers } from "@/lib/identity/team-directory";
import { SahelFlowError } from "@/types/errors";

export const dynamic = "force-dynamic";

/** GET /api/auth/me — current durable person/member/device authority. */
export const GET = withErrorHandler(async () => {
  const context = await requireTrustedActor();
  if (context.actor.kind !== "person") {
    throw new SahelFlowError(
      "Durable person authority is required",
      "TRUSTED_ACTOR_REQUIRED",
      401,
    );
  }
  const actor = context.actor;

  const member = (await listTeamMembers(context.shop)).find(
    (candidate) => candidate.memberId === actor.workspaceMemberId,
  );

  let ownerDisplayName: string | undefined;
  let ownerAvatarUrl: string | undefined;
  if (!member) {
    const ownerSettings = await db.setting
      .findMany({
        where: { key: { in: ["profile_name", "profile_photo"] } },
        select: { key: true, value: true },
      })
      .catch(() => []);
    for (const row of ownerSettings) {
      const trimmed = row.value.trim();
      if (!trimmed) continue;
      if (row.key === "profile_name") ownerDisplayName = trimmed;
      if (row.key === "profile_photo") ownerAvatarUrl = trimmed;
    }
  }

  return NextResponse.json(
    {
      profile: member
        ? {
            kind: "team_member",
            personId: member.personId,
            memberId: member.memberId,
            deviceId: member.deviceId,
            displayName: member.displayName,
            loginId: member.loginId,
            role: member.role,
            permissions: member.permissions,
            shopIds: member.shopIds,
            policyVersion: member.policyVersion,
            revocationEpoch: member.revocationEpoch,
          }
        : {
            kind: "owner",
            personId: actor.personId,
            memberId: actor.workspaceMemberId,
            deviceId: actor.deviceId,
            ...(ownerDisplayName ? { displayName: ownerDisplayName } : {}),
            ...(ownerAvatarUrl ? { avatarUrl: ownerAvatarUrl } : {}),
            role: actor.role,
            permissions: actor.permissions ?? null,
            shopIds: [context.shop.shopId],
            policyVersion: actor.policyVersion,
            revocationEpoch: actor.revocationEpoch,
          },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}, "GET /api/auth/me");
