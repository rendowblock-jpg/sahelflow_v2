import "server-only";

import type { ServiceContext } from "@/lib/data/service-base";
import { env } from "@/lib/env";
import { createSecretIfAbsent, getSecret } from "@/lib/secrets";
import { signedEntitlementSchema } from "@/lib/license/entitlement";
import { signBootstrapProof } from "./bootstrap-proof";
import { ConnectedPlatformClient } from "./client";
import { importDesktopSigningPrivateKey } from "./pairing-trust";
import {
  ensureConnectedInstallationAuthority,
  LEGACY_CONNECTED_BACKUP_TOKEN_SECRET,
  LEGACY_CONNECTED_CONTROL_TOKEN_SECRET,
  LEGACY_CONNECTED_DESKTOP_KEYS_SECRET,
  updateConnectedInstallationTokens,
} from "./installation-authority";
import { generateConnectedKeyPair } from "./payload-crypto";
import { ConnectedPlatformNotEnrolledError } from "@/types/errors";

export const CONNECTED_CONTROL_TOKEN_SECRET = LEGACY_CONNECTED_CONTROL_TOKEN_SECRET;
export const CONNECTED_BACKUP_TOKEN_SECRET = LEGACY_CONNECTED_BACKUP_TOKEN_SECRET;
export const STOREFRONT_RECEIPT_KEYS_SECRET = "connected_storefront_receipt_keys_v1";
export const CONNECTED_DESKTOP_KEYS_SECRET = LEGACY_CONNECTED_DESKTOP_KEYS_SECRET;

export type StorefrontReceiptKeys = Readonly<{
  publicKeyJwk: string;
  privateKeyPkcs8: string;
}>;

type ConnectedDesktopKeys = Readonly<{
  signingPublicKey: string;
  signingPrivateKeyPkcs8: string;
  encryptionPublicKeyJwk: string;
  encryptionPrivateKeyPkcs8: string;
}>;

function configuredEndpoints() {
  const control = env.connectedControlOrigin || undefined;
  const storefront = env.connectedStorefrontOrigin || undefined;
  const backup = env.connectedBackupOrigin || undefined;
  if (!control && !storefront && !backup) {
    return null;
  }
  return {
    ...(control ? { control } : {}),
    ...(storefront ? { storefront } : {}),
    ...(backup ? { backup } : {}),
  };
}

function storefrontEndpoints() {
  const configured = configuredEndpoints();
  if (!configured?.control || !configured?.storefront) {
    throw new Error("Connected storefront service origins are not configured");
  }
  return configured;
}

export async function loadConnectedRuntimeIfEnrolled(
  context: ServiceContext,
): Promise<Readonly<{
  client: ConnectedPlatformClient;
  desktopKeys: ConnectedDesktopKeys;
}> | null> {
  const serviceEndpoints = configuredEndpoints();
  if (!serviceEndpoints?.control) return null;
  const authority = await ensureConnectedInstallationAuthority(context);
  if (!authority.controlToken) return null;
  return Object.freeze({
    client: new ConnectedPlatformClient({
      endpoints: serviceEndpoints,
      controlToken: async () => authority.controlToken as string,
      ...(authority.backupToken
        ? { backupToken: async () => authority.backupToken as string }
        : {}),
    }),
    desktopKeys: authority.desktopKeys,
  });
}

export async function loadBackupRuntimeIfEnrolled(
  context: ServiceContext,
): Promise<Readonly<{
  client: ConnectedPlatformClient;
  desktopKeys: ConnectedDesktopKeys;
}> | null> {
  const serviceEndpoints = configuredEndpoints();
  if (!serviceEndpoints?.backup) return null;
  const authority = await ensureConnectedInstallationAuthority(context);
  if (!authority.backupToken) return null;
  return Object.freeze({
    client: new ConnectedPlatformClient({
      endpoints: serviceEndpoints,
      controlToken: async () => authority.controlToken ?? authority.backupToken as string,
      backupToken: async () => authority.backupToken as string,
      timeoutMs: 60_000,
    }),
    desktopKeys: authority.desktopKeys,
  });
}

