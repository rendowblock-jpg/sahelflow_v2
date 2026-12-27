import {
  canonicalBootstrapProofBytes,
  parseBootstrapProof,
} from "../../src/lib/connected-platform/bootstrap-proof";
import { base64Bytes, randomToken, sha256Hex, verifyEd25519, verifyEntitlement } from "./crypto";
import type { BackupWorkerEnvironment, BackupWorkspaceRow } from "./types";

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const BACKUP_FEATURE = "sahelflow.backup";
const COMPLETE_FEATURE = "sahelflow.complete";
const MAX_BOOTSTRAP_BODY_BYTES = 64 * 1024;
const BACKUP_PROOF_ENC_DOMAIN = "backup";

type BoundedJson = { ok: true; value: unknown } | { ok: false; response: Response };

async function readBoundedJson(request: Request, maxBytes: number): Promise<BoundedJson> {
  const tooLarge = (): BoundedJson => ({ ok: false, response: json({ error: "payload_too_large" }, 413) });
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) return tooLarge();
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (request.body) {
    const reader = request.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return tooLarge();
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
  } catch {
    return { ok: false, response: json({ error: "invalid_json" }, 400) };
  }
}

function hasBackupFeature(featuresJson: string): boolean {
  try {
    const features = JSON.parse(featuresJson) as unknown;
    return Array.isArray(features) && features.every((feature) => typeof feature === "string") &&
      (features.includes(COMPLETE_FEATURE) || features.includes(BACKUP_FEATURE));
  } catch {
    return false;
  }
}

