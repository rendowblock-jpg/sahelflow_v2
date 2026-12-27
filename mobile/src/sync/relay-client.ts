import {
  computeKeyFingerprint,
  generateDeviceKeyBundle,
  openSealedJson,
  sealJsonForPeer,
  signPayload,
  type DeviceKeyBundle,
  type ParsedPairingCode,
  type SealedBox,
} from "@/crypto/e2ee";
import { deleteSecure, readSecureJson, writeSecureJson } from "@/crypto/keystore";
import type {
  AutonomousVault,
  MobileConversation,
  MobileOrder,
  MobileProduct,
  OutboxCommand,
  PairingCredentials,
} from "@/storage/types";

const KEYS_STORAGE = "sf.mobile.keys.v1";
const CREDS_STORAGE = "sf.mobile.creds.v1";
const VAULT_STORAGE = "sf.mobile.vault.v1";

export interface RelaySyncBundle {
  orders?: MobileOrder[];
  products?: MobileProduct[];
  conversations?: MobileConversation[];
  vault?: AutonomousVault;
  pcOnline: boolean;
  lastPcSyncAt: string | null;
  revoked?: boolean;
}

export class RelayClient {
  constructor(
    private readonly relayBaseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async getCredentials(): Promise<PairingCredentials | null> {
    return readSecureJson<PairingCredentials>(CREDS_STORAGE);
  }

  async getKeyBundle(): Promise<DeviceKeyBundle | null> {
    return readSecureJson<DeviceKeyBundle>(KEYS_STORAGE);
  }

  async getAutonomousVault(): Promise<AutonomousVault | null> {
    return readSecureJson<AutonomousVault>(VAULT_STORAGE);
  }

  async saveAutonomousVault(vault: AutonomousVault): Promise<void> {
    await writeSecureJson(VAULT_STORAGE, vault);
  }

  /**
   * Executes the zero-knowledge QR/code pairing handshake with connect.sahelflow.com.
   * Verifies the desktop Ed25519 key fingerprint against the QR pin before trusting.
   */
  async pairWithDesktop(parsed: ParsedPairingCode): Promise<
    | { ok: true; credentials: PairingCredentials; deviceFingerprint: string }
    | { ok: false; error: string }
  > {
    const keys = generateDeviceKeyBundle();
    const deviceFingerprint = computeKeyFingerprint(keys.signingPublicKey);
    try {
      const response = await this.fetchImpl(`${this.relayBaseUrl}/v1/pairings/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pairingId: parsed.pairingId,
          pairingToken: parsed.pairingToken,
          signingPublicKey: keys.signingPublicKey,
          encryptionPublicKey: keys.encryptionPublicKey,
          platform: "android-apk",
        }),
      });
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        return {
          ok: false,
          error: typeof body.error === "string" ? body.error : `HTTP_${response.status}`,
        };
      }

      const desktopSignPub = String(body.desktopSigningPublicKey ?? "");
      const desktopEncPub = String(body.desktopEncryptionPublicKey ?? "");
      if (!desktopSignPub || !desktopEncPub) {
        return { ok: false, error: "MISSING_DESKTOP_KEYS" };
      }
      const computedDesktopPin = computeKeyFingerprint(desktopSignPub);
      if (computedDesktopPin !== parsed.desktopPin) {
        return { ok: false, error: "DESKTOP_KEY_PIN_MISMATCH" };
      }

      const credentials: PairingCredentials = {
        workspaceId: String(body.workspaceId ?? ""),
        deviceId: String(body.deviceId ?? ""),
        deviceToken: String(body.deviceToken ?? ""),
        desktopSigningPublicKey: desktopSignPub,
        desktopEncryptionPublicKey: desktopEncPub,
        shopId: String(body.shopId ?? "default"),
        pairedAt: new Date().toISOString(),
      };

      await writeSecureJson(KEYS_STORAGE, keys);
      await writeSecureJson(CREDS_STORAGE, credentials);
      return { ok: true, credentials, deviceFingerprint };
    } catch {
      return { ok: false, error: "NETWORK_UNREACHABLE" };
    }
  }

  /**
   * Pulls encrypted projections from connect.sahelflow.com.
   * Automatically distinguishes PC Online vs Autonomous Mode (PC Off / stale > 3 min)
   * and reacts immediately to remote device revocation.
   */
  async pullProjections(): Promise<RelaySyncBundle> {
    const creds = await this.getCredentials();
    const keys = await this.getKeyBundle();
    if (!creds || !keys) {
      return { pcOnline: false, lastPcSyncAt: null };
    }

    try {
      const response = await this.fetchImpl(
        `${this.relayBaseUrl}/v1/devices/${encodeURIComponent(creds.deviceId)}/projections`,
        {
          headers: {
            Authorization: `Bearer ${creds.deviceToken}`,
            Accept: "application/json",
          },
        },
      );
      if (response.status === 401 || response.status === 403) {
        return { pcOnline: false, lastPcSyncAt: null, revoked: true };
      }
      if (!response.ok) {
        return { pcOnline: false, lastPcSyncAt: null };
      }
      const data = (await response.json()) as {
        projections?: Array<{
          projectionType: string;
          updatedAt: string;
          sealedBox?: SealedBox;
        }>;
      };

      const bundle: RelaySyncBundle = { pcOnline: false, lastPcSyncAt: null };
      let latestMs = 0;

      for (const proj of data.projections ?? []) {
        const ts = Date.parse(proj.updatedAt);
        if (Number.isFinite(ts) && ts > latestMs) {
          latestMs = ts;
          bundle.lastPcSyncAt = proj.updatedAt;
        }
        if (!proj.sealedBox) continue;
        try {
          if (proj.projectionType === "orders") {
            bundle.orders = openSealedJson<MobileOrder[]>(
              proj.sealedBox,
              keys.encryptionPrivateKey,
            );
          } else if (proj.projectionType === "catalog") {
            bundle.products = openSealedJson<MobileProduct[]>(
              proj.sealedBox,
              keys.encryptionPrivateKey,
            );
          } else if (proj.projectionType === "conversations") {
            bundle.conversations = openSealedJson<MobileConversation[]>(
              proj.sealedBox,
              keys.encryptionPrivateKey,
            );
          } else if (proj.projectionType === "autonomous_vault") {
            const vault = openSealedJson<AutonomousVault>(
              proj.sealedBox,
              keys.encryptionPrivateKey,
            );
            bundle.vault = vault;
            await this.saveAutonomousVault(vault);
          }
        } catch {
          // Ignore malformed single projection without crashing sync
        }
      }

      // PC is considered live online if it published a heartbeat/projection within the last 3 minutes
      bundle.pcOnline = latestMs > 0 && Date.now() - latestMs < 3 * 60_000;
      return bundle;
    } catch {
      return { pcOnline: false, lastPcSyncAt: null };
    }
  }

  /**
   * Flushes queued idempotent commands to the E2EE relay outbox.
   * Each command is sealed to the desktop's X25519 key and signed with the phone's Ed25519 key.
   */
  async flushOutbox(commands: readonly OutboxCommand[]): Promise<string[]> {
    const creds = await this.getCredentials();
    const keys = await this.getKeyBundle();
    if (!creds || !keys) return [];

    const sentIds: string[] = [];
    for (const cmd of commands) {
      if (cmd.state !== "queued") continue;
      try {
        const sealed = sealJsonForPeer(
          { kind: cmd.kind, payload: cmd.payload, createdAt: cmd.createdAt },
          creds.desktopEncryptionPublicKey,
        );
        const envelopeJson = JSON.stringify({
          commandId: cmd.id,
          idempotencyKey: cmd.idempotencyKey,
          kind: cmd.kind,
          shopId: creds.shopId,
          sealed,
        });
        const signature = signPayload(envelopeJson, keys.signingPrivateKey);

        const res = await this.fetchImpl(`${this.relayBaseUrl}/v1/commands`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${creds.deviceToken}`,
            "Content-Type": "application/json",
            "X-SahelFlow-Signature": signature,
          },
          body: envelopeJson,
        });
        if (res.ok || res.status === 409) {
          sentIds.push(cmd.id);
        }
      } catch {
        // Keep queued for next retry
      }
    }
    return sentIds;
  }

  async wipeCredentials(): Promise<void> {
    await Promise.all([
      deleteSecure(KEYS_STORAGE),
      deleteSecure(CREDS_STORAGE),
      deleteSecure(VAULT_STORAGE),
    ]);
  }
}
