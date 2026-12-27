import "server-only";

import { db } from "@/lib/db";
import {
  getPhase2PresetPermissions,
  hasPhase2Permission,
} from "@/lib/identity/permissions";
import type { TrustedActorContext } from "@/lib/identity/trusted-actor";
import { loadDeliveryCredentials, PROVIDERS } from "@/lib/integrations/delivery";
import { getSecret } from "@/lib/secrets";
import type { ConnectedPlatformClient } from "./client";
import {
  AUTONOMOUS_VAULT_PLAINTEXT_BUDGET,
  type AutonomousVaultCourierEntry,
  type AutonomousVaultProjection,
  type AutonomousVaultStorefrontConfig,
} from "./contracts";
import {
  PROJECTION_TTL_MS,
  assertSealable,
  nextProjectionSequence,
  resolveRemoteDevice,
  sealAndPutProjection,
} from "./desktop-projection";
import type { ConnectedKeyPair } from "./payload-crypto";
import { STOREFRONT_RECEIPT_KEYS_SECRET } from "./runtime";

function isOwnerWithVaultAuthority(actorContext: TrustedActorContext): boolean {
  const actor = actorContext.actor;
  if (actor.kind !== "person" || actor.role !== "owner") return false;
  const permissions = actor.permissions ?? getPhase2PresetPermissions(actor.role);
  return hasPhase2Permission(permissions, "delivery.credentials.manage");
}

function parseOptionalReceiptKeys(
  raw: string | null,
): Readonly<{ publicKeyJwk: string; privateKeyPkcs8: string }> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof parsed.publicKeyJwk === "string" &&
      typeof parsed.privateKeyPkcs8 === "string" &&
      parsed.publicKeyJwk.length >= 32 &&
      parsed.privateKeyPkcs8.length >= 32
    ) {
      return {
        publicKeyJwk: parsed.publicKeyJwk,
        privateKeyPkcs8: parsed.privateKeyPkcs8,
      };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Publishes an OWNER-ONLY, end-to-end encrypted Autonomous Vault projection so
 * an owner's paired phone can operate standalone (courier dispatch + read-only
 * storefront receipt decryption) when the desktop PC is offline.
 *
 * Non-owner devices are strictly skipped without querying any secret.
 */
export async function publishRemoteAutonomousVaultProjection(
  input: Readonly<{
    client: ConnectedPlatformClient;
    desktopKeys: ConnectedKeyPair;
    actorContext: TrustedActorContext;
    deviceId: string;
    now?: Date;
  }>,
): Promise<Readonly<{ sequence: number | null; skipped: boolean }>> {
  if (!isOwnerWithVaultAuthority(input.actorContext)) {
    return Object.freeze({ sequence: null, skipped: true });
  }

  const device = await resolveRemoteDevice(
    input.client,
    input.actorContext,
    input.deviceId,
  );
  const serviceContext = { prisma: db, shop: input.actorContext.shop };
  const issuedAt = input.now ?? new Date();

  const couriers: AutonomousVaultCourierEntry[] = [];
  for (const provider of PROVIDERS) {
    const rawCreds = await loadDeliveryCredentials(serviceContext, provider);
    const entries = Object.entries(rawCreds).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === "string" && entry[1].trim().length > 0,
    );
    if (entries.length > 0) {
      couriers.push({
        provider,
        credentials: Object.fromEntries(entries),
      });
    }
  }

  const [rawReceiptKeys, slugSetting, storefrontIdSetting] = await Promise.all([
    getSecret(serviceContext, STOREFRONT_RECEIPT_KEYS_SECRET),
    db.setting.findUnique({ where: { key: "hosted_storefront_slug" } }),
    db.setting.findUnique({ where: { key: "hosted_storefront_id" } }),
  ]);
  const receiptKeys = parseOptionalReceiptKeys(rawReceiptKeys);
  const storefrontConfig: AutonomousVaultStorefrontConfig | undefined =
    receiptKeys || slugSetting?.value || storefrontIdSetting?.value
      ? {
          ...(slugSetting?.value ? { slug: slugSetting.value } : {}),
          ...(storefrontIdSetting?.value ? { storefrontId: storefrontIdSetting.value } : {}),
          ...(receiptKeys
            ? {
                receiptPublicKeyJwk: receiptKeys.publicKeyJwk,
                receiptPrivateKeyPkcs8: receiptKeys.privateKeyPkcs8,
              }
            : {}),
        }
      : undefined;

  const payload: AutonomousVaultProjection = {
    version: 1,
    workspaceId: input.actorContext.shop.workspaceId,
    shopId: input.actorContext.shop.shopId,
    syncedAt: issuedAt.toISOString(),
    couriers,
    ...(storefrontConfig ? { storefront: storefrontConfig } : {}),
  };

  const bytes = assertSealable(payload);
  if (bytes > AUTONOMOUS_VAULT_PLAINTEXT_BUDGET) {
    throw new Error(
      `Autonomous vault projection exceeds budget (${bytes} > ${AUTONOMOUS_VAULT_PLAINTEXT_BUDGET} bytes)`,
    );
  }

  const sequence = await nextProjectionSequence(
    "autonomous_vault",
    device.deviceId,
  );
  await sealAndPutProjection({
    client: input.client,
    desktopKeys: input.desktopKeys,
    actorContext: input.actorContext,
    device,
    kind: "autonomous_vault",
    payload,
    sequence,
    issuedAt,
    expiresAt: new Date(issuedAt.getTime() + PROJECTION_TTL_MS),
  });
  return Object.freeze({ sequence, skipped: false });
}