export function json(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function bearerToken(request: Request): string | null {
  const value = request.headers.get("Authorization");
  if (!value?.startsWith("Bearer ")) return null;
  const token = value.slice(7).trim();
  return token.length >= 32 && token.length <= 256 ? token : null;
}

export async function authenticateBackupWorkspace(
  request: Request,
  environment: BackupWorkerEnvironment,
  workspaceId: string,
): Promise<BackupWorkspaceRow | null> {
  const token = bearerToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const workspace = await environment.DB.prepare(
    `SELECT workspace_id, license_id, installation_id, device_binding, product_major,
            license_type, backup_bytes,
            entitlement_expires_at, features_json, entitlement_revocation_epoch,
            desktop_token_hash, desktop_signing_public_key, revoked_at
       FROM backup_workspace
      WHERE workspace_id = ?1 AND desktop_token_hash = ?2 AND revoked_at IS NULL
        AND (entitlement_expires_at IS NULL OR datetime(entitlement_expires_at) > CURRENT_TIMESTAMP)`,
  ).bind(workspaceId, tokenHash).first<BackupWorkspaceRow>();
  return workspace && hasBackupFeature(workspace.features_json) ? workspace : null;
}

export async function bootstrapBackupWorkspace(
  request: Request,
  environment: BackupWorkerEnvironment,
): Promise<Response> {
  if (environment.BOOTSTRAP_RATE_LIMITER) {
    const ip = request.headers.get("CF-Connecting-IP")?.trim() || "unknown";
    const limited = await environment.BOOTSTRAP_RATE_LIMITER.limit({ key: `backup-bootstrap-ip:${ip}` });
    if (!limited.success) return json({ error: "rate_limited" }, 429);
  }
  const bounded = await readBoundedJson(request, MAX_BOOTSTRAP_BODY_BYTES);
  if (!bounded.ok) return bounded.response;
  const body = bounded.value;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "invalid_request" }, 400);
  }
  const input = body as {
    entitlement?: unknown;
    desktopSigningPublicKey?: unknown;
    recoveryTransfer?: unknown;
    desktopBootstrapProof?: unknown;
  };
  if (
    typeof input.desktopSigningPublicKey !== "string" ||
    !BASE64.test(input.desktopSigningPublicKey) ||
    base64Bytes(input.desktopSigningPublicKey).byteLength !== 32
  ) return json({ error: "invalid_signing_key" }, 400);
  let entitlement;
  try {
    entitlement = await verifyEntitlement(input.entitlement, environment);
  } catch {
    return json({ error: "entitlement_rejected" }, 403);
  }
  const { claims } = entitlement;
  if (!hasBackupFeature(JSON.stringify(claims.features))) {
    return json({ error: "backup_not_entitled" }, 403);
  }
  // P0-5: Require Ed25519 proof of possession of desktopSigningPublicKey before rotating/issuing backupToken.
  const parsedProof = parseBootstrapProof(input.desktopBootstrapProof, Date.now());
  if (!parsedProof.ok) {
    return json({ error: "desktop_key_proof_invalid" }, 403);
  }
  let proofOk = false;
  try {
    proofOk = await verifyEd25519(
      input.desktopSigningPublicKey,
      parsedProof.proof.signature,
      canonicalBootstrapProofBytes({
        workspaceId: claims.workspaceId,
        installationId: claims.installationId,
        deviceBinding: claims.deviceBinding,
        desktopSigningPublicKey: input.desktopSigningPublicKey,
        desktopEncryptionPublicKey: BACKUP_PROOF_ENC_DOMAIN,
        issuedAt: parsedProof.proof.issuedAt,
      }),
    );
  } catch {
    proofOk = false;
  }
  if (!proofOk) {
    return json({ error: "desktop_key_proof_invalid" }, 403);
  }
  const desktopToken = randomToken();
  const tokenHash = await sha256Hex(desktopToken);
  const existing = await environment.DB.prepare(
    `SELECT workspace_id, license_id, installation_id, device_binding, product_major,
            license_type, backup_bytes, entitlement_expires_at, features_json,
            entitlement_revocation_epoch, desktop_token_hash, desktop_signing_public_key,
            revoked_at
       FROM backup_workspace WHERE workspace_id = ?1`,
  ).bind(claims.workspaceId).first<BackupWorkspaceRow>();
  if (existing) {
    const currentExpiry = existing.entitlement_expires_at
      ? Date.parse(existing.entitlement_expires_at)
      : null;
    const nextExpiry = claims.expiresAt ? Date.parse(claims.expiresAt) : null;
    const rank = { trial: 0, extension: 1, permanent: 2 } as const;
    const recoveryTransfer = input.recoveryTransfer === true &&
      existing.license_id === claims.licenseId &&
      claims.revocationEpoch > existing.entitlement_revocation_epoch;
    if (
      existing.revoked_at !== null ||
      (rank[claims.type] === rank[existing.license_type] &&
        existing.license_id !== claims.licenseId) ||
      (!recoveryTransfer && existing.installation_id !== claims.installationId) ||
      (!recoveryTransfer && existing.device_binding !== null && existing.device_binding !== claims.deviceBinding) ||
      (existing.product_major !== null && existing.product_major !== claims.productMajor) ||
      (!recoveryTransfer && existing.desktop_signing_public_key !== input.desktopSigningPublicKey) ||
      rank[claims.type] < rank[existing.license_type] ||
      claims.revocationEpoch < existing.entitlement_revocation_epoch ||
      (currentExpiry === null && nextExpiry !== null) ||
      (currentExpiry !== null && nextExpiry !== null && nextExpiry < currentExpiry)
    ) return json({ error: "entitlement_refresh_rejected" }, 409);
    const refreshed = await environment.DB.prepare(recoveryTransfer
      ? `UPDATE backup_workspace
          SET license_id = ?8, installation_id = ?9, device_binding = ?10,
              product_major = ?11, desktop_signing_public_key = ?12,
              license_type = ?2, entitlement_expires_at = ?3, backup_bytes = ?4,
              features_json = ?5, entitlement_revocation_epoch = ?6,
              desktop_token_hash = ?7, updated_at = CURRENT_TIMESTAMP
        WHERE workspace_id = ?1 AND license_id = ?8 AND revoked_at IS NULL
          AND entitlement_revocation_epoch < ?6`
      :
      `UPDATE backup_workspace
          SET license_id = ?8, device_binding = ?10, product_major = ?11,
              license_type = ?2, entitlement_expires_at = ?3, backup_bytes = ?4,
              features_json = ?5, entitlement_revocation_epoch = ?6,
              desktop_token_hash = ?7, updated_at = CURRENT_TIMESTAMP
        WHERE workspace_id = ?1 AND installation_id = ?9
          AND (device_binding IS NULL OR device_binding = ?10)
          AND (product_major IS NULL OR product_major = ?11)
          AND desktop_signing_public_key = ?12 AND revoked_at IS NULL
          AND entitlement_revocation_epoch <= ?6`,
    ).bind(
      claims.workspaceId,
      claims.type,
      claims.expiresAt,
      claims.backupBytes,
      JSON.stringify(claims.features),
      claims.revocationEpoch,
      tokenHash,
      claims.licenseId,
      claims.installationId,
      claims.deviceBinding,
      claims.productMajor,
      input.desktopSigningPublicKey,
    ).run();
    if (!refreshed.success || refreshed.meta?.changes !== 1) {
      return json({ error: "entitlement_refresh_conflict" }, 409);
    }
    return json({
      workspaceId: claims.workspaceId,
      backupToken: desktopToken,
      backupBytes: claims.backupBytes,
      licenseType: claims.type,
      status: recoveryTransfer ? "recovered" : "refreshed",
    });
  }

  const inserted = await environment.DB.prepare(
    `INSERT OR IGNORE INTO backup_workspace
      (workspace_id, license_id, installation_id, device_binding, product_major,
       license_type, entitlement_expires_at,
       backup_bytes, features_json, entitlement_revocation_epoch, desktop_token_hash,
       desktop_signing_public_key)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
  ).bind(
    claims.workspaceId,
    claims.licenseId,
    claims.installationId,
    claims.deviceBinding,
    claims.productMajor,
    claims.type,
    claims.expiresAt,
    claims.backupBytes,
    JSON.stringify(claims.features),
    claims.revocationEpoch,
    tokenHash,
    input.desktopSigningPublicKey,
  ).run();
  if (!inserted.success || inserted.meta?.changes === 0) {
    return json({ error: "bootstrap_conflict" }, 409);
  }
  return json({
    workspaceId: claims.workspaceId,
    backupToken: desktopToken,
    backupBytes: claims.backupBytes,
    licenseType: claims.type,
  }, 201);
}