export async function refreshConnectedEnrollmentIfConfigured(
  context: ServiceContext,
  rawEntitlement: unknown,
): Promise<Readonly<{ configured: boolean; connected: boolean; backup: boolean }>> {
  const serviceEndpoints = configuredEndpoints();
  if (!serviceEndpoints) return Object.freeze({ configured: false, connected: false, backup: false });
  const entitlement = signedEntitlementSchema.parse(rawEntitlement);
  const complete = entitlement.claims.features.includes("sahelflow.complete");
  const connectedEntitled = complete || entitlement.claims.features.includes("sahelflow.connected") ||
    entitlement.claims.features.includes("sahelflow.storefront");
  const backupEntitled = complete || entitlement.claims.features.includes("sahelflow.backup");
  const connected = connectedEntitled && Boolean(serviceEndpoints.control);
  const backup = backupEntitled && Boolean(serviceEndpoints.backup);
  if (!connected && !backup) {
    return Object.freeze({ configured: true, connected: false, backup: false });
  }
  const authority = await ensureConnectedInstallationAuthority(context);
  const client = new ConnectedPlatformClient({
    endpoints: serviceEndpoints,
    controlToken: async () => { throw new Error("Connected enrollment has no bearer authority yet"); },
  });
  if (backup) {
    const backupSigningKey = await importDesktopSigningPrivateKey(authority.desktopKeys.signingPrivateKeyPkcs8);
    if (!backupSigningKey) {
      throw new Error("Backup enrollment cannot sign desktop bootstrap proof");
    }
    const backupBootstrapProof = await signBootstrapProof(
      {
        workspaceId: entitlement.claims.workspaceId,
        installationId: entitlement.claims.installationId,
        deviceBinding: entitlement.claims.deviceBinding,
        desktopSigningPublicKey: authority.desktopKeys.signingPublicKey,
        desktopEncryptionPublicKey: "backup",
        issuedAt: Date.now(),
      },
      backupSigningKey,
    );
    const result = await client.bootstrapBackup(
      entitlement,
      authority.desktopKeys.signingPublicKey,
      !authority.backupToken,
      backupBootstrapProof,
    );
    if (result.workspaceId !== entitlement.claims.workspaceId) {
      throw new Error("Backup enrollment returned another workspace authority");
    }
    await updateConnectedInstallationTokens(context, { backupToken: result.backupToken });
  }
  const current = await ensureConnectedInstallationAuthority(context);
  if (connected) {
    const signingKey = await importDesktopSigningPrivateKey(current.desktopKeys.signingPrivateKeyPkcs8);
    if (!signingKey) {
      throw new Error("Connected enrollment cannot sign desktop bootstrap proof");
    }
    const desktopBootstrapProof = await signBootstrapProof(
      {
        workspaceId: entitlement.claims.workspaceId,
        installationId: entitlement.claims.installationId,
        deviceBinding: entitlement.claims.deviceBinding,
        desktopSigningPublicKey: current.desktopKeys.signingPublicKey,
        desktopEncryptionPublicKey: current.desktopKeys.encryptionPublicKeyJwk,
        issuedAt: Date.now(),
      },
      signingKey,
    );
    const result = await client.bootstrapConnected(
      entitlement,
      current.desktopKeys.signingPublicKey,
      current.desktopKeys.encryptionPublicKeyJwk,
      !current.controlToken,
      desktopBootstrapProof,
    );
    if (result.workspaceId !== entitlement.claims.workspaceId) {
      throw new Error("Connected enrollment returned another workspace authority");
    }
    await updateConnectedInstallationTokens(context, { controlToken: result.desktopToken });
  }
  return Object.freeze({ configured: true, connected, backup });
}

function parseReceiptKeys(value: string): StorefrontReceiptKeys {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("Storefront receipt key authority is unreadable");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Storefront receipt key authority is invalid");
  }
  const row = parsed as Record<string, unknown>;
  if (
    typeof row.publicKeyJwk !== "string" ||
    row.publicKeyJwk.length < 32 ||
    row.publicKeyJwk.length > 4_096 ||
    typeof row.privateKeyPkcs8 !== "string" ||
    row.privateKeyPkcs8.length < 32 ||
    row.privateKeyPkcs8.length > 16_384
  ) {
    throw new Error("Storefront receipt key authority is invalid");
  }
  return Object.freeze({
    publicKeyJwk: row.publicKeyJwk,
    privateKeyPkcs8: row.privateKeyPkcs8,
  });
}

export async function ensureStorefrontReceiptKeys(
  context: ServiceContext,
): Promise<StorefrontReceiptKeys> {
  const existing = await getSecret(context, STOREFRONT_RECEIPT_KEYS_SECRET);
  if (existing) return parseReceiptKeys(existing);

  const generated = generateConnectedKeyPair();
  await createSecretIfAbsent(
    context,
    STOREFRONT_RECEIPT_KEYS_SECRET,
    JSON.stringify({
      publicKeyJwk: generated.encryptionPublicKeyJwk,
      privateKeyPkcs8: generated.encryptionPrivateKeyPkcs8,
    }),
  );
  const winner = await getSecret(context, STOREFRONT_RECEIPT_KEYS_SECRET);
  if (!winner) throw new Error("Storefront receipt key authority was not persisted");
  return parseReceiptKeys(winner);
}

export async function loadStorefrontRuntime(
  context: ServiceContext,
  options: Readonly<{ createReceiptKeys?: boolean }> = {},
): Promise<Readonly<{
  client: ConnectedPlatformClient;
  receiptKeys: StorefrontReceiptKeys;
}>> {
  const authority = await ensureConnectedInstallationAuthority(context);
  if (!authority.controlToken) throw new ConnectedPlatformNotEnrolledError();
  const storedKeys = await getSecret(context, STOREFRONT_RECEIPT_KEYS_SECRET);
  const receiptKeys = storedKeys
    ? parseReceiptKeys(storedKeys)
    : options.createReceiptKeys
      ? await ensureStorefrontReceiptKeys(context)
      : null;
  // No receipt keys means this shop never set up a hosted storefront. That is a
  // normal resting state (the receipt worker goes idle), not a failure.
  if (!receiptKeys) throw new ConnectedPlatformNotEnrolledError();
  return Object.freeze({
    client: new ConnectedPlatformClient({
      endpoints: storefrontEndpoints(),
      controlToken: async () => authority.controlToken as string,
      ...(authority.backupToken ? { backupToken: async () => authority.backupToken as string } : {}),
    }),
    receiptKeys,
  });
}
